export function createSeatService(repository, { onSeatsReleased = async () => {} } = {}) {
  return {
    async releaseBooking(reference, expectedStatus, nextStatus, cancelReason = null) {
      const booking = await repository.transitionBookingAndRelease(
        reference,
        expectedStatus,
        nextStatus,
        cancelReason,
      );
      if (booking) {
        await onSeatsReleased(booking.eventId, booking.tierId);
      }
      return booking;
    },

    async releaseWaitlistOffer(entryId, now) {
      const entry = await repository.expireWaitlistOffer(entryId, now);
      if (entry) {
        await onSeatsReleased(entry.eventId, entry.tierId);
      }
      return entry;
    },
  };
}
