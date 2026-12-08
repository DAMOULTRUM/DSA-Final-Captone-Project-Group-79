import { DomainError } from '../domain/errors.js';

export function createMemoryRepository() {
  const events = new Map();
  const bookings = new Map();
  const users = new Map();
  const usersByEmail = new Map();
  const waitlistEntries = new Map();

  return {
    async createUser(user) {
      if (usersByEmail.has(user.email)) {
        const error = new Error('Email must be unique.');
        error.code = 'ERR_SQLITE_CONSTRAINT_UNIQUE';
        throw error;
      }
      users.set(user.id, user);
      usersByEmail.set(user.email, user);
      return user;
    },

    async getUserByEmail(email) {
      return usersByEmail.get(email) ?? null;
    },

    async getUserById(userId) {
      return users.get(userId) ?? null;
    },

    async createEvent(event) {
      events.set(event.id, event);
      return event;
    },

    async getEvent(eventId) {
      return events.get(eventId) ?? null;
    },

    async updateEvent(event) {
      events.set(event.id, event);
      return event;
    },

    async listEvents() {
      return Array.from(events.values());
    },

    async addTier(eventId, tier) {
      const event = events.get(eventId);
      if (!event) {
        return null;
      }
      event.tiers.push(tier);
      return tier;
    },

    async getTier(eventId, tierId) {
      const event = events.get(eventId);
      return event?.tiers.find((tier) => tier.id === tierId) ?? null;
    },

    async updateTier(tier) {
      const event = events.get(tier.eventId);
      if (!event) {
        return null;
      }
      const index = event.tiers.findIndex((storedTier) => storedTier.id === tier.id);
      if (index < 0) {
        return null;
      }
      event.tiers[index] = tier;
      return tier;
    },

    async createBooking(booking) {
      const event = events.get(booking.eventId);
      const tier = event?.tiers.find((storedTier) => storedTier.id === booking.tierId);
      if (!tier) {
        throw new DomainError(`Tier "${booking.tierId}" was not found.`, 'NOT_FOUND');
      }
      if (tier.available < booking.quantity) {
        throw new DomainError(`Only ${tier.available} ticket(s) remain in "${tier.name}".`, 'SOLD_OUT');
      }
      tier.available -= booking.quantity;
      tier.sold += booking.quantity;
      booking.createdAt ??= new Date().toISOString();
      bookings.set(booking.reference, booking);
      return booking;
    },

    async getBookingByReference(reference) {
      return bookings.get(reference) ?? null;
    },

    async listBookingsByAttendee(attendeeId) {
      return Array.from(bookings.values()).filter((booking) => booking.attendeeId === attendeeId);
    },

    async updateBooking(booking) {
      bookings.set(booking.reference, booking);
      return booking;
    },

    async compareAndSetBookingStatus(reference, expectedStatus, nextStatus) {
      const booking = bookings.get(reference);
      if (!booking || booking.status !== expectedStatus) {
        return null;
      }
      booking.status = nextStatus;
      return booking;
    },

    async checkInBooking(reference, eventId, checkedInAt) {
      const booking = bookings.get(reference);
      if (!booking || booking.eventId !== eventId || booking.status !== 'paid') {
        return null;
      }
      booking.status = 'checked_in';
      booking.checkedInAt = checkedInAt;
      return booking;
    },

    async transitionBookingAndRelease(reference, expectedStatus, nextStatus, cancelReason = null) {
      const booking = bookings.get(reference);
      if (!booking || booking.status !== expectedStatus) {
        return null;
      }
      const event = events.get(booking.eventId);
      const tier = event?.tiers.find((item) => item.id === booking.tierId);
      if (!tier || tier.available + booking.quantity > tier.capacity || tier.sold < booking.quantity) {
        throw new DomainError('Booking seats cannot be released safely.', 'CONFLICT');
      }
      booking.status = nextStatus;
      booking.cancelReason = cancelReason;
      tier.available += booking.quantity;
      tier.sold -= booking.quantity;
      return booking;
    },

    async listExpiredPendingBookings(cutoff) {
      return Array.from(bookings.values()).filter(
        (booking) => booking.status === 'pending' && booking.createdAt <= cutoff,
      );
    },

    async createWaitlistEntry(entry) {
      const event = events.get(entry.eventId);
      const tier = event?.tiers.find((item) => item.id === entry.tierId);
      if (!tier) {
        throw new DomainError('Ticket tier was not found.', 'NOT_FOUND');
      }
      if (tier.available > 0) {
        throw new DomainError('Waitlists are only available for sold-out ticket tiers.', 'NOT_SOLD_OUT');
      }
      if (entry.quantity > tier.capacity) {
        throw new DomainError('Waitlist quantity cannot exceed the tier capacity.', 'VALIDATION');
      }
      const duplicate = Array.from(waitlistEntries.values()).some(
        (current) =>
          current.tierId === entry.tierId &&
          current.attendeeId === entry.attendeeId &&
          ['waiting', 'offered'].includes(current.status),
      );
      if (duplicate) {
        throw new DomainError('You are already on this waitlist.', 'ALREADY_ON_WAITLIST');
      }
      waitlistEntries.set(entry.id, { ...entry, status: 'waiting' });
      return waitlistEntries.get(entry.id);
    },

    async listWaitlistOffers(attendeeId) {
      return Array.from(waitlistEntries.values()).filter(
        (entry) => entry.attendeeId === attendeeId && entry.status === 'offered',
      );
    },

    async getWaitlistEntry(entryId) {
      return waitlistEntries.get(entryId) ?? null;
    },

    async listExpiredWaitlistOffers(now) {
      return Array.from(waitlistEntries.values()).filter(
        (entry) => entry.status === 'offered' && entry.offerExpiresAt <= now,
      );
    },

    async offerNextWaitlistEntry(eventId, tierId, now, offerExpiresAt) {
      const entries = Array.from(waitlistEntries.values());
      if (entries.some((entry) => entry.tierId === tierId && entry.status === 'offered')) {
        return null;
      }
      const event = events.get(eventId);
      const tier = event?.tiers.find((item) => item.id === tierId);
      if (!tier) {
        throw new DomainError('Ticket tier was not found.', 'NOT_FOUND');
      }
      const entry = entries
        .filter((item) => item.tierId === tierId && item.status === 'waiting')
        .sort((left, right) => left.createdAt.localeCompare(right.createdAt))[0];
      if (!entry || tier.available < entry.quantity) {
        return null;
      }
      tier.available -= entry.quantity;
      tier.sold += entry.quantity;
      entry.status = 'offered';
      entry.offerExpiresAt = offerExpiresAt;
      return entry;
    },

    async expireWaitlistOffer(entryId, now) {
      const entry = waitlistEntries.get(entryId);
      if (
        !entry ||
        entry.status !== 'offered' ||
        entry.offerExpiresAt > now
      ) {
        return null;
      }
      const event = events.get(entry.eventId);
      const tier = event?.tiers.find((item) => item.id === entry.tierId);
      if (!tier || tier.available + entry.quantity > tier.capacity || tier.sold < entry.quantity) {
        throw new DomainError('Expired offer seats cannot be released safely.', 'CONFLICT');
      }
      entry.status = 'expired';
      tier.available += entry.quantity;
      tier.sold -= entry.quantity;
      return entry;
    },

    async acceptWaitlistOffer(entryId, now, booking) {
      const entry = waitlistEntries.get(entryId);
      if (!entry || entry.status !== 'offered' || entry.offerExpiresAt <= now) {
        return null;
      }
      entry.status = 'accepted';
      entry.bookingReference = booking.reference;
      booking.createdAt ??= now;
      bookings.set(booking.reference, booking);
      return { entry, booking };
    },
  };
}
