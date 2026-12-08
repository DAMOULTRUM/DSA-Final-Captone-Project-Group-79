import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { DomainError } from '../src/domain/errors.js';
import {
  BOOKING_STATES,
  assertTransition,
  canTransition,
} from '../src/domain/bookingStateMachine.js';
import { readConfig } from '../src/config.js';
import { createApp } from '../src/http/app.js';
import { createRouter } from '../src/http/router.js';

const allowedTransitions = [
  ['pending', 'paid'],
  ['pending', 'cancelled'],
  ['paid', 'checked_in'],
  ['paid', 'refunding'],
  ['paid', 'cancelled'],
  ['refunding', 'refunded'],
  ['refunding', 'paid'],
];

test('booking state machine accepts every allowed transition', () => {
  assert.deepEqual(BOOKING_STATES, [
    'pending',
    'paid',
    'refunding',
    'cancelled',
    'refunded',
    'checked_in',
  ]);

  for (const [from, to] of allowedTransitions) {
    assert.equal(canTransition(from, to), true, `${from} -> ${to}`);
    assert.equal(assertTransition(from, to), undefined);
  }
});

test('booking state machine rejects every other pair with INVALID_TRANSITION', () => {
  for (const from of BOOKING_STATES) {
    for (const to of BOOKING_STATES) {
      if (allowedTransitions.some(([allowedFrom, allowedTo]) => from === allowedFrom && to === allowedTo)) {
        continue;
      }

      assert.equal(canTransition(from, to), false, `${from} -> ${to}`);
      assert.throws(
        () => assertTransition(from, to),
        (error) => error instanceof DomainError && error.code === 'INVALID_TRANSITION',
        `${from} -> ${to}`,
      );
    }
  }

  assert.equal(canTransition('unknown', 'paid'), false);
  assert.equal(canTransition('toString', 'paid'), false);
  assert.equal(canTransition('pending', '__proto__'), false);
  assert.throws(
    () => assertTransition('unknown', 'paid'),
    (error) => error instanceof DomainError && error.code === 'INVALID_TRANSITION',
  );
});

test('router matches methods, static paths, and decoded :params', () => {
  const router = createRouter();
  const handler = () => {};
  router.get('/api/events/:eventId/bookings/:reference', handler);

  assert.deepEqual(
    router.match('GET', '/api/events/event%201/bookings/ABCD-1234'),
    { handler, params: { eventId: 'event 1', reference: 'ABCD-1234' } },
  );
  assert.equal(router.match('POST', '/api/events/event%201/bookings/ABCD-1234'), null);
  assert.equal(router.match('GET', '/api/events/event%201'), null);
});

test('router rejects invalid route definitions with a coded DomainError', () => {
  const router = createRouter();

  assert.throws(
    () => router.get('api/events', () => {}),
    (error) => error instanceof DomainError && error.code === 'VALIDATION',
  );
  assert.throws(
    () => router.get('/api/:bad-name', () => {}),
    (error) => error instanceof DomainError && error.code === 'VALIDATION',
  );
});

test('configuration defaults to port 3000 and validates PORT', () => {
  assert.deepEqual(readConfig({}), { port: 3000 });
  assert.deepEqual(readConfig({ PORT: '8080' }), { port: 8080 });
  assert.deepEqual(readConfig({ PORT: '0' }), { port: 0 });

  for (const PORT of ['', 'abc', '-1', '65536', '3.5']) {
    assert.throws(
      () => readConfig({ PORT }),
      (error) => error instanceof DomainError && error.code === 'VALIDATION',
    );
  }
});

async function withServer(run) {
  const server = createApp({
    tokenSecret: 'build-3-test-secret',
    ticketTokenSecret: 'build-3-ticket-test-secret',
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();

  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    server.close();
    await once(server, 'close');
  }
}

test('HTTP server responds to a real GET /health request', async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/health`);

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: 'ok' });
  });
});

test('HTTP server returns JSON errors for unknown API routes and malformed JSON', async () => {
  await withServer(async (baseUrl) => {
    const missing = await fetch(`${baseUrl}/api/missing`);
    assert.equal(missing.status, 404);
    assert.deepEqual(await missing.json(), {
      error: { code: 'NOT_FOUND', message: 'API route was not found.' },
    });

    const router = createRouter();
    router.post('/api/echo', (_request, response) => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ ok: true }));
    });
    router.get('/api/failure', () => {
      throw new Error('private server detail');
    });

    const server = createApp({
      router,
      tokenSecret: 'build-3-test-secret',
      ticketTokenSecret: 'build-3-ticket-test-secret',
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const address = server.address();
      const badJson = await fetch(`http://127.0.0.1:${address.port}/api/echo`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{"broken":',
      });
      assert.equal(badJson.status, 400);
      const errorBody = await badJson.json();
      assert.deepEqual(errorBody, {
        error: { code: 'INVALID_JSON', message: 'Request body must contain valid JSON.' },
      });
      assert.equal('stack' in errorBody.error, false);

      const originalConsoleError = console.error;
      console.error = () => {};
      try {
        const failure = await fetch(`http://127.0.0.1:${address.port}/api/failure`);
        assert.equal(failure.status, 500);
        const failureBody = await failure.json();
        assert.deepEqual(failureBody, {
          error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' },
        });
        assert.equal(JSON.stringify(failureBody).includes('private server detail'), false);
      } finally {
        console.error = originalConsoleError;
      }
    } finally {
      server.close();
      await once(server, 'close');
    }
  });
});

test('HTTP server serves public files and blocks traversal outside public/', async () => {
  await withServer(async (baseUrl) => {
    const page = await fetch(`${baseUrl}/`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /id="hero-title">Make room for/);

    const traversal = await fetch(`${baseUrl}/%2e%2e/README.md`);
    assert.equal(traversal.status, 404);
    const body = await traversal.json();
    assert.deepEqual(Object.keys(body), ['error']);
    assert.equal(body.error.code, 'NOT_FOUND');
    assert.equal(JSON.stringify(body).includes('stack'), false);

    const encodedBackslashTraversal = await fetch(`${baseUrl}/%2e%2e%5cREADME.md`);
    assert.equal(encodedBackslashTraversal.status, 404);
    assert.deepEqual((await encodedBackslashTraversal.json()).error, {
      code: 'NOT_FOUND',
      message: 'Resource was not found.',
    });
  });
});
