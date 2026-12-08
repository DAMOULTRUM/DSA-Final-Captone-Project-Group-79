import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { createClock } from '../src/lib/clock.js';
import { openDatabase } from '../src/db/connection.js';
import { createApp } from '../src/http/app.js';
import { signTicketToken } from '../src/lib/ticketToken.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';

const AUTH_SECRET = 'build-9-auth-test-secret';
const TICKET_SECRET = 'build-9-ticket-test-secret';
const NOW = Date.parse('2027-01-01T00:00:00.000Z');

async function withServer(run) {
  const repository = createSqliteRepository(openDatabase(':memory:'));
  const server = createApp({
    repository,
    tokenSecret: AUTH_SECRET,
    ticketTokenSecret: TICKET_SECRET,
    clock: createClock(() => new Date(NOW)),
    maintenanceIntervalMs: 60 * 60 * 1000,
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    await run(`http://127.0.0.1:${server.address().port}`, repository);
  } finally {
    server.close();
    await once(server, 'close');
    repository.close();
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
  const result = await request(baseUrl, '/api/auth/signup', {
    method: 'POST',
    body: { email, password: 'build-nine-password', role },
  });
  assert.equal(result.response.status, 201);
  return result.data;
}

async function createFixture(baseUrl, { capacity = 2 } = {}) {
  const organizer = await signup(baseUrl, 'organizer@build9.test', 'organizer');
  const attendee = await signup(baseUrl, 'attendee@build9.test');
  const staff = await signup(baseUrl, 'staff@build9.test', 'staff');
  const eventResponse = await request(baseUrl, '/api/events', {
    method: 'POST',
    token: organizer.token,
    body: {
      title: 'Build Nine Event',
      city: 'Lagos',
      venue: 'Civic Centre',
      date: new Date(NOW + 30 * 24 * 60 * 60 * 1000).toISOString(),
    },
  });
  const event = eventResponse.data.event;
  const tierResponse = await request(baseUrl, `/api/events/${event.id}/tiers`, {
    method: 'POST',
    token: organizer.token,
    body: { name: 'General', priceCents: 5000, capacity },
  });
  await request(baseUrl, `/api/events/${event.id}/publish`, {
    method: 'POST',
    token: organizer.token,
  });
  const tier = tierResponse.data.tier;

  async function createPaidBooking() {
    const created = await request(baseUrl, '/api/bookings', {
      method: 'POST',
      token: attendee.token,
      body: { eventId: event.id, tierId: tier.id, quantity: 1 },
    });
    assert.equal(created.response.status, 201);
    const reference = created.data.booking.reference;
    const paid = await request(baseUrl, `/api/bookings/${reference}/pay`, {
      method: 'POST',
      token: attendee.token,
      body: {},
    });
    assert.equal(paid.response.status, 200);
    const bookings = await request(baseUrl, '/api/bookings', { token: attendee.token });
    const booking = bookings.data.find((item) => item.reference === reference);
    assert.equal(typeof booking.ticketToken, 'string');
    return { reference, ticketToken: booking.ticketToken };
  }

  async function createPendingBooking() {
    const created = await request(baseUrl, '/api/bookings', {
      method: 'POST',
      token: attendee.token,
      body: { eventId: event.id, tierId: tier.id, quantity: 1 },
    });
    assert.equal(created.response.status, 201);
    return {
      reference: created.data.booking.reference,
      ticketToken: signTicketToken(created.data.booking.reference, {
        secret: TICKET_SECRET,
        now: NOW,
      }),
    };
  }

  return { attendee, event, staff, createPaidBooking, createPendingBooking };
}

test('check-in rejects forged tokens, cancelled bookings, and tickets for another event', async () => {
  await withServer(async (baseUrl) => {
    const {
      attendee,
      event,
      staff,
      createPaidBooking,
      createPendingBooking,
    } = await createFixture(baseUrl);
    const forgedBooking = await createPaidBooking();
    const [payload, signature] = forgedBooking.ticketToken.split('.');
    const forgedCode = `${payload}.${signature[0] === 'A' ? 'B' : 'A'}${signature.slice(1)}`;
    const forged = await request(baseUrl, '/api/checkin', {
      method: 'POST',
      token: staff.token,
      body: { eventId: event.id, code: forgedCode },
    });
    assert.equal(forged.response.status, 400);
    assert.equal(forged.data.error.code, 'INVALID');

    const wrongEvent = await request(baseUrl, '/api/checkin', {
      method: 'POST',
      token: staff.token,
      body: { eventId: 'different-event', code: forgedBooking.ticketToken },
    });
    assert.equal(wrongEvent.data.error.code, 'INVALID');

    const refundedBooking = await createPaidBooking();
    const refunded = await request(
      baseUrl,
      `/api/bookings/${refundedBooking.reference}/cancel`,
      { method: 'POST', token: attendee.token },
    );
    assert.equal(refunded.response.status, 200);
    const refundedRejected = await request(baseUrl, '/api/checkin', {
      method: 'POST',
      token: staff.token,
      body: { eventId: event.id, code: refundedBooking.ticketToken },
    });
    assert.equal(refundedRejected.response.status, 400);
    assert.equal(refundedRejected.data.error.code, 'INVALID');

    const cancelledBooking = await createPendingBooking();
    const cancelled = await request(
      baseUrl,
      `/api/bookings/${cancelledBooking.reference}/cancel`,
      { method: 'POST', token: attendee.token },
    );
    assert.equal(cancelled.response.status, 200);
    const cancelledRejected = await request(baseUrl, '/api/checkin', {
      method: 'POST',
      token: staff.token,
      body: { eventId: event.id, code: cancelledBooking.ticketToken },
    });
    assert.equal(cancelledRejected.response.status, 400);
    assert.equal(cancelledRejected.data.error.code, 'INVALID');
  });
});

test('check-in rejects a second scan and returns the first-use timestamp', async () => {
  await withServer(async (baseUrl, repository) => {
    const { event, staff, createPaidBooking } = await createFixture(baseUrl);
    const ticket = await createPaidBooking();
    const first = await request(baseUrl, '/api/checkin', {
      method: 'POST',
      token: staff.token,
      body: { eventId: event.id, code: ticket.ticketToken },
    });
    assert.equal(first.response.status, 200);
    assert.equal(first.data.checkIn.checkedInAt, new Date(NOW).toISOString());
    assert.equal(
      (await repository.getBookingByReference(ticket.reference)).checkedInAt,
      first.data.checkIn.checkedInAt,
    );

    const duplicate = await request(baseUrl, '/api/checkin', {
      method: 'POST',
      token: staff.token,
      body: { eventId: event.id, code: ticket.ticketToken },
    });
    assert.equal(duplicate.response.status, 409);
    assert.equal(duplicate.data.error.code, 'DUPLICATE_SCAN');
    assert.equal(duplicate.data.error.firstUsedAt, first.data.checkIn.checkedInAt);
  });
});

test('only staff can check in and simultaneous scans admit exactly one request', async () => {
  await withServer(async (baseUrl) => {
    const { attendee, event, staff, createPaidBooking } = await createFixture(baseUrl);
    const secondStaff = await signup(baseUrl, 'second-staff@build9.test', 'staff');
    const ticket = await createPaidBooking();

    const wrongRole = await request(baseUrl, '/api/checkin', {
      method: 'POST',
      token: attendee.token,
      body: { eventId: event.id, code: ticket.ticketToken },
    });
    assert.equal(wrongRole.response.status, 403);
    assert.equal(wrongRole.data.error.code, 'FORBIDDEN');

    const results = await Promise.all([
      request(baseUrl, '/api/checkin', {
        method: 'POST',
        token: staff.token,
        body: { eventId: event.id, code: ticket.ticketToken },
      }),
      request(baseUrl, '/api/checkin', {
        method: 'POST',
        token: secondStaff.token,
        body: { eventId: event.id, code: ticket.ticketToken },
      }),
    ]);
    assert.equal(results.filter((item) => item.response.status === 200).length, 1);
    assert.equal(results.filter((item) => item.data.error?.code === 'DUPLICATE_SCAN').length, 1);
  });
});

test('HTTP responses include security headers and check-in attempts are rate limited per IP', async () => {
  await withServer(async (baseUrl) => {
    const health = await fetch(`${baseUrl}/health`);
    const csp = health.headers.get('content-security-policy');
    assert.match(csp, /script-src 'self'/);
    assert.doesNotMatch(csp, /unsafe-inline/);
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(health.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');

    const attempts = [];
    for (let index = 0; index < 6; index += 1) {
      attempts.push(await request(baseUrl, '/api/checkin', {
        method: 'POST',
        body: { eventId: 'event', code: 'bad-code' },
      }));
    }
    assert.equal(attempts.slice(0, 5).every((item) => item.response.status === 401), true);
    assert.equal(attempts[5].response.status, 429);
    assert.equal(attempts[5].data.error.code, 'RATE_LIMITED');
    assert.ok(Number(attempts[5].response.headers.get('retry-after')) > 0);

    const loginAttempts = [];
    for (let index = 0; index < 11; index += 1) {
      loginAttempts.push(await request(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: null,
      }));
    }
    assert.equal(loginAttempts.slice(0, 10).every((item) => item.response.status === 401), true);
    assert.equal(loginAttempts[10].response.status, 429);
  });
});
