import { getToken, clearSession } from './session.js';

async function request(path, { method = 'GET', body } = {}) {
  const headers = { accept: 'application/json' };
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
  }
  const token = getToken();
  if (token) {
    headers.authorization = `Bearer ${token}`;
  }

  const response = await fetch(`/api${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error('The server returned an invalid response.');
  }

  if (!response.ok) {
    const details = data?.error;
    if (details?.code === 'UNAUTHENTICATED') {
      clearSession();
    }
    const error = new Error(details?.message || `Request failed with status ${response.status}.`);
    error.code = details?.code;
    error.response = data;
    throw error;
  }
  return data;
}

export async function listEvents(criteria = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(criteria)) {
    if (value !== undefined && value !== null && value !== '') {
      query.set(key === 'sortBy' ? 'sort' : key, String(value));
    }
  }
  const suffix = query.size > 0 ? `?${query}` : '';
  return request(`/events${suffix}`);
}

export async function getEvent(eventId) {
  const { event } = await request(`/events/${encodeURIComponent(eventId)}`);
  return event;
}

export function createBooking(input) {
  return request('/bookings', { method: 'POST', body: input });
}

export function pay(reference, input = {}) {
  return request(`/bookings/${encodeURIComponent(reference)}/pay`, {
    method: 'POST',
    body: input,
  });
}

export function cancelBooking(reference) {
  return request(`/bookings/${encodeURIComponent(reference)}/cancel`, { method: 'POST' });
}

export function getRefundPreview(reference) {
  return request(`/bookings/${encodeURIComponent(reference)}/refund-preview`);
}

export function listMyBookings() {
  return request('/bookings');
}

export function joinWaitlist(input) {
  return request('/waitlist', { method: 'POST', body: input });
}

export function listWaitlistOffers() {
  return request('/waitlist/offers');
}

export function acceptWaitlistOffer(id) {
  return request(`/waitlist/${encodeURIComponent(id)}/accept`, { method: 'POST' });
}

export function signup(input) {
  return request('/auth/signup', { method: 'POST', body: input });
}

export function login(input) {
  return request('/auth/login', { method: 'POST', body: input });
}

export function getCurrentUser() {
  return request('/auth/me');
}

export function createEvent(input) {
  return request('/events', { method: 'POST', body: input });
}

export function addTicketTier(eventId, input) {
  return request(`/events/${encodeURIComponent(eventId)}/tiers`, {
    method: 'POST',
    body: input,
  });
}

export function updateEvent(eventId, input) {
  return request(`/events/${encodeURIComponent(eventId)}`, {
    method: 'PATCH',
    body: input,
  });
}

export function publishEvent(eventId) {
  return request(`/events/${encodeURIComponent(eventId)}/publish`, { method: 'POST' });
}

export function unpublishEvent(eventId) {
  return request(`/events/${encodeURIComponent(eventId)}/unpublish`, { method: 'POST' });
}

export function checkIn(input) {
  return request('/checkin', { method: 'POST', body: input });
}
