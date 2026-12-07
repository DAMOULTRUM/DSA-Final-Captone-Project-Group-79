import { systemClock } from '../lib/clock.js';

export const DEFAULT_BOOKING_HOLD_MS = 10 * 60 * 1000;
export const DEFAULT_MAINTENANCE_INTERVAL_MS = 30 * 1000;

export function createMaintenanceJob({
  repository,
  seatService,
  waitlistService,
  clock = systemClock,
  bookingHoldMs = DEFAULT_BOOKING_HOLD_MS,
}) {
  if (!Number.isSafeInteger(bookingHoldMs) || bookingHoldMs <= 0) {
    throw new TypeError('Booking hold duration must be a positive number of milliseconds.');
  }

  return async function runMaintenance() {
    const now = clock.now();
    const cutoff = new Date(now.getTime() - bookingHoldMs).toISOString();
    const expiredBookings = await repository.listExpiredPendingBookings(cutoff);
    let bookingsCancelled = 0;
    for (const booking of expiredBookings) {
      const released = await seatService.releaseBooking(
        booking.reference,
        'pending',
        'cancelled',
        'expired',
      );
      if (released) {
        bookingsCancelled += 1;
      }
    }

    const offersExpired = await waitlistService.expireOffers(now);
    return { bookingsCancelled, offersExpired };
  };
}

export function scheduleMaintenance(runMaintenance, intervalMs = DEFAULT_MAINTENANCE_INTERVAL_MS) {
  if (typeof runMaintenance !== 'function') {
    throw new TypeError('Maintenance job must be a function.');
  }
  if (!Number.isSafeInteger(intervalMs) || intervalMs <= 0) {
    throw new TypeError('Maintenance interval must be a positive number of milliseconds.');
  }

  const timer = setInterval(() => {
    void runMaintenance().catch((error) => {
      console.error('Scheduled maintenance failed.', error);
    });
  }, intervalMs);
  timer.unref();
  return timer;
}
