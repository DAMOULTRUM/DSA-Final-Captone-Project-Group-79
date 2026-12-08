import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DomainError } from '../domain/errors.js';
import { createSqliteRepository } from '../repositories/sqlite.js';
import { createEventService } from '../services/eventService.js';
import { createBookingService } from '../services/bookingService.js';
import { createSeatService } from '../services/seatService.js';
import { createWaitlistService } from '../services/waitlistService.js';
import { createMockPaymentGateway } from '../lib/mockPaymentGateway.js';
import { systemClock } from '../lib/clock.js';
import { createMaintenanceJob, DEFAULT_BOOKING_HOLD_MS, scheduleMaintenance } from '../jobs/maintenance.js';
import { createAuthService } from '../services/authService.js';
import { createCheckinService } from '../services/checkinService.js';
import { requireRole, requireUser } from './guards.js';
import { registerAuthRoutes } from '../routes/auth.js';
import { createRouter } from './router.js';
import { applySecurityHeaders } from './securityHeaders.js';
import { createRateLimiter } from '../lib/rateLimit.js';
import { signTicketToken } from '../lib/ticketToken.js';

const DEFAULT_PUBLIC_DIR = fileURLToPath(new URL('../../public/', import.meta.url));

const CONTENT_TYPES = new Map([
  ['.css', 'text/css; charset=utf-8'],
  ['.html', 'text/html; charset=utf-8'],
  ['.ico', 'image/x-icon'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.png', 'image/png'],
  ['.svg', 'image/svg+xml'],
  ['.txt', 'text/plain; charset=utf-8'],
]);

const ERROR_STATUSES = new Map([
  ['VALIDATION', 400],
  ['INVALID_JSON', 400],
  ['PAYLOAD_TOO_LARGE', 413],
  ['UNAUTHENTICATED', 401],
  ['INVALID_CREDENTIALS', 401],
  ['EMAIL_TAKEN', 409],
  ['NOT_FOUND', 404],
  ['FORBIDDEN', 403],
  ['INVALID_STATE', 409],
  ['INVALID_TRANSITION', 409],
  ['CONFLICT', 409],
  ['SOLD_OUT', 409],
  ['PAYMENT_DECLINED', 402],
  ['REFUND_FAILED', 502],
  ['EVENT_STARTED', 409],
  ['NOT_SOLD_OUT', 409],
  ['ALREADY_ON_WAITLIST', 409],
  ['OFFER_EXPIRED', 409],
  ['BOOKING_EXPIRED', 409],
  ['INVALID', 400],
  ['DUPLICATE_SCAN', 409],
  ['RATE_LIMITED', 429],
]);

function sendJson(response, statusCode, value) {
  response.writeHead(statusCode, { 'content-type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(value));
}

function sendError(response, error) {
  const isDomainError = error instanceof DomainError;
  const code = isDomainError ? error.code : 'INTERNAL_ERROR';
  const message = isDomainError ? error.message : 'An unexpected error occurred.';
  sendJson(response, ERROR_STATUSES.get(code) ?? (isDomainError ? 400 : 500), {
    error: {
      code,
      message,
      ...(isDomainError && error.details && typeof error.details === 'object'
        ? error.details
        : {}),
    },
  });
}

async function readJsonBody(request) {
  if (!String(request.headers['content-type'] || '').toLowerCase().includes('application/json')) {
    return undefined;
  }

  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > 1024 * 1024) {
      throw new DomainError('JSON request body exceeds 1 MiB.', 'PAYLOAD_TOO_LARGE');
    }
    chunks.push(chunk);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new DomainError('Request body must contain valid JSON.', 'INVALID_JSON');
  }
}

function isWithinDirectory(root, target) {
  const relative = path.relative(root, target);
  return (
    relative === '' ||
    (relative !== '..' &&
      !relative.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(relative))
  );
}

async function serveStatic(request, response, publicDir, pathname) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    throw new DomainError('Resource was not found.', 'NOT_FOUND');
  }

  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    throw new DomainError('Request path contains invalid encoding.', 'VALIDATION');
  }
  if (decodedPath.includes('\0')) {
    throw new DomainError('Request path is invalid.', 'VALIDATION');
  }

  const root = await realpath(publicDir);
  const relativePath = decodedPath.replace(/[\\/]+/g, path.sep).replace(/^[/\\]+/, '');
  const resolvedPath = path.resolve(root, relativePath || 'index.html');
  if (!isWithinDirectory(root, resolvedPath)) {
    throw new DomainError('Resource was not found.', 'NOT_FOUND');
  }

  let filePath = resolvedPath;
  let details;
  try {
    details = await stat(filePath);
    if (details.isDirectory()) {
      filePath = path.join(filePath, 'index.html');
      details = await stat(filePath);
    }

    const realFilePath = await realpath(filePath);
    if (!isWithinDirectory(root, realFilePath)) {
      throw new DomainError('Resource was not found.', 'NOT_FOUND');
    }
    filePath = realFilePath;
    details = await stat(filePath);
  } catch (error) {
    if (error instanceof DomainError) {
      throw error;
    }
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
      throw new DomainError('Resource was not found.', 'NOT_FOUND');
    }
    throw error;
  }

  response.writeHead(200, {
    'content-length': details.size,
    'content-type': CONTENT_TYPES.get(path.extname(filePath).toLowerCase()) ?? 'application/octet-stream',
    'x-content-type-options': 'nosniff',
  });
  if (request.method === 'HEAD') {
    response.end();
    return;
  }

  await new Promise((resolve, reject) => {
    const stream = createReadStream(filePath);
    stream.on('error', reject);
    response.on('close', resolve);
    response.on('finish', resolve);
    stream.pipe(response);
  });
}

