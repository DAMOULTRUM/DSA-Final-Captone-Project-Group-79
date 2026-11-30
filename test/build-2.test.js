import assert from 'node:assert/strict';
import test from 'node:test';
import { DomainError } from '../src/domain/errors.js';
import {
  addTier as addTierToStore,
  bookTickets,
  cancelBooking,
  createEvent,
  createStore,
  listEventSummaries,
  publishEvent,
  unpublishEvent,
} from '../src/domain/inventory.js';
import { filterEvents, searchEvents, sortEvents } from '../src/domain/eventSearch.js';
import { mergeSort } from '../src/domain/sorting.js';

function createDraft(store, overrides = {}) {
  return createEvent(store, {
    title: 'Lagos Tech Meetup',
    city: 'Lagos',
    venue: 'Civic Centre',
    date: '2026-12-05',
    ...overrides,
  });
}

function addTier(store, event, options = {}) {
  return addTierToStore(store, event.id, {
    name: 'General',
    priceCents: 500000,
    capacity: 100,
    ...options,
  });
}

function summary({
  id,
  title,
  city = 'Lagos',
  venue = 'Civic Centre',
  date = '2026-12-05',
  tiers = [{ priceCents: 1000, available: 5 }],
}) {
  return {
    id,
    title,
    city,
    venue,
    date,
    tiers,
    availableSeats: tiers.reduce((total, tier) => total + (tier.available ?? 0), 0),
  };
}

function assertDomainCode(callback, code) {
  assert.throws(callback, (error) => error instanceof DomainError && error.code === code);
}

test('S02: creates a complete event as a draft with a new id, hidden from the public list', () => {
  const store = createStore();
  const event = createDraft(store);

  assert.ok(event.id);
  assert.equal(event.status, 'draft');
  assert.equal(store.events.get(event.id), event);
  assert.deepEqual(listEventSummaries(store), []);
  assert.equal(listEventSummaries(store, { publishedOnly: false }).length, 1);
});

test('S02: rejects missing title, city, venue, or invalid date without saving', () => {
  const store = createStore();
  const invalidEvents = [
    { city: 'Lagos', venue: 'Civic Centre', date: '2026-12-05' },
    { title: 'Meetup', city: '', venue: 'Civic Centre', date: '2026-12-05' },
    { title: 'Meetup', city: 'Lagos', venue: '', date: '2026-12-05' },
    { title: 'Meetup', city: 'Lagos', venue: 'Civic Centre', date: '2026-02-30' },
  ];

  for (const input of invalidEvents) {
    assertDomainCode(() => createEvent(store, input), 'VALIDATION');
    assert.equal(store.events.size, 0);
  }
});

test('S03: a tier starts with zero sold and its full capacity available', () => {
  const store = createStore();
  const event = createDraft(store);
  const tier = addTier(store, event);

  assert.equal(tier.sold, 0);
  assert.equal(tier.available, 100);
});

test('S03: rejects fractional prices and capacities below one', () => {
  const store = createStore();
  const event = createDraft(store);

  assertDomainCode(
    () => addTier(store, event, { priceCents: 100.5 }),
    'VALIDATION',
  );
  assertDomainCode(
    () => addTier(store, event, { capacity: 0 }),
    'VALIDATION',
  );
  assert.equal(event.tiers.size, 0);
});

test('S03: adding a tier for a missing event returns NOT_FOUND', () => {
  const store = createStore();

  assertDomainCode(
    () => addTierToStore(store, 'missing-event', { name: 'General', priceCents: 500, capacity: 1 }),
    'NOT_FOUND',
  );
});

test('S04: publishing changes status and adds the event to the public listing', () => {
  const store = createStore();
  const event = createDraft(store);
  addTier(store, event);

  const published = publishEvent(store, event.id);

  assert.equal(published, event);
  assert.equal(event.status, 'published');
  assert.deepEqual(listEventSummaries(store).map((item) => item.id), [event.id]);
});

test('S04: unpublishing changes status and removes the event from the public listing', () => {
  const store = createStore();
  const event = createDraft(store);
  addTier(store, event);
  publishEvent(store, event.id);

  const unpublished = unpublishEvent(store, event.id);

  assert.equal(unpublished, event);
  assert.equal(event.status, 'unpublished');
  assert.deepEqual(listEventSummaries(store), []);
});

test('S04: cannot publish an event with missing required information', () => {
  const store = createStore();
  const event = createDraft(store);
  addTier(store, event);
  event.city = '';

  assert.throws(
    () => publishEvent(store, event.id),
    (error) =>
      error instanceof DomainError &&
      error.code === 'INVALID_STATE' &&
      error.message.includes('city'),
  );
  assert.equal(event.status, 'draft');
});

test('S04: successful publishing returns the event in its published state for confirmation', () => {
  const store = createStore();
  const event = createDraft(store);
  addTier(store, event);

  const result = publishEvent(store, event.id);

  assert.equal(result.status, 'published');
});

