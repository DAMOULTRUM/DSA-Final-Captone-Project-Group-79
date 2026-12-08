import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { createApp } from '../src/http/app.js';
import { createMemoryRepository } from '../src/repositories/memory.js';

async function withServer(run, options) {
  const server = createApp({
    tokenSecret: 'build-4-test-secret',
    ticketTokenSecret: 'build-4-ticket-test-secret',
    ...options,
    repository: options?.repository ?? createMemoryRepository(),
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

async function request(baseUrl, path, { method = 'GET', userId, body } = {}) {
  const headers = {};
  if (userId) {
    const cacheKey = `${baseUrl}:${userId}`;
    let token = authTokens.get(cacheKey);
    if (!token) {
      const role = userId.startsWith('organizer')
        ? 'organizer'
        : userId.startsWith('staff')
          ? 'staff'
          : 'attendee';
      const signup = await fetch(`${baseUrl}/api/auth/signup`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: `${userId}@example.test`,
          password: 'test-password-123',
          role,
        }),
      });
      token = (await signup.json()).token;
      authTokens.set(cacheKey, token);
    }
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

const authTokens = new Map();

async function createPublishedEvent(baseUrl) {
  const created = await request(baseUrl, '/api/events', {
    method: 'POST',
    userId: 'organizer-1',
    body: {
      title: 'Lagos Tech Meetup',
      city: 'Lagos',
      venue: 'Civic Centre',
      date: '2027-06-15',
    },
  });
  const event = created.data.event;
  const tierResult = await request(baseUrl, `/api/events/${event.id}/tiers`, {
    method: 'POST',
    userId: 'organizer-1',
    body: { name: 'General', priceCents: 5000, capacity: 3 },
  });
  const tier = tierResult.data.tier;
  await request(baseUrl, `/api/events/${event.id}/publish`, {
    method: 'POST',
    userId: 'organizer-1',
  });
  return { event, tier };
}

test('Build 4 API creates, publishes, searches and books over HTTP', async () => {
  await withServer(async (baseUrl) => {
    const created = await request(baseUrl, '/api/events', {
      method: 'POST',
      userId: 'organizer-1',
      body: {
        title: 'Lagos Tech Meetup',
        city: 'Lagos',
        venue: 'Civic Centre',
        date: '2026-12-05',
      },
    });
    assert.equal(created.response.status, 201);
    assert.equal(created.data.event.status, 'draft');

    const invalid = await request(baseUrl, '/api/events', {
      method: 'POST',
      userId: 'organizer-1',
      body: { title: '', city: 'Lagos', venue: 'Civic Centre', date: '2026-02-30' },
    });
    assert.equal(invalid.response.status, 400);
    assert.equal(invalid.data.error.code, 'VALIDATION');

    const event = created.data.event;
    const noTiersPublish = await request(baseUrl, `/api/events/${event.id}/publish`, {
      method: 'POST',
      userId: 'organizer-1',
    });
    assert.equal(noTiersPublish.response.status, 409);
    assert.equal(noTiersPublish.data.error.code, 'INVALID_STATE');

    const tierResult = await request(baseUrl, `/api/events/${event.id}/tiers`, {
      method: 'POST',
      userId: 'organizer-1',
      body: { name: 'General', priceCents: 5000, capacity: 3 },
    });
    assert.equal(tierResult.response.status, 201);
    assert.equal(tierResult.data.tier.available, 3);
    assert.equal(tierResult.data.tier.sold, 0);

    const forbidden = await request(baseUrl, `/api/events/${event.id}/publish`, {
      method: 'POST',
      userId: 'organizer-2',
    });
    assert.equal(forbidden.response.status, 403);
    assert.equal(forbidden.data.error.code, 'FORBIDDEN');

    const published = await request(baseUrl, `/api/events/${event.id}/publish`, {
      method: 'POST',
      userId: 'organizer-1',
    });
    assert.equal(published.response.status, 200);
    assert.equal(published.data.event.status, 'published');

    const forbiddenUnpublish = await request(baseUrl, `/api/events/${event.id}/unpublish`, {
      method: 'POST',
      userId: 'organizer-2',
    });
    assert.equal(forbiddenUnpublish.response.status, 403);
    assert.equal(forbiddenUnpublish.data.error.code, 'FORBIDDEN');

    const search = await request(
      baseUrl,
      '/api/events?q=TECH&city=lagos&maxPriceCents=6000&sort=price',
    );
    assert.equal(search.response.status, 200);
    assert.deepEqual(search.data.map((item) => item.id), [event.id]);

    const { tier } = tierResult.data;
    const booked = await request(baseUrl, '/api/bookings', {
      method: 'POST',
      userId: 'attendee-1',
      body: { eventId: event.id, tierId: tier.id, quantity: 2 },
    });
    assert.equal(booked.response.status, 201);
    assert.equal(booked.data.booking.status, 'pending');
    assert.equal(booked.data.booking.amountCents, 10000);

    const paid = await request(
      baseUrl,
      `/api/bookings/${booked.data.booking.reference}/pay`,
      { method: 'POST', userId: 'attendee-1', body: {} },
    );
    assert.equal(paid.response.status, 200);
    assert.equal(paid.data.booking.status, 'paid');

    const unpublished = await request(baseUrl, `/api/events/${event.id}/unpublish`, {
      method: 'POST',
      userId: 'organizer-1',
    });
    assert.equal(unpublished.response.status, 200);
    assert.equal(unpublished.data.event.status, 'unpublished');

    const hiddenSearch = await request(baseUrl, `/api/events?q=TECH`);
    assert.deepEqual(hiddenSearch.data, []);

    const republished = await request(baseUrl, `/api/events/${event.id}/publish`, {
      method: 'POST',
      userId: 'organizer-1',
    });
    assert.equal(republished.response.status, 200);
    assert.equal(republished.data.event.status, 'published');
  });
});

test('declined payment leaves booking pending; owner can retry once', async () => {
  let chargeCount = 0;
  const paymentGateway = {
    async charge({ decline }) {
      chargeCount += 1;
      return decline ? { status: 'declined' } : { status: 'succeeded' };
    },
    async refund({ amountCents }) {
      return { status: 'succeeded', amountCents };
    },
  };
  await withServer(async (baseUrl) => {
    const { event, tier } = await createPublishedEvent(baseUrl);
    const bookingResult = await request(baseUrl, '/api/bookings', {
      method: 'POST',
      userId: 'attendee-1',
      body: { eventId: event.id, tierId: tier.id, quantity: 1 },
    });
    const reference = bookingResult.data.booking.reference;

    const deniedOwner = await request(baseUrl, `/api/bookings/${reference}/pay`, {
      method: 'POST',
      userId: 'attendee-2',
      body: {},
    });
    assert.equal(deniedOwner.response.status, 403);
    assert.equal(chargeCount, 0);

    const declined = await request(baseUrl, `/api/bookings/${reference}/pay`, {
      method: 'POST',
      userId: 'attendee-1',
      body: { decline: true },
    });
    assert.equal(declined.response.status, 402);
    assert.equal(declined.data.error.code, 'PAYMENT_DECLINED');

    const paid = await request(baseUrl, `/api/bookings/${reference}/pay`, {
      method: 'POST',
      userId: 'attendee-1',
      body: {},
    });
    assert.equal(paid.response.status, 200);
    assert.equal(paid.data.booking.status, 'paid');

    const secondPay = await request(baseUrl, `/api/bookings/${reference}/pay`, {
      method: 'POST',
      userId: 'attendee-1',
      body: {},
    });
    assert.equal(secondPay.response.status, 409);
    assert.equal(secondPay.data.error.code, 'INVALID_TRANSITION');
    assert.equal(chargeCount, 2);

    const paidCancel = await request(baseUrl, `/api/bookings/${reference}/cancel`, {
      method: 'POST',
      userId: 'attendee-1',
    });
    assert.equal(paidCancel.response.status, 200);
    assert.equal(paidCancel.data.booking.status, 'refunded');
    assert.equal(paidCancel.data.booking.refundAmountCents, 5000);
  }, { paymentGateway });
});

test('unpaid bookings can be cancelled by their owner and restore inventory', async () => {
  await withServer(async (baseUrl) => {
    const { event, tier } = await createPublishedEvent(baseUrl);
    const bookingResult = await request(baseUrl, '/api/bookings', {
      method: 'POST',
      userId: 'attendee-1',
      body: { eventId: event.id, tierId: tier.id, quantity: 2 },
    });
    const reference = bookingResult.data.booking.reference;

    const wrongOwner = await request(baseUrl, `/api/bookings/${reference}/cancel`, {
      method: 'POST',
      userId: 'attendee-2',
    });
    assert.equal(wrongOwner.response.status, 404);
    assert.equal(wrongOwner.data.error.code, 'NOT_FOUND');

    const cancelled = await request(baseUrl, `/api/bookings/${reference}/cancel`, {
      method: 'POST',
      userId: 'attendee-1',
    });
    assert.equal(cancelled.response.status, 200);
    assert.equal(cancelled.data.booking.status, 'cancelled');

    const invalidTransition = await request(baseUrl, `/api/bookings/${reference}/pay`, {
      method: 'POST',
      userId: 'attendee-1',
      body: {},
    });
    assert.equal(invalidTransition.response.status, 409);
    assert.equal(invalidTransition.data.error.code, 'INVALID_TRANSITION');

    const availableAgain = await request(baseUrl, '/api/bookings', {
      method: 'POST',
      userId: 'attendee-2',
      body: { eventId: event.id, tierId: tier.id, quantity: 3 },
    });
    assert.equal(availableAgain.response.status, 201);
  });
});

test('API returns consistent JSON errors and requires a bearer token', async () => {
  await withServer(async (baseUrl) => {
    const missingIdentity = await request(baseUrl, '/api/events', {
      method: 'POST',
      body: { title: 'Event', city: 'Lagos', venue: 'Hall', date: '2026-12-05' },
    });
    assert.equal(missingIdentity.response.status, 401);
    assert.deepEqual(Object.keys(missingIdentity.data), ['error']);
    assert.deepEqual(Object.keys(missingIdentity.data.error).sort(), ['code', 'message']);
    assert.equal(missingIdentity.data.error.code, 'UNAUTHENTICATED');

    const badSearch = await request(baseUrl, '/api/events?sortBy=unknown');
    assert.equal(badSearch.response.status, 400);
    assert.equal(badSearch.data.error.code, 'VALIDATION');
  });
});
