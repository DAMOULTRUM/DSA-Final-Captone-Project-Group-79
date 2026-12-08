import { DomainError } from './errors.js';
import { newId, newReference } from './ids.js';
import { Queue } from './waitlistQueue.js';
import { isIsoDate } from './dateUtils.js';

function invalid(message) {
  throw new DomainError(message, 'VALIDATION');
}

function validateStore(store) {
  if (!store || !(store.events instanceof Map) || !(store.bookingsByReference instanceof Map)) {
    invalid('A valid store is required.');
  }
}

function validateText(value, label) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    invalid(`${label} must be a non-empty string.`);
  }

  return value.trim();
}

function validateObject(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    invalid(`${label} must be an object.`);
  }
}

function validatePositiveInteger(value, label) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    invalid(`${label} must be a positive safe integer.`);
  }
}

function getEvent(store, eventId) {
  validateStore(store);
  validateText(eventId, 'Event id');
  const event = store.events.get(eventId);

  if (!event) {
    throw new DomainError(`Event "${eventId}" was not found.`, 'NOT_FOUND');
  }

  return event;
}

function getTier(store, eventId, tierId) {
  const event = getEvent(store, eventId);
  validateText(tierId, 'Tier id');
  const tier = event.tiers.get(tierId);

  if (!tier) {
    throw new DomainError(`Tier "${tierId}" was not found.`, 'NOT_FOUND');
  }

  return { event, tier };
}

function validateQuantity(quantity) {
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10) {
    invalid('Ticket quantity must be an integer from 1 to 10.');
  }
}

export function createStore() {
  return {
    events: new Map(),
    bookingsByReference: new Map(),
  };
}

export function createEvent(store, input = {}) {
  validateStore(store);
  validateObject(input, 'Event');
  const title = validateText(input.title === undefined ? input.name : input.title, 'Event title');
  const city = validateText(input.city, 'Event city');
  const venue = validateText(input.venue, 'Event venue');
  const organizerId =
    input.organizerId === undefined ? undefined : validateText(input.organizerId, 'Organizer id');
  if (!isIsoDate(input.date)) {
    invalid('Event date must be a valid ISO date or date-time.');
  }

  const event = {
    id: newId(),
    name: title,
    title,
    city,
    venue,
    date: input.date,
    status: 'draft',
    organizerId,
    tiers: new Map(),
  };

  store.events.set(event.id, event);
  return event;
}

export function addTier(store, eventId, input = {}) {
  const event = getEvent(store, eventId);
  validateObject(input, 'Tier');
  const tierName = validateText(input.name, 'Tier name');

  if (!Number.isSafeInteger(input.priceCents) || input.priceCents < 0) {
    invalid('Price must be a non-negative whole number of cents.');
  }

  validatePositiveInteger(input.capacity, 'Capacity');

  const tier = {
    id: newId(),
    eventId: event.id,
    name: tierName,
    priceCents: input.priceCents,
    capacity: input.capacity,
    available: input.capacity,
    sold: 0,
    get seatsLeft() {
      return this.available;
    },
    waitlist: new Queue(),
  };

  event.tiers.set(tier.id, tier);
  return tier;
}

export function bookTickets(store, input = {}) {
  validateObject(input, 'Booking');
  const { event, tier } = getTier(store, input.eventId, input.tierId);
  const attendee = validateText(input.attendeeName, 'Attendee name');
  validateQuantity(input.quantity);

  if (event.status !== 'published') {
    throw new DomainError('Tickets can only be booked for a published event.', 'INVALID_STATE');
  }

  if (tier.available < input.quantity) {
    throw new DomainError(
      `Only ${tier.available} ticket(s) remain in "${tier.name}".`,
      'SOLD_OUT',
    );
  }

  const totalCents = tier.priceCents * input.quantity;
  if (!Number.isSafeInteger(totalCents)) {
    invalid('Booking total exceeds the safe whole-cent range.');
  }

  let reference = newReference();
  while (store.bookingsByReference.has(reference)) {
    reference = newReference();
  }

  const booking = {
    id: newId(),
    reference,
    eventId: event.id,
    tierId: tier.id,
    attendeeName: attendee,
    quantity: input.quantity,
    totalCents,
    status: 'pending',
  };

  tier.available -= input.quantity;
  tier.sold += input.quantity;
  store.bookingsByReference.set(reference, booking);
  return booking;
}

