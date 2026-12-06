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
  return database;
}
