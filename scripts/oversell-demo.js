import { openDatabase } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createEventService } from '../src/services/eventService.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';

const ATTEMPTS = 50;
const database = openDatabase(':memory:');
const repository = createSqliteRepository(database);
const eventService = createEventService(repository);
const bookingService = createBookingService(repository, createMockPaymentGateway());

try {
  const event = await eventService.createEvent(
    {
      title: 'Last Ticket Race',
      city: 'Lagos',
      venue: 'Test Hall',
      date: '2027-06-15',
    },
    'demo-organizer',
  );
  const tier = await eventService.addTier(
    event.id,
    { name: 'General admission', priceCents: 5000, capacity: 1 },
    'demo-organizer',
  );
  await eventService.publishEvent(event.id, 'demo-organizer');

  const results = await Promise.all(
    Array.from({ length: ATTEMPTS }, (_, index) =>
      bookingService
        .bookTickets(
          { eventId: event.id, tierId: tier.id, quantity: 1 },
          `attendee-${index + 1}`,
        )
        .then(() => ({ succeeded: true }))
        .catch((error) => {
          if (error.code === 'SOLD_OUT') {
            return { succeeded: false };
          }
          throw error;
        }),
    ),
  );
  const storedTier = await repository.getTier(event.id, tier.id);
  const successes = results.filter((result) => result.succeeded).length;

  console.log(`Booking requests: ${ATTEMPTS}`);
  console.log(`Bookings succeeded: ${successes}`);
  console.log(`Seats sold: ${storedTier.sold}/${storedTier.capacity}`);
} finally {
  repository.close();
}
