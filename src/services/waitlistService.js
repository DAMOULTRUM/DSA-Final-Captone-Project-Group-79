import { DomainError } from '../domain/errors.js';
import { newId, newReference } from '../domain/ids.js';
import { systemClock } from '../lib/clock.js';

const DEFAULT_OFFER_DURATION_MS = 10 * 60 * 1000;

function invalid(message) {
  throw new DomainError(message, 'VALIDATION');
}

function requiredText(value, label) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    invalid(`${label} must be a non-empty string.`);
  }
  return value.trim();
}

function validateQuantity(value) {
  if (!Number.isSafeInteger(value) || value < 1 || value > 10) {
    invalid('Ticket quantity must be an integer from 1 to 10.');
  }
}

export function createWaitlistService(
  repository,
  {
    clock = systemClock,
    seatService,
    offerDurationMs = DEFAULT_OFFER_DURATION_MS,
  } = {},
) {
  if (!Number.isSafeInteger(offerDurationMs) || offerDurationMs <= 0) {
    throw new TypeError('Waitlist offer duration must be a positive number of milliseconds.');
  }
  if (!seatService || typeof seatService.releaseWaitlistOffer !== 'function') {
    throw new TypeError('A seat service is required to manage waitlist offer expiry.');
  }

  async function offerNext(eventId, tierId) {
    const now = clock.now();
    return repository.offerNextWaitlistEntry(
      eventId,
      tierId,
      now.toISOString(),
      new Date(now.getTime() + offerDurationMs).toISOString(),
    );
  }

  async function expireOffers(at = clock.now()) {
    const now = at.toISOString();
    const expired = await repository.listExpiredWaitlistOffers(now);
    let count = 0;
    for (const offer of expired) {
      if (await seatService.releaseWaitlistOffer(offer.id, now)) {
        count += 1;
      }
    }
    return count;
  }

  return {
    async join(input, attendeeId) {
      if (!input || typeof input !== 'object' || Array.isArray(input)) {
        invalid('Waitlist details must be an object.');
      }
      const eventId = requiredText(input.eventId, 'Event id');
      const tierId = requiredText(input.tierId, 'Tier id');
      const quantity = input.quantity === undefined ? 1 : input.quantity;
      validateQuantity(quantity);

      const entry = await repository.createWaitlistEntry({
        id: newId(),
        attendeeId: requiredText(attendeeId, 'Attendee id'),
        eventId,
        tierId,
        quantity,
        createdAt: clock.now().toISOString(),
      });
      return entry;
    },

    async listOffers(attendeeId) {
      await expireOffers();
      const offers = await repository.listWaitlistOffers(requiredText(attendeeId, 'Attendee id'));
      return Promise.all(offers.map(async (offer) => {
        const event = await repository.getEvent(offer.eventId);
        const tier = await repository.getTier(offer.eventId, offer.tierId);
        return {
          ...offer,
          eventTitle: event?.title ?? 'Event',
          tierName: tier?.name ?? 'Ticket tier',
        };
      }));
    },

    async accept(entryId, attendeeId) {
      const id = requiredText(entryId, 'Waitlist offer id');
      const ownerId = requiredText(attendeeId, 'Attendee id');
      const entry = await repository.getWaitlistEntry(id);
      if (!entry || entry.attendeeId !== ownerId) {
        throw new DomainError('Waitlist offer was not found.', 'NOT_FOUND');
      }

      const now = clock.now();
      const nowText = now.toISOString();
      if (entry.status !== 'offered' || entry.offerExpiresAt <= nowText) {
        if (entry.status === 'offered') {
          await seatService.releaseWaitlistOffer(entry.id, nowText);
        }
        throw new DomainError('This waitlist offer has expired.', 'OFFER_EXPIRED');
      }

      const tier = await repository.getTier(entry.eventId, entry.tierId);
      if (!tier) {
        throw new DomainError(`Tier "${entry.tierId}" was not found.`, 'NOT_FOUND');
      }
      const amountCents = tier.priceCents * entry.quantity;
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
        attendeeId: ownerId,
        eventId: entry.eventId,
        tierId: entry.tierId,
        quantity: entry.quantity,
        amountCents,
        status: 'pending',
        createdAt: nowText,
      };
      const accepted = await repository.acceptWaitlistOffer(id, nowText, booking);
      if (!accepted) {
        const latest = await repository.getWaitlistEntry(id);
        if (latest?.status === 'offered') {
          await seatService.releaseWaitlistOffer(id, nowText);
        }
        throw new DomainError('This waitlist offer has expired.', 'OFFER_EXPIRED');
      }

      await offerNext(entry.eventId, entry.tierId);
      return accepted.booking;
    },

    async offerNext(eventId, tierId) {
      return offerNext(eventId, tierId);
    },

    expireOffers,
  };
}
