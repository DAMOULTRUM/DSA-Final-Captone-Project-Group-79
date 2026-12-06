import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { openDatabase } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';

test('SQLite repository keeps events, tiers, and bookings after reopening', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'event-ticketing-'));
  const databasePath = path.join(directory, 'ticketing.sqlite');
  const firstRepository = createSqliteRepository(openDatabase(databasePath));

  try {
    await firstRepository.createEvent({
      id: 'event-1',
      organizerId: 'organizer-1',
      title: 'Persistent Event',
      city: 'Lagos',
      venue: 'Civic Centre',
      date: '2027-06-15',
      status: 'published',
      tiers: [],
    });
    await firstRepository.addTier('event-1', {
      id: 'tier-1',
      eventId: 'event-1',
      name: 'General',
      priceCents: 2500,
      capacity: 3,
      available: 3,
      sold: 0,
    });
    await firstRepository.createBooking({
      id: 'booking-1',
      reference: 'ABCD-2345',
      attendeeId: 'attendee-1',
      eventId: 'event-1',
      tierId: 'tier-1',
      quantity: 1,
      amountCents: 2500,
      status: 'pending',
    });
  } finally {
    firstRepository.close();
  }

  const reopenedRepository = createSqliteRepository(openDatabase(databasePath));
  try {
    const event = await reopenedRepository.getEvent('event-1');
    assert.equal(event.title, 'Persistent Event');
    assert.deepEqual(event.tiers[0], {
      id: 'tier-1',
      eventId: 'event-1',
      name: 'General',
      priceCents: 2500,
      capacity: 3,
      available: 2,
      sold: 1,
    });
    assert.equal(
      (await reopenedRepository.getBookingByReference('ABCD-2345')).attendeeId,
      'attendee-1',
    );
  } finally {
    reopenedRepository.close();
    await rm(directory, { recursive: true, force: true });
  }
});
