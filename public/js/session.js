const TOKEN_KEY = 'openstage-token';
const USER_KEY = 'openstage-user';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function getSessionUser() {
  const stored = localStorage.getItem(USER_KEY);
  if (!stored) {
    return null;
  }
  try {
    return JSON.parse(stored);
  } catch {
    clearSession();
    return null;
  }
}

export function saveSession({ token, user }) {
  if (typeof token !== 'string' || !user || typeof user !== 'object') {
    throw new TypeError('A valid token and user are required.');
  }
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}