test('S04: successful unpublishing returns the event in its unpublished state for confirmation', () => {
  const store = createStore();
  const event = createDraft(store);
  addTier(store, event);
  publishEvent(store, event.id);

  const result = unpublishEvent(store, event.id);

  assert.equal(result.status, 'unpublished');
});

test('S04: only the organizer can publish or unpublish an owned event', () => {
  const store = createStore();
  const event = createDraft(store, { organizerId: 'organizer-1' });
  addTier(store, event);

  assertDomainCode(() => publishEvent(store, event.id, 'organizer-2'), 'FORBIDDEN');
  publishEvent(store, event.id, 'organizer-1');
  assertDomainCode(() => unpublishEvent(store, event.id, 'organizer-2'), 'FORBIDDEN');
  assert.equal(event.status, 'published');
});

test('publishing an event without ticket tiers returns INVALID_STATE', () => {
  const store = createStore();
  const event = createDraft(store);

  assertDomainCode(() => publishEvent(store, event.id), 'INVALID_STATE');
  assert.equal(event.status, 'draft');
});

test('S05: case-insensitive query searches titles and venues', () => {
  const events = [
    summary({ id: '1', title: 'Abuja Jazz Night' }),
    summary({ id: '2', title: 'Lagos Tech Meetup', venue: 'Jazz Hall' }),
  ];

  assert.deepEqual(filterEvents(events, { q: 'JAZZ' }), events);
  assert.deepEqual(filterEvents(events, { q: 'abuja' }), [events[0]]);
});

test('S05: city matching is exact and case-insensitive', () => {
  const lagos = summary({ id: '1', title: 'Lagos Event', city: 'Lagos' });
  const abuja = summary({ id: '2', title: 'Abuja Event', city: 'Abuja' });

  assert.deepEqual(filterEvents([lagos, abuja], { city: 'lagos' }), [lagos]);
});

test('S05: maximum price uses the cheapest tier, sorts cheapest first, and excludes events without tiers', () => {
  const withinRange = summary({
    id: '1',
    title: 'Multi-tier',
    tiers: [{ priceCents: 5000, available: 1 }, { priceCents: 1500, available: 1 }],
  });
  const cheapest = summary({
    id: '2',
    title: 'Cheap',
    tiers: [{ priceCents: 1000, available: 1 }],
  });
  const tooExpensive = summary({
    id: '3',
    title: 'Expensive',
    tiers: [{ priceCents: 3000, available: 1 }],
  });
  const noTiers = summary({ id: '4', title: 'No tiers', tiers: [] });

  assert.deepEqual(
    searchEvents([withinRange, cheapest, tooExpensive, noTiers], { maxPriceCents: 2000 }, 'price'),
    [cheapest, withinRange],
  );
  assert.deepEqual(
    sortEvents([noTiers, tooExpensive, withinRange, cheapest], 'price'),
    [cheapest, withinRange, tooExpensive, noTiers],
  );
});

test('S05: date sorting is earliest first with same-day events in title order', () => {
  const later = summary({ id: '3', title: 'Later date', date: '2026-12-06' });
  const sameDayZulu = summary({ id: '2', title: 'Zulu', date: '2026-12-05T12:00:00' });
  const sameDayAlpha = summary({ id: '1', title: 'Alpha', date: '2026-12-05T12:00:00' });

  assert.deepEqual(sortEvents([later, sameDayZulu, sameDayAlpha], 'date'), [
    sameDayAlpha,
    sameDayZulu,
    later,
  ]);
});

test('S05: a date-only upper bound includes events throughout that day', () => {
  const evening = summary({ id: '1', title: 'Evening', date: '2026-12-05T17:00:00' });
  const nextDay = summary({ id: '2', title: 'Next day', date: '2026-12-06T09:00:00' });

  assert.deepEqual(filterEvents([evening, nextDay], { to: '2026-12-05' }), [evening]);
});

test('S05: date range boundaries are inclusive', () => {
  const onStart = summary({ id: '1', title: 'On start', date: '2026-12-05T17:00:00' });
  const beforeStart = summary({ id: '2', title: 'Before start', date: '2026-12-04T23:59:59' });
  const onEnd = summary({ id: '3', title: 'On end', date: '2026-12-06T12:00:00' });

  assert.deepEqual(filterEvents([onStart, beforeStart, onEnd], {
    from: '2026-12-05',
    to: '2026-12-06',
  }), [onStart, onEnd]);
});

test('S05: rejects invalid dates, fractional prices, and unknown sort options with VALIDATION', () => {
  const events = [summary({ id: '1', title: 'Event' })];

  assertDomainCode(() => filterEvents(events, { from: '2026-02-30' }), 'VALIDATION');
  assertDomainCode(() => filterEvents(events, { maxPriceCents: 100.5 }), 'VALIDATION');
  assertDomainCode(() => searchEvents(events, {}, 'unknown'), 'VALIDATION');
});

