import { DomainError } from './errors.js';
import { newId, newReference } from './ids.js';
import { Queue } from './waitlistQueue.js';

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
  const event = {
    id: newId(),
    name: validateText(input.name, 'Event name'),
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

  const reference = newReference();
  if (store.bookingsByReference.has(reference)) {
    throw new DomainError('Could not generate a unique booking reference.', 'ID_COLLISION');
  }

  const booking = {
    id: newId(),
    reference,
    eventId: event.id,
    tierId: tier.id,
    attendeeName: attendee,
    quantity: input.quantity,
    totalCents,
    status: 'confirmed',
  };

  tier.available -= input.quantity;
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
