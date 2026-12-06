import { mockBookings, mockEvents } from './mockData.js';

export const HOLD_DURATION_MS = 10 * 60 * 1000;

let nextReference = 1;

function apiError(message, code) {
  const error = new Error(message);
  error.code = code;
  error.response = { error: { code, message } };
  return error;
}

function expirePendingBookings() {
  const now = Date.now();
  for (const booking of mockBookings) {
    if (booking.status !== 'pending' || Date.parse(booking.expiresAt) > now) {
      continue;
    }

    const event = mockEvents.find((item) => item.id === booking.eventId);
    const tier = event?.tiers.find((item) => item.id === booking.tierId);
    if (tier) {
      tier.available += booking.quantity;
      tier.sold -= booking.quantity;
    }
    booking.status = 'expired';
  }
}

function cheapestPrice(event) {
  if (event.tiers.length === 0) {
    return null;
  }
  return Math.min(...event.tiers.map((tier) => tier.priceCents));
}

function availableSeats(event) {
  return event.tiers.reduce((sum, tier) => sum + tier.available, 0);
}

export async function listEvents(criteria = {}) {
  expirePendingBookings();
  if (
    criteria.maxPriceCents !== undefined &&
    (!Number.isSafeInteger(criteria.maxPriceCents) || criteria.maxPriceCents < 0)
  ) {
    throw apiError('Maximum price must be a non-negative whole number of cents.', 'VALIDATION');
  }
  const query = typeof criteria.q === 'string' ? criteria.q.trim().toLowerCase() : '';
  const city = typeof criteria.city === 'string' ? criteria.city.trim().toLowerCase() : '';

  let events = mockEvents.filter((event) => {
    if (event.status !== 'published') {
      return false;
    }
    if (query && !`${event.title} ${event.venue}`.toLowerCase().includes(query)) {
      return false;
    }
    if (city && event.city.toLowerCase() !== city) {
      return false;
    }
    if (
      criteria.maxPriceCents !== undefined &&
      (cheapestPrice(event) === null || cheapestPrice(event) > criteria.maxPriceCents)
    ) {
      return false;
    }
    return criteria.onlyAvailable !== true || availableSeats(event) > 0;
  });

  const sortBy = criteria.sortBy ?? criteria.sort ?? 'date';
  if (!['date', 'price', 'availability'].includes(sortBy)) {
    throw apiError('Sort must be date, price, or availability.', 'VALIDATION');
  }

  events = events.slice().sort((left, right) => {
    let comparison = 0;
    if (sortBy === 'date') {
      comparison = Date.parse(left.date) - Date.parse(right.date);
    } else if (sortBy === 'price') {
      const leftPrice = cheapestPrice(left);
      const rightPrice = cheapestPrice(right);
      comparison = leftPrice === rightPrice
        ? 0
        : leftPrice === null
          ? 1
          : rightPrice === null
            ? -1
            : leftPrice - rightPrice;
    } else {
      comparison = availableSeats(right) - availableSeats(left);
    }

    return comparison || left.title.localeCompare(right.title);
  });

  return events;
}

export async function getEvent(eventId) {
  expirePendingBookings();
  const event = mockEvents.find((item) => item.id === eventId);
  if (!event) {
    throw apiError(`Event "${eventId}" was not found.`, 'NOT_FOUND');
  }
  return event;
}

export async function createBooking(input) {
  expirePendingBookings();
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw apiError('Booking must be an object.', 'VALIDATION');
  }
  const { eventId, tierId, quantity } = input;
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10) {
    throw apiError('Ticket quantity must be an integer from 1 to 10.', 'VALIDATION');
  }

  const event = mockEvents.find((item) => item.id === eventId);
  if (!event) {
    throw apiError(`Event "${eventId}" was not found.`, 'NOT_FOUND');
  }
  if (event.status !== 'published') {
    throw apiError('Tickets can only be booked for a published event.', 'INVALID_STATE');
  }
  const tier = event.tiers.find((item) => item.id === tierId);
  if (!tier) {
    throw apiError(`Tier "${tierId}" was not found.`, 'NOT_FOUND');
  }
  if (tier.available < quantity) {
    throw apiError('There are not enough tickets available.', 'SOLD_OUT');
  }

  const amountCents = tier.priceCents * quantity;
  if (!Number.isSafeInteger(amountCents)) {
    throw apiError('Booking total exceeds the safe whole-cent range.', 'VALIDATION');
  }

  tier.available -= quantity;
  tier.sold += quantity;
  const reference = `MOCK-${String(nextReference).padStart(6, '0')}`;
  nextReference += 1;
  const booking = {
    id: reference,
    reference,
    eventId,
    tierId,
    quantity,
    amountCents,
    status: 'pending',
    expiresAt: new Date(Date.now() + HOLD_DURATION_MS).toISOString(),
  };
  mockBookings.push(booking);
  return { booking: { ...booking } };
}

export async function pay(reference, input = {}) {
  expirePendingBookings();
  if (input.decline !== undefined && typeof input.decline !== 'boolean') {
    throw apiError('Payment decline flag must be a boolean.', 'VALIDATION');
  }

  const booking = mockBookings.find((item) => item.reference === reference);
  if (!booking) {
    throw apiError(`Booking "${reference}" was not found.`, 'NOT_FOUND');
  }
  if (booking.status === 'expired') {
    throw apiError('The ticket hold has expired. Start checkout again.', 'BOOKING_EXPIRED');
  }
  if (booking.status !== 'pending') {
    throw apiError('Only a pending booking can be paid.', 'INVALID_TRANSITION');
  }
  if (input.decline === true) {
    throw apiError('The mock payment was declined. You can try again.', 'PAYMENT_DECLINED');
  }

  booking.status = 'paid';
  return { booking: { ...booking } };
}
