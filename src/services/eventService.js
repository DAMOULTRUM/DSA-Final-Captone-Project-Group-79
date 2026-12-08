import { DomainError } from '../domain/errors.js';
import { newId } from '../domain/ids.js';
import { isIsoDate } from '../domain/dateUtils.js';
import { searchEvents } from '../domain/eventSearch.js';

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

function assertOrganizer(event, organizerId) {
  if (event.organizerId !== organizerId) {
    throw new DomainError('Only the event organizer may manage this event.', 'FORBIDDEN');
  }
}

export function createEventService(repository) {
  return {
    async getEvent(eventId) {
      const event = await repository.getEvent(eventId);
      if (!event || event.status !== 'published') {
        throw new DomainError(`Event "${eventId}" was not found.`, 'NOT_FOUND');
      }
      return event;
    },

    async createEvent(input, organizerId) {
      validateInput(input, 'Event');
      const title = requiredText(input.title, 'Event title');
      const city = requiredText(input.city, 'Event city');
      const venue = requiredText(input.venue, 'Event venue');
      if (!isIsoDate(input.date)) {
        invalid('Event date must be a valid ISO date or date-time.');
      }

      const event = {
        id: newId(),
        organizerId: requiredText(organizerId, 'Organizer id'),
        title,
        city,
        venue,
        date: input.date,
        status: 'draft',
        tiers: [],
      };
      return repository.createEvent(event);
    },

    async addTier(eventId, input, organizerId) {
      validateInput(input, 'Tier');
      const event = await repository.getEvent(eventId);
      if (!event) {
        throw new DomainError(`Event "${eventId}" was not found.`, 'NOT_FOUND');
      }
      assertOrganizer(event, organizerId);
      if (event.status !== 'draft') {
        throw new DomainError('Ticket tiers can only be added to draft events.', 'INVALID_STATE');
      }

      const name = requiredText(input.name, 'Tier name');
      if (!Number.isSafeInteger(input.priceCents) || input.priceCents < 0) {
        invalid('Price must be a non-negative whole number of cents.');
      }
      if (!Number.isSafeInteger(input.capacity) || input.capacity < 1) {
        invalid('Capacity must be a positive safe integer.');
      }

      return repository.addTier(event.id, {
        id: newId(),
        eventId: event.id,
        name,
        priceCents: input.priceCents,
        capacity: input.capacity,
        available: input.capacity,
        sold: 0,
      });
    },

    async updateEvent(eventId, input, organizerId) {
      validateInput(input, 'Event');
      const event = await repository.getEvent(eventId);
      if (!event) {
        throw new DomainError(`Event "${eventId}" was not found.`, 'NOT_FOUND');
      }
      assertOrganizer(event, organizerId);

      const changes = {};
      if (Object.hasOwn(input, 'title')) {
        changes.title = requiredText(input.title, 'Event title');
      }
      if (Object.hasOwn(input, 'city')) {
        changes.city = requiredText(input.city, 'Event city');
      }
      if (Object.hasOwn(input, 'venue')) {
        changes.venue = requiredText(input.venue, 'Event venue');
      }
      if (Object.hasOwn(input, 'date')) {
        if (!isIsoDate(input.date)) {
          invalid('Event date must be a valid ISO date or date-time.');
        }
        changes.date = input.date;
      }
      if (Object.keys(changes).length === 0) {
        invalid('At least one event field must be provided.');
      }

      return repository.updateEvent({ ...event, ...changes });
    },

    async publishEvent(eventId, organizerId) {
      const event = await repository.getEvent(eventId);
      if (!event) {
        throw new DomainError(`Event "${eventId}" was not found.`, 'NOT_FOUND');
      }
      assertOrganizer(event, organizerId);
      if (event.status !== 'draft' && event.status !== 'unpublished') {
        throw new DomainError('Only a draft or unpublished event can be published.', 'INVALID_STATE');
      }
      if (event.tiers.length === 0) {
        throw new DomainError('Event cannot be published without ticket tiers.', 'INVALID_STATE');
      }
      event.status = 'published';
      return repository.updateEvent(event);
    },

    async unpublishEvent(eventId, organizerId) {
      const event = await repository.getEvent(eventId);
      if (!event) {
        throw new DomainError(`Event "${eventId}" was not found.`, 'NOT_FOUND');
      }
      assertOrganizer(event, organizerId);
      if (event.status !== 'published') {
        throw new DomainError('Only a published event can be unpublished.', 'INVALID_STATE');
      }
      event.status = 'unpublished';
      return repository.updateEvent(event);
    },

    async searchEvents(criteria, sortBy) {
      const events = await repository.listEvents();
      const summaries = events
        .filter((event) => event.status === 'published')
        .map((event) => ({
          ...event,
          availableSeats: event.tiers.reduce((total, tier) => total + tier.available, 0),
        }));
      return searchEvents(summaries, criteria, sortBy);
    },
  };
}
