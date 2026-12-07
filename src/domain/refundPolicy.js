import { DomainError } from './errors.js';

const DAY_MS = 24 * 60 * 60 * 1000;

function timestamp(value, label) {
  const result = value instanceof Date
    ? value.getTime()
    : typeof value === 'number'
      ? value
      : typeof value === 'string'
        ? Date.parse(value)
        : Number.NaN;
  if (!Number.isFinite(result)) {
    throw new DomainError(`${label} must be a valid date.`, 'VALIDATION');
  }
  return result;
}

export function calculateRefund(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new DomainError('Refund details must be an object.', 'VALIDATION');
  }
  const { amountCents, startsAt, now } = input;
  if (!Number.isSafeInteger(amountCents) || amountCents < 0) {
    throw new DomainError('Refund amount must be non-negative whole cents.', 'VALIDATION');
  }

  const startsAtMs = timestamp(startsAt, 'Event start');
  const nowMs = timestamp(now, 'Current time');
  const timeUntilStart = startsAtMs - nowMs;

  if (timeUntilStart <= 0) {
    throw new DomainError('An event that has started cannot be cancelled.', 'EVENT_STARTED');
  }
  if (timeUntilStart >= 7 * DAY_MS) {
    return amountCents;
  }
  if (timeUntilStart >= 2 * DAY_MS) {
    return Math.floor(amountCents / 2);
  }
  return 0;
}
