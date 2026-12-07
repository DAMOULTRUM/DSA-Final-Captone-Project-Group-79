import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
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

test('SQLite upgrades a Build 4 users table with login fields', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'event-ticketing-migration-'));
  const databasePath = path.join(directory, 'ticketing.sqlite');
  const legacyDatabase = new DatabaseSync(databasePath);
  legacyDatabase.exec(
    `CREATE TABLE users (
       id TEXT PRIMARY KEY,
       created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
     );
     INSERT INTO users (id) VALUES ('legacy-user');`,
  );
  legacyDatabase.close();

  const repository = createSqliteRepository(openDatabase(databasePath));
  try {
    const user = await repository.createUser({
      id: 'new-user',
      email: 'new@example.test',
      passwordHash: 'scrypt-hash',
      role: 'attendee',
    });
    assert.equal((await repository.getUserByEmail('new@example.test')).id, user.id);
    assert.equal((await repository.getUserById('legacy-user')).role, 'attendee');
  } finally {
    repository.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('SQLite migrates existing bookings for refunds and expiry without losing rows', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'event-ticketing-build8-migration-'));
  const databasePath = path.join(directory, 'ticketing.sqlite');
  const legacyDatabase = new DatabaseSync(databasePath);
  legacyDatabase.exec(
    `CREATE TABLE users (
       id TEXT PRIMARY KEY,
       role TEXT NOT NULL DEFAULT 'attendee'
     );
     CREATE TABLE events (
       id TEXT PRIMARY KEY,
       organizer_id TEXT NOT NULL,
       title TEXT NOT NULL,
       city TEXT NOT NULL,
       venue TEXT NOT NULL,
       date TEXT NOT NULL,
       status TEXT NOT NULL
     );
     CREATE TABLE ticket_tiers (
       id TEXT PRIMARY KEY,
       event_id TEXT NOT NULL,
       name TEXT NOT NULL,
       price_cents INTEGER NOT NULL,
       capacity INTEGER NOT NULL,
       available INTEGER NOT NULL,
       sold INTEGER NOT NULL
     );
     CREATE TABLE bookings (
       id TEXT PRIMARY KEY,
       reference TEXT NOT NULL UNIQUE,
       attendee_id TEXT NOT NULL,
       event_id TEXT NOT NULL,
       tier_id TEXT NOT NULL,
       quantity INTEGER NOT NULL,
       amount_cents INTEGER NOT NULL,
       status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'cancelled', 'refunded', 'checked_in'))
     );
     INSERT INTO users (id, role) VALUES ('organizer', 'organizer'), ('attendee', 'attendee');
     INSERT INTO events (id, organizer_id, title, city, venue, date, status)
       VALUES ('event', 'organizer', 'Event', 'Lagos', 'Hall', '2027-06-15', 'published');
     INSERT INTO ticket_tiers (id, event_id, name, price_cents, capacity, available, sold)
       VALUES ('tier', 'event', 'General', 500, 2, 1, 1);
     INSERT INTO bookings
       (id, reference, attendee_id, event_id, tier_id, quantity, amount_cents, status)
       VALUES ('booking', 'ABCD-2345', 'attendee', 'event', 'tier', 1, 500, 'paid');`,
  );
  legacyDatabase.close();

  const repository = createSqliteRepository(openDatabase(databasePath));
  try {
    const booking = await repository.getBookingByReference('ABCD-2345');
    assert.equal(booking.status, 'paid');
    assert.equal(typeof booking.createdAt, 'string');
    assert.equal(booking.cancelReason, null);
    assert.equal(
      (await repository.compareAndSetBookingStatus('ABCD-2345', 'paid', 'refunding')).status,
      'refunding',
    );
    const refunded = await repository.transitionBookingAndRelease(
      'ABCD-2345',
      'refunding',
      'refunded',
    );
    assert.equal(refunded.status, 'refunded');
    assert.equal((await repository.getTier('event', 'tier')).available, 2);
  } finally {
    repository.close();
    await rm(directory, { recursive: true, force: true });
  }
});