function sendResult(response, statusCode, value) {
  sendJson(response, statusCode, value);
}

export function createApp({
  router = createRouter(),
  publicDir = DEFAULT_PUBLIC_DIR,
  repository,
  paymentGateway = createMockPaymentGateway(),
  tokenSecret = process.env.AUTH_TOKEN_SECRET,
  ticketTokenSecret = process.env.TICKET_TOKEN_SECRET,
  tokenExpiresInSeconds,
  clock = systemClock,
  bookingHoldMs = DEFAULT_BOOKING_HOLD_MS,
  offerDurationMs,
  maintenanceIntervalMs,
} = {}) {
  if (typeof tokenSecret !== 'string' || tokenSecret.length === 0) {
    throw new Error('AUTH_TOKEN_SECRET must be set before creating the application.');
  }
  if (typeof ticketTokenSecret !== 'string' || ticketTokenSecret.length === 0) {
    throw new Error('TICKET_TOKEN_SECRET must be set before creating the application.');
  }
  if (ticketTokenSecret === tokenSecret) {
    throw new Error('TICKET_TOKEN_SECRET must be different from AUTH_TOKEN_SECRET.');
  }
  const ownsRepository = repository === undefined;
  const activeRepository = repository ?? createSqliteRepository();
  const eventService = createEventService(activeRepository);
  let waitlistService;
  const seatService = createSeatService(activeRepository, {
    onSeatsReleased: async (eventId, tierId) => waitlistService.offerNext(eventId, tierId),
  });
  waitlistService = createWaitlistService(activeRepository, {
    clock,
    seatService,
    offerDurationMs,
  });
  const bookingService = createBookingService(activeRepository, paymentGateway, {
    clock,
    seatService,
  });
  const checkinService = createCheckinService(activeRepository, {
    secret: ticketTokenSecret,
    clock,
  });
  const loginRateLimit = createRateLimiter({
    now: () => clock.now().getTime(),
  });
  const checkinRateLimit = createRateLimiter({
    limit: 5,
    now: () => clock.now().getTime(),
  });
  const runMaintenance = createMaintenanceJob({
    repository: activeRepository,
    seatService,
    waitlistService,
    clock,
    bookingHoldMs,
  });
  const maintenanceTimer = scheduleMaintenance(runMaintenance, maintenanceIntervalMs);
  const authService = createAuthService(activeRepository, {
    secret: tokenSecret,
    expiresInSeconds: tokenExpiresInSeconds,
  });
  const guardOptions = {
    getUserById: (userId) => activeRepository.getUserById(userId),
    secret: tokenSecret,
  };
  const authenticate = (request) => requireUser(request, guardOptions);
  const requireOrganizer = requireRole('organizer', guardOptions);
  const requireAttendee = requireRole('attendee', guardOptions);
  const requireStaff = requireRole('staff', guardOptions);

  function withTicketToken(booking) {
    if (booking.status !== 'paid' && booking.status !== 'checked_in') {
      return booking;
    }
    return {
      ...booking,
      ticketToken: signTicketToken(booking.reference, {
        secret: ticketTokenSecret,
        now: clock.now().getTime(),
      }),
    };
  }

  registerAuthRoutes(router, authService, { requireUser: authenticate });

  router.get('/health', (_request, response) => {
    sendJson(response, 200, { status: 'ok' });
  });

  router.post('/api/events', async (request, response) => {
    const user = await requireOrganizer(request);
    const event = await eventService.createEvent(request.body, user.id);
    sendResult(response, 201, { event });
  });

  router.post('/api/events/:id/tiers', async (request, response, params) => {
    const user = await requireOrganizer(request);
    const tier = await eventService.addTier(
      params.id,
      request.body,
      user.id,
    );
    sendResult(response, 201, { tier });
  });

  router.patch('/api/events/:id', async (request, response, params) => {
    const user = await requireOrganizer(request);
    const event = await eventService.updateEvent(params.id, request.body, user.id);
    sendResult(response, 200, { event });
  });

  router.post('/api/events/:id/publish', async (request, response, params) => {
    const user = await requireOrganizer(request);
    const event = await eventService.publishEvent(params.id, user.id);
    sendResult(response, 200, { event });
  });

  router.post('/api/events/:id/unpublish', async (request, response, params) => {
    const user = await requireOrganizer(request);
    const event = await eventService.unpublishEvent(params.id, user.id);
    sendResult(response, 200, { event });
  });

  router.get('/api/events/:id', async (_request, response, params) => {
    sendResult(response, 200, { event: await eventService.getEvent(params.id) });
  });

  router.get('/api/events', async (request, response) => {
    const url = new URL(request.url, 'http://localhost');
    const criteria = {};
    for (const key of ['q', 'city', 'from', 'to']) {
      if (url.searchParams.has(key)) {
        criteria[key] = url.searchParams.get(key);
      }
    }
    if (url.searchParams.has('maxPriceCents')) {
      const rawPrice = url.searchParams.get('maxPriceCents');
      criteria.maxPriceCents = rawPrice === '' ? Number.NaN : Number(rawPrice);
    }
    if (url.searchParams.has('onlyAvailable')) {
      const rawAvailability = url.searchParams.get('onlyAvailable');
      if (rawAvailability !== 'true' && rawAvailability !== 'false') {
        throw new DomainError('onlyAvailable must be "true" or "false".', 'VALIDATION');
      }
      criteria.onlyAvailable = rawAvailability === 'true';
    }

    const sortBy = url.searchParams.get('sortBy') ?? url.searchParams.get('sort') ?? 'date';
    const events = await eventService.searchEvents(criteria, sortBy);
    sendResult(response, 200, events);
  });

  router.post('/api/bookings', async (request, response) => {
    const user = await requireAttendee(request);
    const booking = await bookingService.bookTickets(request.body, user.id);
    sendResult(response, 201, { booking });
  });

  router.get('/api/bookings', async (request, response) => {
    const user = await requireAttendee(request);
    const bookings = await bookingService.listBookings(user.id);
    sendResult(response, 200, bookings.map(withTicketToken));
  });

  router.get('/api/bookings/:reference', async (request, response, params) => {
    const user = await requireAttendee(request);
    const booking = await bookingService.getBooking(params.reference, user.id);
    sendResult(response, 200, { booking: withTicketToken(booking) });
  });

  router.post('/api/bookings/:reference/pay', async (request, response, params) => {
    const user = await requireAttendee(request);
    const booking = await bookingService.payBooking(
      params.reference,
      user.id,
      request.body,
    );
    sendResult(response, 200, { booking });
  });

  router.post('/api/bookings/:reference/cancel', async (request, response, params) => {
    const user = await requireAttendee(request);
    const booking = await bookingService.cancelBooking(
      params.reference,
      user.id,
    );
    sendResult(response, 200, { booking });
  });

  router.get('/api/bookings/:reference/refund-preview', async (request, response, params) => {
    const user = await requireAttendee(request);
    const preview = await bookingService.previewRefund(params.reference, user.id);
    sendResult(response, 200, preview);
  });

  router.post('/api/waitlist', async (request, response) => {
    const user = await requireAttendee(request);
    const entry = await waitlistService.join(request.body, user.id);
    sendResult(response, 201, { entry });
  });

  router.get('/api/waitlist/offers', async (request, response) => {
    const user = await requireAttendee(request);
    sendResult(response, 200, await waitlistService.listOffers(user.id));
  });

  router.post('/api/waitlist/:id/accept', async (request, response, params) => {
    const user = await requireAttendee(request);
    const booking = await waitlistService.accept(params.id, user.id);
    sendResult(response, 200, { booking });
  });

  router.post('/api/checkin', async (request, response) => {
    await requireStaff(request);
    const result = await checkinService.checkIn(request.body);
    sendResult(response, 200, { checkIn: result });
  });

  const server = createServer((request, response) => {
    applySecurityHeaders(response);
    void (async () => {
      try {
        const url = new URL(request.url, 'http://localhost');
        if (url.pathname === '/health' && request.method !== 'GET') {
          throw new DomainError('Resource was not found.', 'NOT_FOUND');
        }

        const limiter = request.method === 'POST' && url.pathname === '/api/auth/login'
          ? loginRateLimit
          : request.method === 'POST' && url.pathname === '/api/checkin'
            ? checkinRateLimit
            : null;
        if (limiter) {
          const result = limiter.consume(request.socket.remoteAddress || 'unknown');
          if (!result.allowed) {
            const retryAfterSeconds = Math.ceil(result.retryAfterMs / 1000);
            response.setHeader('retry-after', String(retryAfterSeconds));
            sendError(
              response,
              new DomainError(
                'Too many attempts. Please wait before trying again.',
                'RATE_LIMITED',
              ),
            );
            return;
          }
        }

        const match = router.match(request.method, url.pathname);
        if (match) {
          request.body = await readJsonBody(request);
          await match.handler(request, response, match.params);
          if (!response.writableEnded) {
            response.end();
          }
          return;
        }

        if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
          throw new DomainError('API route was not found.', 'NOT_FOUND');
        }

        await serveStatic(request, response, publicDir, url.pathname);
      } catch (error) {
        if (!(error instanceof DomainError)) {
          console.error(error);
        }
        if (!response.headersSent) {
          sendError(response, error);
        } else {
          response.destroy();
        }
      }
    })();
  });
  if (ownsRepository) {
    server.on('close', () => activeRepository.close());
  }
  server.on('close', () => clearInterval(maintenanceTimer));
  return server;
}
