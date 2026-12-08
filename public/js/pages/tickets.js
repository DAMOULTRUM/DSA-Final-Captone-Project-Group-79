import {
  acceptWaitlistOffer,
  cancelBooking,
  getCurrentUser,
  getRefundPreview,
  listMyBookings,
  listWaitlistOffers,
  pay,
} from '../api.js';
import { clearSession } from '../session.js';
import { el, formatPrice } from '../ui.js';

const status = document.getElementById('tickets-status');
const errorMessage = document.getElementById('tickets-error');
const list = document.getElementById('booking-list');
const empty = document.getElementById('tickets-empty');
const offersList = document.getElementById('waitlist-offers');
const offersEmpty = document.getElementById('waitlist-empty');
let countdownTimer;
let refreshAfterExpiry = false;

function showError(error) {
  errorMessage.textContent = error.message || 'This action could not be completed.';
  errorMessage.hidden = false;
}

function renderBooking(booking) {
  const card = el('article', {
    className: 'booking-card',
    'data-status': booking.status,
  }, [
    el('div', {}, [
      el('p', { className: 'eyebrow eyebrow--dark' }, `${booking.quantity} ticket${booking.quantity === 1 ? '' : 's'}`),
      el('h2', {}, `Booking ${booking.reference}`),
      el('p', { className: 'muted' }, `Event: ${booking.eventId}`),
      el('p', { className: 'muted' }, `Status: ${booking.status}`),
    ]),
    el('strong', {}, formatPrice(booking.amountCents)),
  ]);

  if (booking.status === 'paid' || booking.status === 'checked_in') {
    appendTicketQr(card, booking);
  }

  if (booking.status === 'pending') {
    const payButton = el('button', { className: 'button button--primary', type: 'button' }, 'Complete mock payment');
    payButton.addEventListener('click', async () => {
      payButton.disabled = true;
      errorMessage.hidden = true;
      try {
        await pay(booking.reference);
        await loadTickets();
      } catch (error) {
        showError(error);
        payButton.disabled = false;
      }
    });
    card.append(payButton);
  }

  if (booking.status === 'pending' || booking.status === 'paid') {
    const cancelButton = el('button', { className: 'button button--light', type: 'button' }, 'Review cancellation');
    cancelButton.addEventListener('click', async () => {
      cancelButton.disabled = true;
      errorMessage.hidden = true;
      try {
        const preview = await getRefundPreview(booking.reference);
        const review = el('div', { className: 'cancel-review', role: 'group', 'aria-label': 'Cancellation confirmation' }, [
          el('p', {}, `Refund before cancellation: ${formatPrice(preview.amountCents)}`),
          el('button', { className: 'button button--primary', type: 'button' }, 'Confirm cancellation'),
          el('button', { className: 'button button--light', type: 'button' }, 'Keep booking'),
        ]);
        const [confirmButton, keepButton] = review.querySelectorAll('button');
        confirmButton.addEventListener('click', async () => {
          confirmButton.disabled = true;
          keepButton.disabled = true;
          try {
            await cancelBooking(booking.reference);
            await loadTickets();
          } catch (error) {
            showError(error);
            confirmButton.disabled = false;
            keepButton.disabled = false;
          }
        });
        keepButton.addEventListener('click', () => {
          review.remove();
          cancelButton.disabled = false;
        });
        card.append(review);
      } catch (error) {
        showError(error);
        cancelButton.disabled = false;
      }
    });
    card.append(cancelButton);
  }

  return card;
}

