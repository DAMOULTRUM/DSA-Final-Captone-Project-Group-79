import { DomainError } from '../domain/errors.js';

export function createMemoryRepository() {
  const events = new Map();
  const bookings = new Map();
  const users = new Map();
  const usersByEmail = new Map();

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
  };
}
