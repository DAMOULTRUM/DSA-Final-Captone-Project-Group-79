import { DomainError } from './errors.js';

export const BOOKING_STATES = Object.freeze([
  'pending',
  'paid',
  'refunding',
  'cancelled',
  'refunded',
  'checked_in',
]);

const transitions = Object.freeze({
  pending: Object.freeze(['paid', 'cancelled']),
  paid: Object.freeze(['checked_in', 'refunding', 'cancelled']),
  refunding: Object.freeze(['refunded', 'paid']),
  cancelled: Object.freeze([]),
  refunded: Object.freeze([]),
  checked_in: Object.freeze([]),
});

export function canTransition(from, to) {
  return Object.hasOwn(transitions, from) && transitions[from].includes(to);
}

export function assertTransition(from, to) {
  if (!canTransition(from, to)) {
    throw new DomainError(
      `Booking cannot transition from "${from}" to "${to}".`,
      'INVALID_TRANSITION',
    );
  }
}
