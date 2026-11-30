import { performance } from 'node:perf_hooks';

const BOOKINGS = 100_000;
const LOOKUPS = 500;
const bookings = Array.from({ length: BOOKINGS }, (_, index) => ({
  reference: `BOOK-${String(index).padStart(6, '0')}`,
  attendeeName: `Attendee ${index}`,
}));
const bookingsByReference = new Map(
  bookings.map((booking) => [booking.reference, booking]),
);
const targetReference = bookings[bookings.length - 1].reference;
let resultCount = 0;

const arrayStart = performance.now();
for (let index = 0; index < LOOKUPS; index += 1) {
  if (bookings.find((booking) => booking.reference === targetReference)) {
    resultCount += 1;
  }
}
const arrayDuration = performance.now() - arrayStart;

const mapStart = performance.now();
for (let index = 0; index < LOOKUPS; index += 1) {
  if (bookingsByReference.get(targetReference)) {
    resultCount += 1;
  }
}
const mapDuration = performance.now() - mapStart;

console.log(`Bookings: ${BOOKINGS.toLocaleString()} | lookups: ${LOOKUPS}`);
console.log(`Array.find: ${arrayDuration.toFixed(2)} ms`);
console.log(`Map.get:    ${mapDuration.toFixed(2)} ms`);
console.log(`Results checked: ${resultCount}`);
