import { DomainError } from '../domain/errors.js';

function normalizePath(path) {
  if (typeof path !== 'string' || !path.startsWith('/')) {
    throw new DomainError('Route path must start with "/".', 'VALIDATION');
  }

  const normalized = path.length > 1 ? path.replace(/\/+$/, '') : path;
  return normalized.split('/').map((part, index) => {
    if (index === 0) {
      return part;
    }

    if (part.startsWith(':')) {
      if (!/^:[A-Za-z][A-Za-z0-9_]*$/.test(part)) {
        throw new DomainError(`Invalid route parameter "${part}".`, 'VALIDATION');
      }
      return part;
    }

    try {
      return decodeURIComponent(part);
    } catch {
      throw new DomainError('Request path contains invalid encoding.', 'VALIDATION');
    }
  });
}

function normalizeRequestPath(path) {
  if (typeof path !== 'string' || !path.startsWith('/')) {
    throw new DomainError('Request path must start with "/".', 'VALIDATION');
  }

  const normalized = path.length > 1 ? path.replace(/\/+$/, '') : path;
  try {
    return normalized.split('/').map((part) => decodeURIComponent(part));
  } catch {
    throw new DomainError('Request path contains invalid encoding.', 'VALIDATION');
  }
}

export function createRouter() {
  const routes = [];

  function add(method, path, handler) {
    if (typeof method !== 'string' || method.trim().length === 0) {
      throw new DomainError('HTTP method is required.', 'VALIDATION');
    }
    if (typeof handler !== 'function') {
      throw new DomainError('Route handler must be a function.', 'VALIDATION');
    }

    const normalizedMethod = method.toUpperCase();
    const parts = normalizePath(path);
    routes.push({ method: normalizedMethod, parts, handler });
    return router;
  }

  const router = {
    add,
    get(path, handler) {
      return add('GET', path, handler);
    },
    post(path, handler) {
      return add('POST', path, handler);
    },
    put(path, handler) {
      return add('PUT', path, handler);
    },
    patch(path, handler) {
      return add('PATCH', path, handler);
    },
    delete(path, handler) {
      return add('DELETE', path, handler);
    },
    match(method, path) {
      if (typeof method !== 'string' || typeof path !== 'string') {
        return null;
      }

      const requestParts = normalizeRequestPath(path);
      const normalizedMethod = method.toUpperCase();

      for (const route of routes) {
        if (route.method !== normalizedMethod || route.parts.length !== requestParts.length) {
          continue;
        }

        const params = {};
        let matches = true;
        for (let index = 0; index < route.parts.length; index += 1) {
          const routePart = route.parts[index];
          const requestPart = requestParts[index];
          if (routePart.startsWith(':')) {
            const name = routePart.slice(1);
            params[name] = requestPart;
          } else if (routePart !== requestPart) {
            matches = false;
            break;
          }
        }

        if (matches) {
          return { handler: route.handler, params };
        }
      }

      return null;
    },
  };

  return router;
}