test('S05: filtering and sorting leave the original list unchanged', () => {
  const first = summary({ id: '1', title: 'Zulu' });
  const second = summary({ id: '2', title: 'Alpha' });
  const original = [first, second];
  const snapshot = original.slice();

  filterEvents(original, { city: 'lagos' });
  sortEvents(original, 'date');
  searchEvents(original, { q: 'a' }, 'price');

  assert.deepEqual(original, snapshot);
  assert.equal(original[0], first);
  assert.equal(original[1], second);
});

test('S05: an empty list remains empty for filtering, sorting, and searching', () => {
  assert.deepEqual(filterEvents([], { q: 'anything' }), []);
  assert.deepEqual(sortEvents([], 'date'), []);
  assert.deepEqual(searchEvents([], {}, 'availability'), []);
});

test('S05: availability sorts most seats first and ties break by title then id', () => {
  const zulu = summary({ id: '3', title: 'Zulu', tiers: [{ priceCents: 1000, available: 5 }] });
  const alpha2 = summary({ id: '2', title: 'Alpha', tiers: [{ priceCents: 1000, available: 5 }] });
  const alpha1 = summary({ id: '1', title: 'Alpha', tiers: [{ priceCents: 1000, available: 5 }] });
  const available = summary({ id: '4', title: 'Available', tiers: [{ priceCents: 1000, available: 8 }] });

  assert.deepEqual(sortEvents([zulu, alpha2, alpha1, available], 'availability'), [
    available,
    alpha1,
    alpha2,
    zulu,
  ]);
});

test('S05: onlyAvailable removes events with no seats left', () => {
  const soldOut = summary({
    id: '1',
    title: 'Sold out',
    tiers: [{ priceCents: 1000, available: 0 }],
  });
  const available = summary({
    id: '2',
    title: 'Available',
    tiers: [{ priceCents: 1000, available: 1 }],
  });

  assert.deepEqual(filterEvents([soldOut, available], { onlyAvailable: true }), [available]);
});

test('mergeSort returns a stable, new array without mutating its input', () => {
  const first = { key: 1, order: 'first' };
  const second = { key: 0, order: 'middle' };
  const third = { key: 1, order: 'last' };
  const items = [first, second, third];
  const sorted = mergeSort(items, (left, right) => left.key - right.key);

  assert.notEqual(sorted, items);
  assert.deepEqual(sorted, [second, first, third]);
  assert.deepEqual(items, [first, second, third]);
});

test('S06: booking two tickets creates a pending whole-cent booking and releases one seat', () => {
  const store = createStore();
  const event = createDraft(store);
  const tier = addTier(store, event, { capacity: 3 });
  publishEvent(store, event.id);

  const booking = bookTickets(store, {
    eventId: event.id,
    tierId: tier.id,
    attendeeName: 'Ada',
    quantity: 2,
  });

  assert.equal(booking.status, 'pending');
  assert.equal(booking.quantity, 2);
  assert.equal(booking.totalCents, 1000000);
  assert.equal(Number.isSafeInteger(booking.totalCents), true);
  assert.equal(tier.available, 1);
  assert.equal(tier.sold, 2);
});

test('S06: a sold-out booking changes neither inventory nor the booking map', () => {
  const store = createStore();
  const event = createDraft(store);
  const tier = addTier(store, event, { capacity: 1 });
  publishEvent(store, event.id);
  bookTickets(store, {
    eventId: event.id,
    tierId: tier.id,
    attendeeName: 'Ada',
    quantity: 1,
  });
  const availableBefore = tier.available;
  const soldBefore = tier.sold;
  const bookingsBefore = store.bookingsByReference.size;

  assertDomainCode(
    () =>
      bookTickets(store, {
        eventId: event.id,
        tierId: tier.id,
        attendeeName: 'Bayo',
        quantity: 1,
      }),
    'SOLD_OUT',
  );
  assert.equal(tier.available, availableBefore);
  assert.equal(tier.sold, soldBefore);
  assert.equal(store.bookingsByReference.size, bookingsBefore);
});

test('S06: booking quantities outside 1 through 10 are rejected with VALIDATION', () => {
  const store = createStore();
  const event = createDraft(store);
  const tier = addTier(store, event);
  publishEvent(store, event.id);

  for (const quantity of [0, -1, 1.5, 11]) {
    assertDomainCode(
      () => bookTickets(store, { eventId: event.id, tierId: tier.id, attendeeName: 'Ada', quantity }),
      'VALIDATION',
    );
  }
  assert.equal(tier.available, 100);
  assert.equal(store.bookingsByReference.size, 0);
});

test('cancelling the same booking twice returns CONFLICT', () => {
  const store = createStore();
  const event = createDraft(store);
  const tier = addTier(store, event, { capacity: 1 });
  publishEvent(store, event.id);
  const booking = bookTickets(store, {
    eventId: event.id,
    tierId: tier.id,
    attendeeName: 'Ada',
    quantity: 1,
  });

  cancelBooking(store, booking.reference);
  assertDomainCode(() => cancelBooking(store, booking.reference), 'CONFLICT');
});
