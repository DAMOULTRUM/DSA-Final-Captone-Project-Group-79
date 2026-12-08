import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const DEFAULT_DATABASE_PATH = fileURLToPath(
  new URL('../../data/ticketing.sqlite', import.meta.url),
);
const SCHEMA = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');

export function openDatabase(databasePath = DEFAULT_DATABASE_PATH) {
  if (typeof databasePath !== 'string' || databasePath.length === 0) {
    throw new TypeError('Database path must be a non-empty string.');
  }
  if (databasePath !== ':memory:') {
    mkdirSync(path.dirname(path.resolve(databasePath)), { recursive: true });
  }

  const database = new DatabaseSync(databasePath);
  database.exec('PRAGMA foreign_keys = ON');
  database.exec(SCHEMA);
  const userColumns = new Set(
    database.prepare('PRAGMA table_info(users)').all().map((column) => column.name),
  );
  if (!userColumns.has('email')) {
    database.exec('ALTER TABLE users ADD COLUMN email TEXT');
    database.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users(email)');
  }
  if (!userColumns.has('password_hash')) {
    database.exec('ALTER TABLE users ADD COLUMN password_hash TEXT');
  }
  if (!userColumns.has('role')) {
    database.exec("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'attendee'");
  }

  const bookingColumns = new Set(
    database.prepare('PRAGMA table_info(bookings)').all().map((column) => column.name),
  );
  const bookingDefinition = database.prepare(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'bookings'",
  ).get().sql;

  if (!bookingDefinition.includes("'refunding'")) {
    const createdAt = bookingColumns.has('created_at')
      ? "COALESCE(created_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))"
      : "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
    database.exec('PRAGMA foreign_keys = OFF');
    try {
      database.exec('BEGIN IMMEDIATE');
      try {
        database.exec(`
          CREATE TABLE bookings_build8 (
            id TEXT PRIMARY KEY,
            reference TEXT NOT NULL UNIQUE,
            attendee_id TEXT NOT NULL,
            event_id TEXT NOT NULL,
            tier_id TEXT NOT NULL,
            quantity INTEGER NOT NULL CHECK (quantity > 0),
            amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
            status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'refunding', 'cancelled', 'refunded', 'checked_in')),
            created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
            cancel_reason TEXT CHECK (cancel_reason IS NULL OR cancel_reason IN ('user', 'expired')),
            checked_in_at TEXT,
            FOREIGN KEY (attendee_id) REFERENCES users(id),
            FOREIGN KEY (event_id) REFERENCES events(id),
            FOREIGN KEY (tier_id) REFERENCES ticket_tiers(id)
          );
          INSERT INTO bookings_build8
            (id, reference, attendee_id, event_id, tier_id, quantity, amount_cents, status, created_at, cancel_reason, checked_in_at)
          SELECT id, reference, attendee_id, event_id, tier_id, quantity, amount_cents, status, ${createdAt}, NULL, NULL
          FROM bookings;
          DROP TABLE bookings;
          ALTER TABLE bookings_build8 RENAME TO bookings;
        `);
        database.exec('COMMIT');
      } catch (error) {
        database.exec('ROLLBACK');
        throw error;
      }
    } finally {
      database.exec('PRAGMA foreign_keys = ON');
    }
  } else if (!bookingColumns.has('created_at')) {
    database.exec("ALTER TABLE bookings ADD COLUMN created_at TEXT NOT NULL DEFAULT ''");
    database.exec(
      "UPDATE bookings SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE created_at = ''",
    );
  }
  const refreshedBookingColumns = new Set(
    database.prepare('PRAGMA table_info(bookings)').all().map((column) => column.name),
  );
  if (!refreshedBookingColumns.has('cancel_reason')) {
    database.exec('ALTER TABLE bookings ADD COLUMN cancel_reason TEXT');
  }
  if (!refreshedBookingColumns.has('checked_in_at')) {
    database.exec('ALTER TABLE bookings ADD COLUMN checked_in_at TEXT');
  }

  return database;
}
