import { DomainError } from '../domain/errors.js';
import { verifyToken } from '../lib/token.js';

export async function requireUser(request, { getUserById, secret } = {}) {
  const authorization = request.headers.authorization;
  const match = typeof authorization === 'string'
    ? /^Bearer\s+(\S+)$/i.exec(authorization)
    : null;
  const claims = match ? verifyToken(match[1], { secret }) : null;
  if (!claims) {
    throw new DomainError('A valid bearer token is required.', 'UNAUTHENTICATED');
  }

  const user = await getUserById(claims.sub);
  if (!user || user.role !== claims.role) {
    throw new DomainError('A valid bearer token is required.', 'UNAUTHENTICATED');
  }
  request.user = user;
  return user;
}

export function requireRole(role, options) {
  return async (request) => {
    const user = await requireUser(request, options);
    if (user.role !== role) {
      throw new DomainError('Your account does not have permission to do this.', 'FORBIDDEN');
    }
    return user;
  };
}
