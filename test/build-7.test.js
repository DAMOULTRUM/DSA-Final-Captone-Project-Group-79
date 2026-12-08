import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { createApp } from '../src/http/app.js';
import { openDatabase } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { signToken } from '../src/lib/token.js';
import { createHmac } from 'node:crypto';

const SECRET = 'build-7-test-secret';

async function withServer(run, repository = createSqliteRepository(openDatabase(':memory:'))) {
  const server = createApp({
    repository,
    tokenSecret: SECRET,
    ticketTokenSecret: 'build-7-ticket-test-secret',
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    server.close();
    await once(server, 'close');
    repository.close?.();
  }
}

async function request(baseUrl, path, { method = 'GET', token, body } = {}) {
  const headers = {};
  if (token) {
    headers.authorization = `Bearer ${token}`;
  }
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
  }
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { response, data: await response.json() };
}

async function signup(baseUrl, email, role = 'attendee') {
  return request(baseUrl, '/api/auth/signup', {
    method: 'POST',
    body: { email, password: 'correct-horse-battery', role },
  });
}

test('signup hashes passwords, returns a signed token, and rejects repeated emails', async () => {
  await withServer(async (baseUrl) => {
    const created = await signup(baseUrl, 'new@example.test');
    assert.equal(created.response.status, 201);
    assert.equal(created.data.user.email, 'new@example.test');
    assert.equal(created.data.user.role, 'attendee');
    assert.equal(typeof created.data.token, 'string');
    assert.equal(JSON.stringify(created.data).includes('correct-horse-battery'), false);
    assert.equal('passwordHash' in created.data.user, false);

    const duplicate = await signup(baseUrl, 'NEW@example.test');
    assert.equal(duplicate.response.status, 409);
    assert.equal(duplicate.data.error.code, 'EMAIL_TAKEN');

    const shortPassword = await request(baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: { email: 'short@example.test', password: '1234567' },
    });
    assert.equal(shortPassword.response.status, 400);
    assert.equal(shortPassword.data.error.code, 'VALIDATION');
  });
});

test('login accepts correct credentials and gives identical errors for unknown email and wrong password', async () => {
  await withServer(async (baseUrl) => {
    await signup(baseUrl, 'login@example.test');
    const success = await request(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'LOGIN@example.test', password: 'correct-horse-battery' },
    });
    assert.equal(success.response.status, 200);
    assert.equal(typeof success.data.token, 'string');

    const wrongPassword = await request(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'login@example.test', password: 'incorrect-password' },
    });
    const unknownEmail = await request(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'unknown@example.test', password: 'incorrect-password' },
    });
    assert.equal(wrongPassword.response.status, 401);
    assert.equal(wrongPassword.data.error.code, 'INVALID_CREDENTIALS');
    assert.deepEqual(wrongPassword.data.error, unknownEmail.data.error);
  });
});

test('bad and expired bearer tokens are rejected as UNAUTHENTICATED', async () => {
  await withServer(async (baseUrl) => {
    const badToken = await request(baseUrl, '/api/auth/me', { token: 'edited.token.value' });
    assert.equal(badToken.response.status, 401);
    assert.equal(badToken.data.error.code, 'UNAUTHENTICATED');

    const expiredToken = signToken(
      { sub: 'missing-user', role: 'attendee' },
      { secret: SECRET, expiresInSeconds: 1, now: Date.now() - 5000 },
    );
    const expired = await request(baseUrl, '/api/auth/me', { token: expiredToken });
    assert.equal(expired.response.status, 401);
    assert.equal(expired.data.error.code, 'UNAUTHENTICATED');

    const header = Buffer.from(JSON.stringify({ alg: 'none' })).toString('base64url');
    const claims = Buffer.from(JSON.stringify({
      sub: 'any-user',
      role: 'attendee',
      exp: Math.floor(Date.now() / 1000) + 60,
    })).toString('base64url');
    const unsigned = `${header}.${claims}`;
    const signature = createHmac('sha256', SECRET).update(unsigned).digest('base64url');
    const wrongAlgorithm = await request(baseUrl, '/api/auth/me', {
      token: `${unsigned}.${signature}`,
    });
    assert.equal(wrongAlgorithm.response.status, 401);
    assert.equal(wrongAlgorithm.data.error.code, 'UNAUTHENTICATED');
  });
});