function appendTicketQr(card, booking) {
  if (card.querySelector('.ticket-qr')) {
    return;
  }

  const container = el('section', {
    className: 'ticket-qr',
    role: 'group',
    'aria-label': `QR ticket for booking ${booking.reference || 'unknown'}`,
  });
  const showError = (message) => {
    container.append(el('p', { className: 'error-message', role: 'alert' }, message));
  };

  if (typeof booking.reference !== 'string' || booking.reference.trim().length === 0) {
    showError('A ticket reference is missing, so a QR code could not be generated.');
    card.append(container);
    return;
  }
  if (typeof booking.ticketToken !== 'string' || booking.ticketToken.length === 0) {
    showError('The signed ticket code is missing. Refresh your tickets and try again.');
    card.append(container);
    return;
  }
  if (typeof window.qrcode !== 'function') {
    showError('The QR encoder could not be loaded. Refresh this page or contact support.');
    card.append(container);
    return;
  }

  try {
    const qr = window.qrcode(0, 'M');
    qr.addData(booking.ticketToken);
    qr.make();
    const dataUrl = qr.createDataURL(6, 4);
    if (
      typeof dataUrl !== 'string' ||
      !/^data:image\/gif;base64,[A-Za-z0-9+/]+=*$/.test(dataUrl)
    ) {
      throw new Error('The QR encoder returned an invalid image.');
    }

    const image = el('img', {
      className: 'ticket-qr__image',
      src: dataUrl,
      alt: `Scannable ticket QR code for booking ${booking.reference}`,
      width: 276,
      height: 276,
    });
    container.append(
      image,
      el('p', { className: 'muted ticket-qr__caption' }, [
        'Scan for entry · Ticket reference ',
        el('strong', {}, booking.reference),
      ]),
    );
  } catch {
    showError('The ticket QR code could not be generated. Refresh your tickets and try again.');
  }

  card.append(container);
}

function renderOffers(offers) {
  offersList.replaceChildren(...offers.map((offer) => {
    const countdown = el('p', { className: 'muted', role: 'timer', 'aria-live': 'polite' });
    const acceptButton = el('button', { className: 'button button--primary', type: 'button' }, 'Accept offer');
    const card = el('article', { className: 'booking-card waitlist-offer', 'data-expires-at': offer.offerExpiresAt }, [
      el('div', {}, [
        el('p', { className: 'eyebrow eyebrow--dark' }, `${offer.quantity} ticket${offer.quantity === 1 ? '' : 's'} offered`),
        el('h2', {}, offer.eventTitle),
        el('p', { className: 'muted' }, offer.tierName),
        countdown,
      ]),
      acceptButton,
    ]);

    acceptButton.addEventListener('click', async () => {
      acceptButton.disabled = true;
      errorMessage.hidden = true;
      try {
        await acceptWaitlistOffer(offer.id);
        await loadTickets();
      } catch (error) {
        showError(error);
        acceptButton.disabled = false;
        if (error.code === 'OFFER_EXPIRED') {
          await loadTickets();
        }
      }
    });
    return card;
  }));
  offersEmpty.hidden = offers.length !== 0;

  if (countdownTimer) {
    clearInterval(countdownTimer);
  }
  const updateCountdowns = () => {
    const now = Date.now();
    for (const card of offersList.querySelectorAll('[data-expires-at]')) {
      const timeLeft = Date.parse(card.dataset.expiresAt) - now;
      const output = card.querySelector('[role="timer"]');
      const acceptButton = card.querySelector('button');
      if (timeLeft <= 0) {
        output.textContent = 'Offer expired. Checking for the next offer…';
        acceptButton.disabled = true;
        if (!refreshAfterExpiry) {
          refreshAfterExpiry = true;
          setTimeout(() => {
            refreshAfterExpiry = false;
            void loadTickets();
          }, 0);
        }
      } else {
        const minutes = Math.floor(timeLeft / 60000);
        const seconds = Math.floor((timeLeft % 60000) / 1000);
        output.textContent = `Offer expires in ${minutes}:${String(seconds).padStart(2, '0')}`;
      }
    }
  };
  updateCountdowns();
  if (offers.length > 0) {
    countdownTimer = setInterval(updateCountdowns, 1000);
  }
}

async function loadTickets() {
  status.hidden = false;
  status.textContent = 'Loading your tickets...';
  errorMessage.hidden = true;
  try {
    const { user } = await getCurrentUser();
    if (user.role !== 'attendee') {
      throw new Error('Only attendee accounts can view bookings.');
    }
    const [bookings, offers] = await Promise.all([listMyBookings(), listWaitlistOffers()]);
    list.replaceChildren(...bookings.map(renderBooking));
    renderOffers(offers);
    empty.hidden = bookings.length !== 0;
    status.hidden = true;
  } catch (error) {
    if (error.code === 'UNAUTHENTICATED') {
      clearSession();
      window.location.assign('login.html');
      return;
    }
    status.hidden = true;
    showError(error);
  }
}

void loadTickets();
