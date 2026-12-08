import { createHmac, timingSafeEqual } from 'node:crypto';

function resolveSecret(secret) {
  const value = secret ?? process.env.TICKET_TOKEN_SECRET;
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error('TICKET_TOKEN_SECRET must be set to sign or verify ticket tokens.');
  }
  return value;
}

function signature(payload, secret) {
  return createHmac('sha256', resolveSecret(secret)).update(payload).digest();
}

export function signTicketToken(reference, { secret, now = Date.now() } = {}) {
  if (typeof reference !== 'string' || reference.trim().length === 0) {
    throw new TypeError('A booking reference is required to sign a ticket token.');
  }
  if (!Number.isSafeInteger(now) || now < 0) {
    throw new TypeError('Ticket token time must be a non-negative integer timestamp.');
  }

  const payload = Buffer.from(JSON.stringify({
    reference,
    iat: Math.floor(now / 1000),
  })).toString('base64url');
  return `${payload}.${signature(payload, secret).toString('base64url')}`;
}

export function verifyTicketToken(token, { secret, now = Date.now() } = {}) {
  if (typeof token !== 'string' || !Number.isSafeInteger(now) || now < 0) {
    return null;
  }
  const resolvedSecret = resolveSecret(secret);

  try {
    const parts = token.split('.');
    if (
      parts.length !== 2 ||
      parts.some((part) => part.length === 0) ||
      !parts.every((part) => /^[A-Za-z0-9_-]+$/.test(part))
    ) {
      return null;
    }

    const [encodedPayload, encodedSignature] = parts;
    const actual = Buffer.from(encodedSignature, 'base64url');
    const expected = signature(encodedPayload, resolvedSecret);
    if (
      actual.toString('base64url') !== encodedSignature ||
      actual.length !== expected.length ||
      !timingSafeEqual(actual, expected)
    ) {
      return null;
    }

    const payloadBytes = Buffer.from(encodedPayload, 'base64url');
    if (payloadBytes.toString('base64url') !== encodedPayload) {
      return null;
    }
    const claims = JSON.parse(payloadBytes.toString('utf8'));
    const keys = claims && typeof claims === 'object' && !Array.isArray(claims)
      ? Object.keys(claims).sort()
      : [];
    if (
      keys.length !== 2 ||
      keys[0] !== 'iat' ||
      keys[1] !== 'reference' ||
      typeof claims.reference !== 'string' ||
      claims.reference.trim().length === 0 ||
      !Number.isSafeInteger(claims.iat) ||
      claims.iat < 0 ||
      claims.iat > Math.floor(now / 1000)
    ) {
      return null;
    }

    return { reference: claims.reference, iat: claims.iat };
  } catch {
    return null;
  }
}