export function cancelBooking(store, reference) {
  validateStore(store);
  const bookingReference = validateText(reference, 'Booking reference').toUpperCase();
  const booking = store.bookingsByReference.get(bookingReference);

  if (!booking) {
    throw new DomainError(`Booking "${bookingReference}" was not found.`, 'NOT_FOUND');
  }

  if (booking.status === 'cancelled') {
    throw new DomainError(`Booking "${bookingReference}" is already cancelled.`, 'CONFLICT');
  }

  const { tier } = getTier(store, booking.eventId, booking.tierId);
  if (tier.available + booking.quantity > tier.capacity) {
    throw new DomainError('Cancelling would exceed the tier capacity.', 'CONFLICT');
  }

  tier.available += booking.quantity;
  tier.sold -= booking.quantity;
  booking.status = 'cancelled';
  return booking;
}

export function findBookingByReference(store, reference) {
  validateStore(store);
  const bookingReference = validateText(reference, 'Booking reference').toUpperCase();
  return store.bookingsByReference.get(bookingReference) ?? null;
}

export function joinWaitlist(store, input = {}) {
  validateObject(input, 'Waitlist entry');
  const { event, tier } = getTier(store, input.eventId, input.tierId);
  const attendee = validateText(input.attendeeName, 'Attendee name');
  const quantity = input.quantity === undefined ? 1 : input.quantity;
  validateQuantity(quantity);

  const entry = {
    id: newId(),
    eventId: event.id,
    tierId: tier.id,
    attendeeName: attendee,
    quantity,
  };

  tier.waitlist.enqueue(entry);
  return entry;
}

export function publishEvent(store, eventId, actorId) {
  const event = getEvent(store, eventId);
  const missing = [];

  validateOrganizer(event, actorId);

  if (typeof event.title !== 'string' || event.title.trim().length === 0) {
    missing.push('title');
  }
  if (typeof event.city !== 'string' || event.city.trim().length === 0) {
    missing.push('city');
  }
  if (typeof event.venue !== 'string' || event.venue.trim().length === 0) {
    missing.push('venue');
  }
  if (!isIsoDate(event.date)) {
    missing.push('date');
  }
  if (event.tiers.size === 0) {
    missing.push('ticket tiers');
  }

  if (missing.length > 0) {
    throw new DomainError(
      `Event cannot be published; missing or invalid: ${missing.join(', ')}.`,
      'INVALID_STATE',
    );
  }

  event.status = 'published';
  return event;
}

export function unpublishEvent(store, eventId, actorId) {
  const event = getEvent(store, eventId);
  validateOrganizer(event, actorId);

  if (event.status !== 'published') {
    throw new DomainError('Only a published event can be unpublished.', 'INVALID_STATE');
  }

  event.status = 'unpublished';
  return event;
}

function validateOrganizer(event, actorId) {
  if (event.organizerId !== undefined && actorId !== event.organizerId) {
    throw new DomainError('Only the event organizer may change its publication status.', 'FORBIDDEN');
  }
}

export function listEventSummaries(store, options = {}) {
  validateStore(store);
  validateObject(options, 'List options');
  const publishedOnly = options.publishedOnly === undefined ? true : options.publishedOnly;
  if (typeof publishedOnly !== 'boolean') {
    invalid('publishedOnly must be a boolean.');
  }

  const events = [];
  for (const event of store.events.values()) {
    if (publishedOnly && event.status !== 'published') {
      continue;
    }

    const tiers = Array.from(event.tiers.values(), (tier) => ({
      id: tier.id,
      name: tier.name,
      priceCents: tier.priceCents,
      capacity: tier.capacity,
      available: tier.available,
      seatsLeft: tier.available,
      sold: tier.sold,
    }));
    const cheapestPriceCents = tiers.reduce(
      (cheapest, tier) => Math.min(cheapest, tier.priceCents),
      Infinity,
    );
    const availableSeats = tiers.reduce((total, tier) => {
      const available = total + tier.available;
      if (!Number.isSafeInteger(available)) {
        invalid('Total available seats exceed the safe integer range.');
      }
      return available;
    }, 0);

    events.push({
      id: event.id,
      title: event.title,
      name: event.name,
      city: event.city,
      venue: event.venue,
      date: event.date,
      status: event.status,
      tiers,
      cheapestPriceCents: tiers.length === 0 ? null : cheapestPriceCents,
      availableSeats,
    });
  }

  return events;
}
