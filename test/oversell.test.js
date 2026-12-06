import assert from 'node:assert/strict';
import test from 'node:test';
import { openDatabase } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createEventService } from '../src/services/eventService.js';

test('50 simultaneous SQLite bookings reserve a one-seat tier once', async () => {
  const repository = createSqliteRepository(openDatabase(':memory:'));
  const eventService = createEventService(repository);
  const bookingService = createBookingService(repository, createMockPaymentGateway());

  try {
    const event = await eventService.createEvent(
      {
        title: 'Oversell Test',
        city: 'Lagos',
        venue: 'Test Hall',
        date: '2027-06-15',
      },
      'organizer-1',
    );
    const tier = await eventService.addTier(
      event.id,
      { name: 'Last seat', priceCents: 1000, capacity: 1 },
      'organizer-1',
    );
    await eventService.publishEvent(event.id, 'organizer-1');

    const outcomes = await Promise.all(
      Array.from({ length: 50 }, (_, index) =>
        bookingService
          .bookTickets(
            { eventId: event.id, tierId: tier.id, quantity: 1 },
            `attendee-${index + 1}`,
          )
          .then(() => 'success')
          .catch((error) => error.code),
      ),
    );
    const storedTier = await repository.getTier(event.id, tier.id);

    assert.equal(outcomes.filter((outcome) => outcome === 'success').length, 1);
    assert.equal(outcomes.filter((outcome) => outcome === 'SOLD_OUT').length, 49);
    assert.equal(storedTier.sold, 1);
    assert.equal(storedTier.sold <= storedTier.capacity, true);
  } finally {
    repository.close();
  }
});
