import assert from 'node:assert/strict';
import test from 'node:test';
import { createRateLimiter } from '../src/lib/rateLimit.js';

test('rate limiter rejects attempts after the limit and resets at the window boundary', () => {
  let time = 100;
  const limiter = createRateLimiter({
    limit: 2,
    windowMs: 1000,
    now: () => time,
  });

  assert.equal(limiter.consume('127.0.0.1').allowed, true);
  assert.equal(limiter.consume('127.0.0.1').remaining, 0);
  assert.deepEqual(limiter.consume('127.0.0.1'), {
    allowed: false,
    remaining: 0,
    retryAfterMs: 1000,
  });

  time = 1100;
  assert.equal(limiter.consume('127.0.0.1').allowed, true);
});
