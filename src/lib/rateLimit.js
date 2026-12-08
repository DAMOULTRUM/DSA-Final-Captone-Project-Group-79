const DEFAULT_LIMIT = 10;
const DEFAULT_WINDOW_MS = 60_000;

export function createRateLimiter({
  limit = DEFAULT_LIMIT,
  windowMs = DEFAULT_WINDOW_MS,
  now = Date.now,
} = {}) {
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new TypeError('Rate limit must be a positive integer.');
  }
  if (!Number.isSafeInteger(windowMs) || windowMs < 1) {
    throw new TypeError('Rate limit window must be a positive integer.');
  }
  if (typeof now !== 'function') {
    throw new TypeError('Rate limit clock must be a function.');
  }

  const buckets = new Map();

  return {
    consume(key) {
      if (typeof key !== 'string' || key.length === 0) {
        throw new TypeError('Rate limit key must be a non-empty string.');
      }

      const currentTime = now();
      if (!Number.isSafeInteger(currentTime) || currentTime < 0) {
        throw new TypeError('Rate limit clock must return a non-negative integer timestamp.');
      }

      let bucket = buckets.get(key);
      if (!bucket || currentTime >= bucket.resetAt) {
        bucket = { count: 0, resetAt: currentTime + windowMs };
        buckets.set(key, bucket);
      }

      if (bucket.count >= limit) {
        return {
          allowed: false,
          remaining: 0,
          retryAfterMs: Math.max(0, bucket.resetAt - currentTime),
        };
      }

      bucket.count += 1;
      if (buckets.size > 1000) {
        for (const [bucketKey, stored] of buckets) {
          if (currentTime >= stored.resetAt) {
            buckets.delete(bucketKey);
          }
        }
      }
      return { allowed: true, remaining: limit - bucket.count, retryAfterMs: 0 };
    },
  };
}
