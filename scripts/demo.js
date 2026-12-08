import {
  addTier,
  bookTickets,
  cancelBooking,
  createEvent,
  createStore,
  findBookingByReference,
  joinWaitlist,
  publishEvent,
} from '../src/domain/inventory.js';
import { DomainError } from '../src/domain/errors.js';

const store = createStore();
const event = createEvent(store, {
  title: 'Summer Sounds',
  city: 'Lagos',
  venue: 'Freedom Park',
  date: '2026-12-05',
});
const tier = addTier(store, event.id, {
  name: 'General admission',
  priceCents: 2500,
  capacity: 3,
});
publishEvent(store, event.id);

const adaBooking = bookTickets(store, {
  eventId: event.id,
  tierId: tier.id,
  attendeeName: 'Ada',
  quantity: 2,
});
console.log(`Ada books 2 tickets. Reference: ${adaBooking.reference}`);

try {
  bookTickets(store, {
    eventId: event.id,
    tierId: tier.id,
    attendeeName: 'Bayo',
    quantity: 2,
  });
} catch (error) {
  if (!(error instanceof DomainError) || error.code !== 'SOLD_OUT') {
    throw error;
  }
  console.log(`Bayo's request for 2 is refused (${error.code}); only 1 seat remains.`);
}

bookTickets(store, {
  eventId: event.id,
  tierId: tier.id,
  attendeeName: 'Chika',
  quantity: 1,
});
console.log('Chika books the last ticket. The event is sold out.');

const firstInLine = joinWaitlist(store, {
  eventId: event.id,
  tierId: tier.id,
  attendeeName: 'Dele',
});
joinWaitlist(store, {
  eventId: event.id,
  tierId: tier.id,
  attendeeName: 'Emeka',
});
console.log(`${firstInLine.attendeeName} and Emeka join the waitlist.`);

const foundBooking = findBookingByReference(store, adaBooking.reference);
console.log(`Reference lookup found ${foundBooking.attendeeName}'s booking.`);

cancelBooking(store, adaBooking.reference);
console.log(`Ada cancels. ${tier.available} seats are available again.`);
console.log(`The next person in line is ${tier.waitlist.peek().attendeeName}.`);