test('server rejects a valid user with the wrong role', async () => {
  await withServer(async (baseUrl) => {
    const attendee = await signup(baseUrl, 'attendee@example.test');
    const response = await request(baseUrl, '/api/events', {
      method: 'POST',
      token: attendee.data.token,
      body: { title: 'Private Event', city: 'Lagos', venue: 'Hall', date: '2027-01-01' },
    });
    assert.equal(response.response.status, 403);
    assert.equal(response.data.error.code, 'FORBIDDEN');
  });
});

test('only an event owner can update event details', async () => {
  await withServer(async (baseUrl) => {
    const organizer = await signup(baseUrl, 'event-owner@example.test', 'organizer');
    const otherOrganizer = await signup(baseUrl, 'other-organizer@example.test', 'organizer');
    const created = await request(baseUrl, '/api/events', {
      method: 'POST',
      token: organizer.data.token,
      body: {
        title: 'Original Event',
        city: 'Lagos',
        venue: 'Hall',
        date: '2027-01-01',
      },
    });
    const eventId = created.data.event.id;
    const changes = { title: 'Updated Event' };

    const forbidden = await request(baseUrl, `/api/events/${eventId}`, {
      method: 'PATCH',
      token: otherOrganizer.data.token,
      body: changes,
    });
    assert.equal(forbidden.response.status, 403);
    assert.equal(forbidden.data.error.code, 'FORBIDDEN');

    const updated = await request(baseUrl, `/api/events/${eventId}`, {
      method: 'PATCH',
      token: organizer.data.token,
      body: changes,
    });
    assert.equal(updated.response.status, 200);
    assert.equal(updated.data.event.title, 'Updated Event');

    const emptyUpdate = await request(baseUrl, `/api/events/${eventId}`, {
      method: 'PATCH',
      token: organizer.data.token,
      body: {},
    });
    assert.equal(emptyUpdate.response.status, 400);
    assert.equal(emptyUpdate.data.error.code, 'VALIDATION');
  });
});

test('an attendee cannot read another attendee booking and sees NOT_FOUND', async () => {
  await withServer(async (baseUrl) => {
    const organizer = await signup(baseUrl, 'organizer@example.test', 'organizer');
    const owner = await signup(baseUrl, 'owner@example.test');
    const other = await signup(baseUrl, 'other@example.test');
    const eventResponse = await request(baseUrl, '/api/events', {
      method: 'POST',
      token: organizer.data.token,
      body: { title: 'Public Event', city: 'Lagos', venue: 'Hall', date: '2027-01-01' },
    });
    const event = eventResponse.data.event;
    const tierResponse = await request(baseUrl, `/api/events/${event.id}/tiers`, {
      method: 'POST',
      token: organizer.data.token,
      body: { name: 'General', priceCents: 500, capacity: 2 },
    });
    await request(baseUrl, `/api/events/${event.id}/publish`, {
      method: 'POST',
      token: organizer.data.token,
    });
    const createdBooking = await request(baseUrl, '/api/bookings', {
      method: 'POST',
      token: owner.data.token,
      body: { eventId: event.id, tierId: tierResponse.data.tier.id, quantity: 1 },
    });
    const reference = createdBooking.data.booking.reference;

    const ownBooking = await request(baseUrl, `/api/bookings/${reference}`, {
      token: owner.data.token,
    });
    assert.equal(ownBooking.response.status, 200);
    assert.equal((await request(baseUrl, '/api/bookings', { token: owner.data.token })).data.length, 1);
    assert.equal((await request(baseUrl, '/api/bookings', { token: other.data.token })).data.length, 0);
    const otherBooking = await request(baseUrl, `/api/bookings/${reference}`, {
      token: other.data.token,
    });
    assert.equal(otherBooking.response.status, 404);
    assert.equal(otherBooking.data.error.code, 'NOT_FOUND');
    const otherCancel = await request(baseUrl, `/api/bookings/${reference}/cancel`, {
      method: 'POST',
      token: other.data.token,
    });
    assert.equal(otherCancel.response.status, 404);
    assert.equal(otherCancel.data.error.code, 'NOT_FOUND');
  });
});
