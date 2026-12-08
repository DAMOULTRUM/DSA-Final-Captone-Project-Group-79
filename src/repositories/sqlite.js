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
    createdAt: row.created_at,
    cancelReason: row.cancel_reason ?? null,
    checkedInAt: row.checked_in_at ?? null,
  };
}

function waitlistEntryFromRow(row) {
  return {
    id: row.id,
    attendeeId: row.attendee_id,
    eventId: row.event_id,
    tierId: row.tier_id,
    quantity: row.quantity,
    status: row.status,
    createdAt: row.created_at,
    offerExpiresAt: row.offer_expires_at,
    bookingReference: row.booking_reference,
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
     (id, reference, attendee_id, event_id, tier_id, quantity, amount_cents, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const getUserByIdStatement = database.prepare('SELECT * FROM users WHERE id = ?');
  const getUserByEmailStatement = database.prepare('SELECT * FROM users WHERE email = ?');
  const getWaitlistEntryStatement = database.prepare(
    'SELECT * FROM waitlist_entries WHERE id = ?',
  );

  function transaction(operation) {
    database.exec('BEGIN IMMEDIATE');
    try {
      const result = operation();
      database.exec('COMMIT');
      return result;
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  }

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
          booking.createdAt ?? new Date().toISOString(),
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

    async compareAndSetBookingStatus(reference, expectedStatus, nextStatus) {
      const result = database.prepare(
        'UPDATE bookings SET status = ? WHERE reference = ? AND status = ?',
      ).run(nextStatus, reference, expectedStatus);
      return Number(result.changes) === 0
        ? null
        : bookingFromRow(getBookingStatement.get(reference));
    },

    async checkInBooking(reference, eventId, checkedInAt) {
      const result = database.prepare(
        `UPDATE bookings
         SET status = 'checked_in', checked_in_at = ?
         WHERE reference = ? AND event_id = ? AND status = 'paid'`,
      ).run(checkedInAt, reference, eventId);
      return Number(result.changes) === 0
        ? null
        : bookingFromRow(getBookingStatement.get(reference));
    },

    async transitionBookingAndRelease(reference, expectedStatus, nextStatus, cancelReason = null) {
      return transaction(() => {
        const row = getBookingStatement.get(reference);
        if (!row || row.status !== expectedStatus) {
          return null;
        }
        const booking = bookingFromRow(row);
        const statusUpdate = database.prepare(
          'UPDATE bookings SET status = ?, cancel_reason = ? WHERE reference = ? AND status = ?',
        ).run(nextStatus, cancelReason, reference, expectedStatus);
        if (Number(statusUpdate.changes) !== 1) {
          return null;
        }
        const release = database.prepare(
          `UPDATE ticket_tiers
           SET available = available + ?, sold = sold - ?
           WHERE id = ? AND event_id = ? AND available + ? <= capacity AND sold >= ?`,
        ).run(
          booking.quantity,
          booking.quantity,
          booking.tierId,
          booking.eventId,
          booking.quantity,
          booking.quantity,
        );
        if (Number(release.changes) !== 1) {
          throw new DomainError('Booking seats cannot be released safely.', 'CONFLICT');
        }
        booking.status = nextStatus;
        return booking;
      });
    },

    async listExpiredPendingBookings(cutoff) {
      return database.prepare(
        `SELECT * FROM bookings
         WHERE status = 'pending' AND created_at <= ?
         ORDER BY created_at, rowid`,
      ).all(cutoff).map(bookingFromRow);
    },

    async createWaitlistEntry(entry) {
      return transaction(() => {
        const tier = getTier(entry.eventId, entry.tierId);
        if (!tier) {
          throw new DomainError(`Tier "${entry.tierId}" was not found.`, 'NOT_FOUND');
        }
        if (tier.available > 0) {
          throw new DomainError(
            'Waitlists are only available for sold-out ticket tiers.',
            'NOT_SOLD_OUT',
          );
        }
        if (entry.quantity > tier.capacity) {
          throw new DomainError('Waitlist quantity cannot exceed the tier capacity.', 'VALIDATION');
        }
        const duplicate = database.prepare(
          `SELECT id FROM waitlist_entries
           WHERE tier_id = ? AND attendee_id = ? AND status IN ('waiting', 'offered')`,
        ).get(entry.tierId, entry.attendeeId);
        if (duplicate) {
          throw new DomainError('You are already on this waitlist.', 'ALREADY_ON_WAITLIST');
        }
        database.prepare(
          `INSERT INTO waitlist_entries
           (id, attendee_id, event_id, tier_id, quantity, status, created_at)
           VALUES (?, ?, ?, ?, ?, 'waiting', ?)`,
        ).run(
          entry.id,
          entry.attendeeId,
          entry.eventId,
          entry.tierId,
          entry.quantity,
          entry.createdAt,
        );
        return { ...entry, status: 'waiting' };
      });
    },

    async listWaitlistOffers(attendeeId) {
      return database.prepare(
        `SELECT * FROM waitlist_entries
         WHERE attendee_id = ? AND status = 'offered'
         ORDER BY offer_expires_at, rowid`,
      ).all(attendeeId).map(waitlistEntryFromRow);
    },

    async getWaitlistEntry(entryId) {
      const row = getWaitlistEntryStatement.get(entryId);
      return row ? waitlistEntryFromRow(row) : null;
    },

    async listExpiredWaitlistOffers(now) {
      return database.prepare(
        `SELECT * FROM waitlist_entries
         WHERE status = 'offered' AND offer_expires_at <= ?
         ORDER BY offer_expires_at, rowid`,
      ).all(now).map(waitlistEntryFromRow);
    },

    async offerNextWaitlistEntry(eventId, tierId, now, offerExpiresAt) {
      return transaction(() => {
        const activeOffer = database.prepare(
          `SELECT id FROM waitlist_entries
           WHERE tier_id = ? AND status = 'offered'`,
        ).get(tierId);
        if (activeOffer) {
          return null;
        }
        const entryRow = database.prepare(
          `SELECT * FROM waitlist_entries
           WHERE event_id = ? AND tier_id = ? AND status = 'waiting'
           ORDER BY created_at, rowid LIMIT 1`,
        ).get(eventId, tierId);
        if (!entryRow) {
          return null;
        }
        const tier = getTier(eventId, tierId);
        if (!tier) {
          throw new DomainError(`Tier "${tierId}" was not found.`, 'NOT_FOUND');
        }
        if (tier.available < entryRow.quantity) {
          return null;
        }
        const reserve = database.prepare(
          `UPDATE ticket_tiers
           SET available = available - ?, sold = sold + ?
           WHERE id = ? AND event_id = ? AND available >= ?`,
        ).run(entryRow.quantity, entryRow.quantity, tierId, eventId, entryRow.quantity);
        if (Number(reserve.changes) !== 1) {
          return null;
        }
        const offer = database.prepare(
          `UPDATE waitlist_entries
           SET status = 'offered', offer_expires_at = ?
           WHERE id = ? AND status = 'waiting'`,
        ).run(offerExpiresAt, entryRow.id);
        if (Number(offer.changes) !== 1) {
          throw new DomainError('Waitlist entry changed while making an offer.', 'CONFLICT');
        }
        return waitlistEntryFromRow(getWaitlistEntryStatement.get(entryRow.id));
      });
    },

    async expireWaitlistOffer(entryId, now) {
      return transaction(() => {
        const row = getWaitlistEntryStatement.get(entryId);
        if (
          !row ||
          row.status !== 'offered' ||
          row.offer_expires_at > now
        ) {
          return null;
        }
        const entry = waitlistEntryFromRow(row);
        const expired = database.prepare(
          `UPDATE waitlist_entries
           SET status = 'expired'
           WHERE id = ? AND status = 'offered' AND offer_expires_at <= ?`,
        ).run(entryId, now);
        if (Number(expired.changes) !== 1) {
          return null;
        }
        const release = database.prepare(
          `UPDATE ticket_tiers
           SET available = available + ?, sold = sold - ?
           WHERE id = ? AND event_id = ? AND available + ? <= capacity AND sold >= ?`,
        ).run(
          entry.quantity,
          entry.quantity,
          entry.tierId,
          entry.eventId,
          entry.quantity,
          entry.quantity,
        );
        if (Number(release.changes) !== 1) {
          throw new DomainError('Expired offer seats cannot be released safely.', 'CONFLICT');
        }
        entry.status = 'expired';
        return entry;
      });
    },

    async acceptWaitlistOffer(entryId, now, booking) {
      return transaction(() => {
        const row = getWaitlistEntryStatement.get(entryId);
        if (
          !row ||
          row.status !== 'offered' ||
          row.offer_expires_at <= now
        ) {
          return null;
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
          booking.createdAt,
        );
        const accepted = database.prepare(
          `UPDATE waitlist_entries
           SET status = 'accepted', booking_reference = ?
           WHERE id = ? AND status = 'offered' AND offer_expires_at > ?`,
        ).run(booking.reference, entryId, now);
        if (Number(accepted.changes) !== 1) {
          throw new DomainError('Waitlist offer changed before acceptance.', 'OFFER_EXPIRED');
        }
        return {
          entry: waitlistEntryFromRow(getWaitlistEntryStatement.get(entryId)),
          booking,
        };
      });
    },

    close() {
      database.close();
    },
  };
}
