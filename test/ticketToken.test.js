import assert from 'node:assert/strict';
import test from 'node:test';
import { signTicketToken, verifyTicketToken } from '../src/lib/ticketToken.js';

const SECRET = 'build-9-ticket-token-test-secret';
const NOW = Date.parse('2027-01-01T00:00:00.000Z');

test('ticket token signs only a booking reference and issued-at time', () => {
  const token = signTicketToken('ABCD-2345', { secret: SECRET, now: NOW });
  const [encodedPayload] = token.split('.');
  assert.deepEqual(JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')), {
    reference: 'ABCD-2345',
    iat: Math.floor(NOW / 1000),
  });
  assert.deepEqual(verifyTicketToken(token, { secret: SECRET, now: NOW }), {
    reference: 'ABCD-2345',
    iat: Math.floor(NOW / 1000),
  });
});

test('ticket token verification rejects edited, expired-time, and non-canonical tokens', () => {
  const token = signTicketToken('ABCD-2345', { secret: SECRET, now: NOW });
  const [payload, signature] = token.split('.');
  const edited = `${payload}.${signature[0] === 'A' ? 'B' : 'A'}${signature.slice(1)}`;

  assert.equal(verifyTicketToken(edited, { secret: SECRET, now: NOW }), null);
  assert.equal(verifyTicketToken(token, { secret: 'different-ticket-secret', now: NOW }), null);
  assert.equal(
    verifyTicketToken(token, { secret: SECRET, now: NOW - 1000 }),
    null,
  );
  assert.throws(
    () => signTicketToken('ABCD-2345', { secret: '', now: NOW }),
    /TICKET_TOKEN_SECRET/,
  );
});
