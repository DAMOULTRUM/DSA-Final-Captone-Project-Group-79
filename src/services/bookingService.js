import { DomainError } from '../domain/errors.js';
import { newId, newReference } from '../domain/ids.js';
import { assertTransition } from '../domain/bookingStateMachine.js';

function invalid(message) {
  throw new DomainError(message, 'VALIDATION');
}

function requiredText(value, label) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    invalid(`${label} must be a non-empty string.`);
  }
  return value.trim();
}

function validateInput(input, label) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    invalid(`${label} must be an object.`);
  }
}

function assertOwner(booking, userId, conceal = false) {
  if (booking.attendeeId !== userId) {
    throw new DomainError(
      conceal ? 'Booking was not found.' : 'Only the attendee who made this booking may manage it.',
      conceal ? 'NOT_FOUND' : 'FORBIDDEN',
    );
  }
}

async function findBooking(repository, reference) {
  const normalizedReference = requiredText(reference, 'Booking reference').toUpperCase();
  const booking = await repository.getBookingByReference(normalizedReference);
  if (!booking) {
    throw new DomainError(`Booking "${normalizedReference}" was not found.`, 'NOT_FOUND');
  }
  return booking;
}

export function createBookingService(repository, paymentGateway) {
  return {
    async listBookings(attendeeId) {
      return repository.listBookingsByAttendee(requiredText(attendeeId, 'Attendee id'));
    },

    async getBooking(reference, attendeeId) {
      const booking = await findBooking(repository, reference);
      assertOwner(booking, requiredText(attendeeId, 'Attendee id'), true);
      return booking;
    },

    async bookTickets(input, attendeeId) {
      validateInput(input, 'Booking');
      const eventId = requiredText(input.eventId, 'Event id');
      const tierId = requiredText(input.tierId, 'Tier id');
      const quantity = input.quantity;
      if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10) {
        invalid('Ticket quantity must be an integer from 1 to 10.');
      }

      const event = await repository.getEvent(eventId);
      if (!event) {
        throw new DomainError(`Event "${eventId}" was not found.`, 'NOT_FOUND');
      }
      if (event.status !== 'published') {
        throw new DomainError('Tickets can only be booked for a published event.', 'INVALID_STATE');
      }

      const tier = await repository.getTier(eventId, tierId);
      if (!tier) {
        throw new DomainError(`Tier "${tierId}" was not found.`, 'NOT_FOUND');
      }
      const amountCents = tier.priceCents * quantity;
      if (!Number.isSafeInteger(amountCents)) {
        invalid('Booking total exceeds the safe whole-cent range.');
      }

      let reference = newReference();
      while (await repository.getBookingByReference(reference)) {
        reference = newReference();
      }

      const booking = {
        id: newId(),
        reference,
        attendeeId: requiredText(attendeeId, 'Attendee id'),
        eventId,
        tierId,
        quantity,
        amountCents,
        status: 'pending',
      };
      await repository.createBooking(booking);
      return booking;
    },

    async payBooking(reference, attendeeId, input = {}) {
      const booking = await findBooking(repository, reference);
      assertOwner(booking, requiredText(attendeeId, 'Attendee id'));
      assertTransition(booking.status, 'paid');
      validateInput(input, 'Payment');
      if (input.decline !== undefined && typeof input.decline !== 'boolean') {
        invalid('Payment decline flag must be a boolean.');
      }

      const result = await paymentGateway.charge({ decline: input.decline === true });
      if (result.status === 'declined') {
        throw new DomainError('The mock payment was declined.', 'PAYMENT_DECLINED');
      }
      if (result.status !== 'succeeded') {
        throw new Error('Mock payment gateway returned an invalid result.');
      }

      booking.status = 'paid';
      await repository.updateBooking(booking);
      return booking;
    },

    async cancelBooking(reference, attendeeId) {
      const booking = await findBooking(repository, reference);
      assertOwner(booking, requiredText(attendeeId, 'Attendee id'), true);
      if (booking.status !== 'pending') {
        throw new DomainError(
          'Only unpaid bookings can be cancelled in this build.',
          'INVALID_TRANSITION',
        );
      }
      assertTransition(booking.status, 'cancelled');

      const tier = await repository.getTier(booking.eventId, booking.tierId);
      if (!tier) {
        throw new DomainError(`Tier "${booking.tierId}" was not found.`, 'NOT_FOUND');
      }
      if (tier.available + booking.quantity > tier.capacity) {
        throw new DomainError('Cancelling would exceed the tier capacity.', 'CONFLICT');
      }

      tier.available += booking.quantity;
      tier.sold -= booking.quantity;
      await repository.updateTier(tier);
      booking.status = 'cancelled';
      await repository.updateBooking(booking);
      return booking;
    },
  };
}
