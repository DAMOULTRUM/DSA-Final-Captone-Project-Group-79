import { createHmac, timingSafeEqual } from 'node:crypto';

function resolveSecret(secret) {
  const value = secret ?? process.env.AUTH_TOKEN_SECRET;
  if (typeof value !== 'string' || value.length < 1) {
    throw new Error('AUTH_TOKEN_SECRET must be set to sign or verify tokens.');
  }
  return value;
}

function encodeJson(value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function signature(input, secret) {
  return createHmac('sha256', resolveSecret(secret)).update(input).digest();
}

export function signToken(payload, { secret, expiresInSeconds = 3600, now = Date.now() } = {}) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new TypeError('Token payload must be an object.');
  }
  if (!Number.isSafeInteger(expiresInSeconds) || expiresInSeconds <= 0) {
    throw new TypeError('Token expiry must be a positive number of seconds.');
  }

  const issuedAt = Math.floor(now / 1000);
  const header = encodeJson({ alg: 'HS256', typ: 'JWT' });
  const body = encodeJson({ ...payload, iat: issuedAt, exp: issuedAt + expiresInSeconds });
  const unsigned = `${header}.${body}`;
  return `${unsigned}.${signature(unsigned, secret).toString('base64url')}`;
}

export function verifyToken(token, { secret, now = Date.now() } = {}) {
  try {
    if (typeof token !== 'string') {
      return null;
    }

    const parts = token.split('.');
    if (parts.length !== 3 || parts.some((part) => part.length === 0)) {
      return null;
    }

    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    if (!header || header.alg !== 'HS256') {
      return null;
    }

    const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    const actual = Buffer.from(parts[2], 'base64url');
    const expected = signature(`${parts[0]}.${parts[1]}`, secret);
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      return null;
    }

    const nowSeconds = Math.floor(now / 1000);
    if (
      !claims ||
      typeof claims.sub !== 'string' ||
      !Number.isSafeInteger(claims.exp) ||
      claims.exp <= nowSeconds ||
      (claims.nbf !== undefined && (!Number.isSafeInteger(claims.nbf) || claims.nbf > nowSeconds))
    ) {
      return null;
    }

    return claims;
  } catch {
    return null;
  }
}
