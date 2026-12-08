import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { calculateRefund } from '../src/domain/refundPolicy.js';
import { createClock } from '../src/lib/clock.js';
import { createApp } from '../src/http/app.js';
import { openDatabase } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createEventService } from '../src/services/eventService.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createSeatService } from '../src/services/seatService.js';
import { createWaitlistService } from '../src/services/waitlistService.js';
import { createMaintenanceJob } from '../src/jobs/maintenance.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const TEN_MINUTES = 10 * 60 * 1000;
const START = Date.parse('2027-01-01T00:00:00.000Z');
const SECRET = 'build-8-test-secret';

function mutableClock(initialTime = START) {
  let time = initialTime;
  return {
    clock: createClock(() => new Date(time)),
    setTime(value) {
      time = value instanceof Date ? value.getTime() : value;
    },
  };
}

async function withServer(run, {
  initialTime = START,
  paymentGateway = createMockPaymentGateway(),
} = {}) {
  const { clock, setTime } = mutableClock(initialTime);
  const repository = createSqliteRepository(openDatabase(':memory:'));
  const server = createApp({
    repository,
    tokenSecret: SECRET,
    ticketTokenSecret: 'build-8-ticket-test-secret',
    clock,
    paymentGateway,
    maintenanceIntervalMs: 60 * 60 * 1000,
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  try {
    await run(`http://127.0.0.1:${port}`, { clock, setTime, repository });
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
    body: { email, password: 'build-eight-password', role },
  });
  assert.equal(result.response.status, 201);
  return result.data;
}

async function createPublishedEvent(baseUrl, organizerToken, clock, capacity = 1) {
  const date = new Date(clock.now().getTime() + 30 * DAY_MS).toISOString();
  const created = await request(baseUrl, '/api/events', {
    method: 'POST',
    token: organizerToken,
    body: { title: 'Build Eight Event', city: 'Lagos', venue: 'Civic Centre', date },
  });
  const event = created.data.event;
  const tierResult = await request(baseUrl, `/api/events/${event.id}/tiers`, {
    method: 'POST',
    token: organizerToken,
    body: { name: 'General', priceCents: 101, capacity },
  });
  await request(baseUrl, `/api/events/${event.id}/publish`, {
    method: 'POST',
    token: organizerToken,
  });
  return { event, tier: tierResult.data.tier };
}

test('refund policy handles every boundary and rejects an event that has started', () => {
  const now = new Date(START);
  const refund = (days, hours = 0) => calculateRefund({
    amountCents: 101,
    startsAt: new Date(START + days * DAY_MS + hours * 60 * 60 * 1000),
    now,
  });

  assert.equal(refund(7), 101);
  assert.equal(refund(6, 23), 50);
  assert.equal(refund(2), 50);
  assert.equal(refund(1, 23), 0);
  assert.throws(
    () => calculateRefund({ amountCents: 101, startsAt: now, now }),
    (error) => error.code === 'EVENT_STARTED',
  );
});

test('paid cancellation previews and refunds by policy, then releases seats only once', async () => {
  await withServer(async (baseUrl, { clock, repository }) => {
    const organizer = await signup(baseUrl, 'organizer@build8.test', 'organizer');
    const attendee = await signup(baseUrl, 'attendee@build8.test');
    const { event, tier } = await createPublishedEvent(baseUrl, organizer.token, clock);
    const created = await request(baseUrl, '/api/bookings', {
      method: 'POST',
      token: attendee.token,
      body: { eventId: event.id, tierId: tier.id, quantity: 1 },
    });
    const reference = created.data.booking.reference;
    await request(baseUrl, `/api/bookings/${reference}/pay`, {
      method: 'POST',
      token: attendee.token,
      body: {},
    });

    const preview = await request(baseUrl, `/api/bookings/${reference}/refund-preview`, {
      token: attendee.token,
    });
    assert.equal(preview.response.status, 200);
    assert.equal(preview.data.amountCents, 101);

    const cancelled = await request(baseUrl, `/api/bookings/${reference}/cancel`, {
      method: 'POST',
      token: attendee.token,
    });
    assert.equal(cancelled.response.status, 200);
    assert.equal(cancelled.data.booking.status, 'refunded');
    assert.equal(cancelled.data.booking.refundAmountCents, 101);

    const repeated = await request(baseUrl, `/api/bookings/${reference}/cancel`, {
      method: 'POST',
      token: attendee.token,
    });
    assert.equal(repeated.response.status, 409);
    assert.equal(repeated.data.error.code, 'INVALID_TRANSITION');
    const storedTier = await repository.getTier(event.id, tier.id);
    assert.equal(storedTier.available, 1);
    assert.equal(storedTier.sold, 0);
  });
});

test('a failed gateway refund restores the paid status and keeps the seats reserved', async () => {
  const paymentGateway = {
    async charge() {
      return { status: 'succeeded' };
    },
    async refund() {
      return { status: 'declined' };
    },
  };
  await withServer(async (baseUrl, { clock, repository }) => {
    const organizer = await signup(baseUrl, 'refund-failure-organizer@build8.test', 'organizer');
    const attendee = await signup(baseUrl, 'refund-failure-attendee@build8.test');
    const { event, tier } = await createPublishedEvent(baseUrl, organizer.token, clock);
    const created = await request(baseUrl, '/api/bookings', {
      method: 'POST',
      token: attendee.token,
      body: { eventId: event.id, tierId: tier.id, quantity: 1 },
    });
    const reference = created.data.booking.reference;
    await request(baseUrl, `/api/bookings/${reference}/pay`, {
      method: 'POST',
      token: attendee.token,
      body: {},
    });

    const cancellation = await request(baseUrl, `/api/bookings/${reference}/cancel`, {
      method: 'POST',
      token: attendee.token,
    });
    assert.equal(cancellation.response.status, 502);
    assert.equal(cancellation.data.error.code, 'REFUND_FAILED');
    assert.equal((await repository.getBookingByReference(reference)).status, 'paid');
    const storedTier = await repository.getTier(event.id, tier.id);
    assert.equal(storedTier.available, 0);
    assert.equal(storedTier.sold, 1);
  }, { paymentGateway });
});

test('waitlist is sold-out only, rejects duplicates, and offers seats in order after expiry', async () => {
  await withServer(async (baseUrl, { clock, setTime, repository }) => {
    const organizer = await signup(baseUrl, 'waitlist-organizer@build8.test', 'organizer');
    const owner = await signup(baseUrl, 'waitlist-owner@build8.test');
    const first = await signup(baseUrl, 'waitlist-first@build8.test');
    const second = await signup(baseUrl, 'waitlist-second@build8.test');
    const { event, tier } = await createPublishedEvent(baseUrl, organizer.token, clock);

    const notSoldOut = await request(baseUrl, '/api/waitlist', {
      method: 'POST',
      token: first.token,
      body: { eventId: event.id, tierId: tier.id },
    });
    assert.equal(notSoldOut.data.error.code, 'NOT_SOLD_OUT');

    const held = await request(baseUrl, '/api/bookings', {
      method: 'POST',
      token: owner.token,
      body: { eventId: event.id, tierId: tier.id, quantity: 1 },
    });
    const joinFirst = await request(baseUrl, '/api/waitlist', {
      method: 'POST',
      token: first.token,
      body: { eventId: event.id, tierId: tier.id },
    });
    const duplicate = await request(baseUrl, '/api/waitlist', {
      method: 'POST',
      token: first.token,
      body: { eventId: event.id, tierId: tier.id },
    });
    assert.equal(joinFirst.response.status, 201);
    assert.equal(duplicate.data.error.code, 'ALREADY_ON_WAITLIST');
    await request(baseUrl, '/api/waitlist', {
      method: 'POST',
      token: second.token,
      body: { eventId: event.id, tierId: tier.id },
    });

    await request(baseUrl, `/api/bookings/${held.data.booking.reference}/cancel`, {
      method: 'POST',
      token: owner.token,
    });
    const firstOffer = await request(baseUrl, '/api/waitlist/offers', { token: first.token });
    const secondOffersBeforeExpiry = await request(baseUrl, '/api/waitlist/offers', {
      token: second.token,
    });
    assert.equal(firstOffer.data.length, 1);
    assert.equal(firstOffer.data[0].id, joinFirst.data.entry.id);
    assert.equal(secondOffersBeforeExpiry.data.length, 0);

    setTime(clock.now().getTime() + TEN_MINUTES);
    const secondOffer = await request(baseUrl, '/api/waitlist/offers', { token: second.token });
    assert.equal(secondOffer.data.length, 1);
    assert.equal(secondOffer.data[0].attendeeId, second.user.id);

    const lateAccept = await request(
      baseUrl,
      `/api/waitlist/${firstOffer.data[0].id}/accept`,
      { method: 'POST', token: first.token },
    );
    assert.equal(lateAccept.response.status, 409);
    assert.equal(lateAccept.data.error.code, 'OFFER_EXPIRED');

    const accepted = await request(
      baseUrl,
      `/api/waitlist/${secondOffer.data[0].id}/accept`,
      { method: 'POST', token: second.token },
    );
    assert.equal(accepted.response.status, 200);
    assert.equal(accepted.data.booking.status, 'pending');
    const tierAfterAccept = await repository.getTier(event.id, tier.id);
    assert.equal(tierAfterAccept.available, 0);
    assert.equal(tierAfterAccept.sold, 1);
  });
});

test('maintenance expires old unpaid holds and offers the released seat', async () => {
  const repository = createMemoryRepository();
  const { clock, setTime } = mutableClock();
  let waitlistService;
  const seatService = createSeatService(repository, {
    onSeatsReleased: async (eventId, tierId) => waitlistService.offerNext(eventId, tierId),
  });
  waitlistService = createWaitlistService(repository, { clock, seatService });
  const eventService = createEventService(repository);
  const bookingService = createBookingService(repository, createMockPaymentGateway(), {
    clock,
    seatService,
  });
  const maintenance = createMaintenanceJob({
    repository,
    seatService,
    waitlistService,
    clock,
  });

  const event = await eventService.createEvent({
    title: 'Expiry Event',
    city: 'Lagos',
    venue: 'Hall',
    date: new Date(START + 30 * DAY_MS).toISOString(),
  }, 'organizer');
  const tier = await eventService.addTier(
    event.id,
    { name: 'General', priceCents: 200, capacity: 2 },
    'organizer',
  );
  await eventService.publishEvent(event.id, 'organizer');
  const booking = await bookingService.bookTickets({
    eventId: event.id,
    tierId: tier.id,
    quantity: 1,
  }, 'attendee');
  const paidBooking = await bookingService.bookTickets({
    eventId: event.id,
    tierId: tier.id,
    quantity: 1,
  }, 'paid-attendee');
  await bookingService.payBooking(paidBooking.reference, 'paid-attendee');
  await waitlistService.join({ eventId: event.id, tierId: tier.id }, 'waiter');

  setTime(START + TEN_MINUTES);
  const result = await maintenance();
  assert.deepEqual(result, { bookingsCancelled: 1, offersExpired: 0 });
  const expiredBooking = await repository.getBookingByReference(booking.reference);
  assert.equal(expiredBooking.status, 'cancelled');
  assert.equal(expiredBooking.cancelReason, 'expired');
  assert.equal((await repository.getBookingByReference(paidBooking.reference)).status, 'paid');
  await assert.rejects(
    bookingService.payBooking(booking.reference, 'attendee'),
    (error) => error.code === 'BOOKING_EXPIRED',
  );
  assert.equal((await repository.listWaitlistOffers('waiter')).length, 1);
  assert.equal(tier.available, 0);
  assert.equal(tier.sold, 2);

  assert.deepEqual(await maintenance(), { bookingsCancelled: 0, offersExpired: 0 });
  assert.equal(tier.sold, 2);
});
