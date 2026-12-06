import { DomainError } from '../domain/errors.js';
import { openDatabase } from '../db/connection.js';

function eventFromRow(row, tiers) {
  return {
    id: row.id,
    organizerId: row.organizer_id,
    title: row.title,
    city: row.city,
    venue: row.venue,
    date: row.date,
    status: row.status,
    tiers,
  };
}

function tierFromRow(row) {
  return {
    id: row.id,
    eventId: row.event_id,
    name: row.name,
    priceCents: row.price_cents,
    capacity: row.capacity,
    available: row.available,
    sold: row.sold,
  };
}

function bookingFromRow(row) {
  return {
    id: row.id,
    reference: row.reference,
    attendeeId: row.attendee_id,
    eventId: row.event_id,
    tierId: row.tier_id,
    quantity: row.quantity,
    amountCents: row.amount_cents,
    status: row.status,
  };
}

export function createSqliteRepository(database = openDatabase()) {
  const ensureUser = database.prepare(
    'INSERT INTO users (id) VALUES (?) ON CONFLICT (id) DO NOTHING',
  );
  const getEventStatement = database.prepare('SELECT * FROM events WHERE id = ?');
  const getTiersStatement = database.prepare(
    'SELECT * FROM ticket_tiers WHERE event_id = ? ORDER BY rowid',
  );
  const getTierStatement = database.prepare(
    'SELECT * FROM ticket_tiers WHERE event_id = ? AND id = ?',
  );
  const getBookingStatement = database.prepare(
    'SELECT * FROM bookings WHERE reference = ?',
  );
  const reserveTierStatement = database.prepare(
    `UPDATE ticket_tiers
     SET available = available - ?, sold = sold + ?
     WHERE id = ? AND available >= ? AND sold + ? <= capacity`,
  );
  const insertBookingStatement = database.prepare(
    `INSERT INTO bookings
     (id, reference, attendee_id, event_id, tier_id, quantity, amount_cents, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const getUserByIdStatement = database.prepare('SELECT * FROM users WHERE id = ?');
  const getUserByEmailStatement = database.prepare('SELECT * FROM users WHERE email = ?');

  function userFromRow(row) {
    return row
      ? {
          id: row.id,
          email: row.email,
          passwordHash: row.password_hash,
          role: row.role,
        }
      : null;
  }

  function getEvent(eventId) {
    const row = getEventStatement.get(eventId);
    if (!row) {
      return null;
    }
    const tiers = getTiersStatement.all(eventId).map(tierFromRow);
    return eventFromRow(row, tiers);
  }

  function getTier(eventId, tierId) {
    const row = getTierStatement.get(eventId, tierId);
    return row ? tierFromRow(row) : null;
  }

  return {
    async createUser(user) {
      database.prepare(
        'INSERT INTO users (id, email, password_hash, role) VALUES (?, ?, ?, ?)',
      ).run(user.id, user.email, user.passwordHash, user.role);
      return user;
    },

    async getUserByEmail(email) {
      return userFromRow(getUserByEmailStatement.get(email));
    },

    async getUserById(userId) {
      return userFromRow(getUserByIdStatement.get(userId));
    },

    async createEvent(event) {
      database.prepare(
        "INSERT INTO users (id, role) VALUES (?, 'organizer') ON CONFLICT (id) DO NOTHING",
      ).run(event.organizerId);
      database.prepare(
        `INSERT INTO events (id, organizer_id, title, city, venue, date, status)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        event.id,
        event.organizerId,
        event.title,
        event.city,
        event.venue,
        event.date,
        event.status,
      );
      return getEvent(event.id);
    },

    async getEvent(eventId) {
      return getEvent(eventId);
    },

    async updateEvent(event) {
      const result = database.prepare(
        `UPDATE events
         SET organizer_id = ?, title = ?, city = ?, venue = ?, date = ?, status = ?
         WHERE id = ?`,
      ).run(
        event.organizerId,
        event.title,
        event.city,
        event.venue,
        event.date,
        event.status,
        event.id,
      );
      return Number(result.changes) === 0 ? null : getEvent(event.id);
    },

    async listEvents() {
      return database.prepare('SELECT * FROM events ORDER BY rowid').all().map((row) =>
        eventFromRow(row, getTiersStatement.all(row.id).map(tierFromRow)),
      );
    },

    async addTier(eventId, tier) {
      database.prepare(
        `INSERT INTO ticket_tiers
         (id, event_id, name, price_cents, capacity, available, sold)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        tier.id,
        eventId,
        tier.name,
        tier.priceCents,
        tier.capacity,
        tier.available,
        tier.sold,
      );
      return tier;
    },

    async getTier(eventId, tierId) {
      return getTier(eventId, tierId);
    },

    async updateTier(tier) {
      const result = database.prepare(
        `UPDATE ticket_tiers
         SET name = ?, price_cents = ?, capacity = ?, available = ?, sold = ?
         WHERE id = ? AND event_id = ?`,
      ).run(
        tier.name,
        tier.priceCents,
        tier.capacity,
        tier.available,
        tier.sold,
        tier.id,
        tier.eventId,
      );
      return Number(result.changes) === 0 ? null : getTier(tier.eventId, tier.id);
    },

    async createBooking(booking) {
      database.exec('BEGIN');
      try {
        const reservation = reserveTierStatement.run(
          booking.quantity,
          booking.quantity,
          booking.tierId,
          booking.quantity,
          booking.quantity,
        );
        if (Number(reservation.changes) === 0) {
          throw new DomainError('The requested tickets are sold out.', 'SOLD_OUT');
        }

        ensureUser.run(booking.attendeeId);
        insertBookingStatement.run(
          booking.id,
          booking.reference,
          booking.attendeeId,
          booking.eventId,
          booking.tierId,
          booking.quantity,
          booking.amountCents,
          booking.status,
        );
        database.exec('COMMIT');
      } catch (error) {
        database.exec('ROLLBACK');
        throw error;
      }
      return booking;
    },

    async getBookingByReference(reference) {
      const row = getBookingStatement.get(reference);
      return row ? bookingFromRow(row) : null;
    },

    async listBookingsByAttendee(attendeeId) {
      return database.prepare(
        'SELECT * FROM bookings WHERE attendee_id = ? ORDER BY rowid DESC',
      ).all(attendeeId).map(bookingFromRow);
    },

    async updateBooking(booking) {
      const result = database.prepare(
        `UPDATE bookings
         SET attendee_id = ?, event_id = ?, tier_id = ?, quantity = ?, amount_cents = ?, status = ?
         WHERE reference = ?`,
      ).run(
        booking.attendeeId,
        booking.eventId,
        booking.tierId,
        booking.quantity,
        booking.amountCents,
        booking.status,
        booking.reference,
      );
      if (Number(result.changes) === 0) {
        throw new DomainError(`Booking "${booking.reference}" was not found.`, 'NOT_FOUND');
      }
      return booking;
    },

    close() {
      database.close();
    },
  };
}
