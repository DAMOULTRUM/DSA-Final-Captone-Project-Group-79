import { DomainError } from '../domain/errors.js';
import { newId } from '../domain/ids.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { signToken } from '../lib/token.js';

const ROLES = new Set(['attendee', 'organizer', 'staff']);
const INVALID_CREDENTIALS = 'Email or password is incorrect.';

function invalid(message) {
  throw new DomainError(message, 'VALIDATION');
}

function normalizeEmail(value) {
  if (typeof value !== 'string') {
    invalid('Email must be a valid email address.');
  }
  const email = value.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    invalid('Email must be a valid email address.');
  }
  return email;
}

function publicUser(user) {
  return { id: user.id, email: user.email, role: user.role };
}

export function createAuthService(repository, { secret, expiresInSeconds } = {}) {
  function issueToken(user) {
    const token = signToken({ sub: user.id, role: user.role }, { secret, expiresInSeconds });
    return { user: publicUser(user), token };
  }

  return {
    async signup(input) {
      if (!input || typeof input !== 'object' || Array.isArray(input)) {
        invalid('Signup details must be an object.');
      }

      const email = normalizeEmail(input.email);
      if (typeof input.password !== 'string' || input.password.length < 8) {
        invalid('Password must be at least 8 characters long.');
      }
      const role = input.role === undefined ? 'attendee' : input.role;
      if (!ROLES.has(role)) {
        invalid('Role must be attendee, organizer, or staff.');
      }
      if (await repository.getUserByEmail(email)) {
        throw new DomainError('An account with this email already exists.', 'EMAIL_TAKEN');
      }

      const user = {
        id: newId(),
        email,
        passwordHash: await hashPassword(input.password),
        role,
      };
      try {
        return issueToken(await repository.createUser(user));
      } catch (error) {
        if (error.code === 'ERR_SQLITE_CONSTRAINT_UNIQUE') {
          throw new DomainError('An account with this email already exists.', 'EMAIL_TAKEN');
        }
        throw error;
      }
    },

    async login(input) {
      if (!input || typeof input !== 'object' || Array.isArray(input)) {
        throw new DomainError(INVALID_CREDENTIALS, 'INVALID_CREDENTIALS');
      }

      let email;
      try {
        email = normalizeEmail(input.email);
      } catch {
        throw new DomainError(INVALID_CREDENTIALS, 'INVALID_CREDENTIALS');
      }
      const user = await repository.getUserByEmail(email);
      if (!user || !(await verifyPassword(input.password, user.passwordHash))) {
        throw new DomainError(INVALID_CREDENTIALS, 'INVALID_CREDENTIALS');
      }
      return issueToken(user);
    },

    async getCurrentUser(userId) {
      const user = await repository.getUserById(userId);
      if (!user) {
        throw new DomainError('The authenticated account no longer exists.', 'UNAUTHENTICATED');
      }
      return publicUser(user);
    },
  };
}
