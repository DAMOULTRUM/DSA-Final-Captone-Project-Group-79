import { cancelBooking, getCurrentUser, listMyBookings } from '../api.js';
import { clearSession } from '../session.js';
import { el, formatPrice } from '../ui.js';

const status = document.getElementById('tickets-status');
const errorMessage = document.getElementById('tickets-error');
const list = document.getElementById('booking-list');
const empty = document.getElementById('tickets-empty');

async function loadTickets() {
  status.hidden = false;
  status.textContent = 'Loading your tickets...';
  errorMessage.hidden = true;
  try {
    const { user } = await getCurrentUser();
    if (user.role !== 'attendee') {
      throw new Error('Only attendee accounts can view bookings.');
    }
    const bookings = await listMyBookings();
    list.replaceChildren(...bookings.map((booking) => {
      const card = el('article', { className: 'booking-card' }, [
        el('div', {}, [
          el('p', { className: 'eyebrow eyebrow--dark' }, `${booking.quantity} ticket${booking.quantity === 1 ? '' : 's'}`),
          el('h2', {}, `Booking ${booking.reference}`),
          el('p', { className: 'muted' }, `Event: ${booking.eventId}`),
          el('p', { className: 'muted' }, `Status: ${booking.status}`),
        ]),
        el('strong', {}, formatPrice(booking.amountCents)),
      ]);
      if (booking.status === 'pending') {
        const cancel = el('button', { className: 'button button--light', type: 'button' }, 'Cancel booking');
        cancel.addEventListener('click', async () => {
          cancel.disabled = true;
          errorMessage.hidden = true;
          try {
            await cancelBooking(booking.reference);
            await loadTickets();
          } catch (error) {
            errorMessage.textContent = error.message || 'This booking could not be cancelled.';
            errorMessage.hidden = false;
            cancel.disabled = false;
          }
        });
        card.append(cancel);
      }
      return card;
    }));
    empty.hidden = bookings.length !== 0;
    status.hidden = true;
  } catch (error) {
    if (error.code === 'UNAUTHENTICATED') {
      clearSession();
      window.location.assign('login.html');
      return;
    }
    status.hidden = true;
    errorMessage.textContent = error.message || 'Your bookings could not be loaded.';
    errorMessage.hidden = false;
  }
}

void loadTickets();
