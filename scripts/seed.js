import { openDatabase } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';

const EVENT_ID = 'seed-lagos-tech-meetup';
const TIER_ID = 'seed-general-admission';
const BOOKING_REFERENCE = 'SEED-BOOKING-01';
const database = openDatabase();
const repository = createSqliteRepository(database);

try {
  if (await repository.getEvent(EVENT_ID)) {
    console.log('Seed data already exists; no changes made.');
  } else {
    await repository.createEvent({
      id: EVENT_ID,
      organizerId: 'seed-organizer',
      title: 'Lagos Tech Meetup',
      city: 'Lagos',
      venue: 'Civic Centre',
      date: '2027-06-15',
      status: 'published',
      tiers: [],
    });
    await repository.addTier(EVENT_ID, {
      id: TIER_ID,
      eventId: EVENT_ID,
      name: 'General admission',
      priceCents: 5000,
      capacity: 100,
      available: 100,
      sold: 0,
    });
    await repository.createBooking({
      id: 'seed-booking-01',
      reference: BOOKING_REFERENCE,
      attendeeId: 'seed-attendee',
      eventId: EVENT_ID,
      tierId: TIER_ID,
      quantity: 1,
      amountCents: 5000,
      status: 'paid',
    });
    console.log(`Seeded ${EVENT_ID} with one booking.`);
  }
} finally {
  repository.close();
}
