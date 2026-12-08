import { DomainError } from '../domain/errors.js';
import { systemClock } from '../lib/clock.js';
import { verifyTicketToken } from '../lib/ticketToken.js';

function invalid(message = 'Ticket code is invalid or cannot be used.') {
  throw new DomainError(message, 'INVALID');
}

function requiredText(value, label) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    invalid(`${label} must be a non-empty string.`);
  }
  return value.trim();
}

export function createCheckinService(repository, { secret, clock = systemClock } = {}) {
  return {
    async checkIn(input) {
      if (!input || typeof input !== 'object' || Array.isArray(input)) {
        invalid('Check-in details must be an object.');
      }

      const code = requiredText(input.code, 'Ticket code');
      if (code.length > 2048) {
        invalid();
      }
      const eventId = requiredText(input.eventId, 'Event id');
      const now = clock.now();
      const claims = verifyTicketToken(code, { secret, now: now.getTime() });
      if (!claims) {
        invalid();
      }

      const checkedInAt = now.toISOString();
      const booking = await repository.checkInBooking(
        claims.reference,
        eventId,
        checkedInAt,
      );
      if (booking) {
        return {
          reference: booking.reference,
          eventId: booking.eventId,
          status: booking.status,
          checkedInAt: booking.checkedInAt,
        };
      }

      const existing = await repository.getBookingByReference(claims.reference);
      if (
        !existing ||
        existing.eventId !== eventId ||
        existing.status !== 'checked_in'
      ) {
        invalid();
      }

      throw new DomainError(
        `Ticket was already checked in at ${existing.checkedInAt}.`,
        'DUPLICATE_SCAN',
        { firstUsedAt: existing.checkedInAt },
      );
    },
  };
}
