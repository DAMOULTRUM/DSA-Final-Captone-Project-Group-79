import { createBooking, getEvent, pay } from '../api.js';
import { el, formatEventDate, formatPrice } from '../ui.js';

const eventId = new URLSearchParams(window.location.search).get('id');
const pageStatus = document.getElementById('page-status');
const eventContent = document.getElementById('event-content');
const eventHero = document.getElementById('event-hero');
const tierList = document.getElementById('tier-list');
const checkoutPanel = document.getElementById('checkout-panel');

let eventDetails;
let currentBooking;
let countdownTimer;

function setPageError(message) {
  pageStatus.textContent = message;
  pageStatus.hidden = false;
  eventContent.hidden = true;
}

function renderEventHero() {
  const available = eventDetails.tiers.reduce((total, tier) => total + tier.available, 0);
  eventHero.replaceChildren(
    el('div', { className: 'event-hero__art', 'aria-hidden': 'true' }, [
      el('span', { className: 'event-hero__art-kicker' }, `${eventDetails.city.toUpperCase()} / LIVE`),
      el('span', { className: 'event-hero__art-symbol' }, '✳'),
      el('span', { className: 'event-hero__art-caption' }, 'MAKE A NIGHT OF IT'),
    ]),
    el('div', { className: 'event-hero__content' }, [
      el('p', { className: 'eyebrow eyebrow--dark' }, `${eventDetails.city}  ·  ${formatEventDate(eventDetails.date)}`),
      el('h1', { id: 'event-title' }, eventDetails.title),
      el('p', { className: 'event-hero__venue' }, eventDetails.venue),
      el('p', { className: 'event-hero__description' }, eventDetails.description),
      el('p', { className: 'event-hero__availability' }, available > 0 ? `${available} tickets available` : 'All tickets are sold out'),
    ]),
  );
}

function renderTiers() {
  tierList.replaceChildren(...eventDetails.tiers.map((tier) => {
    const soldOut = tier.available === 0;
    const checkoutInProgress = currentBooking?.status === 'pending';
    const quantityId = `quantity-${tier.id}`;
    const card = el('article', {
      className: `tier-card${soldOut ? ' tier-card--sold-out' : ''}`,
    }, [
      el('div', { className: 'tier-card__details' }, [
        el('div', { className: 'tier-card__title-row' }, [
          el('h3', {}, tier.name),
          soldOut
            ? el('span', { className: 'status-pill status-pill--sold-out' }, 'Sold out')
            : el('span', { className: 'status-pill' }, `${tier.available} left`),
        ]),
        el('p', { className: 'tier-card__price' }, formatPrice(tier.priceCents)),
        el('p', { className: 'muted' }, soldOut ? 'This ticket type is no longer available.' : 'Per ticket · priced in naira.'),
      ]),
    ]);

    const form = el('form', { className: 'tier-card__form' });
    const quantity = el('input', {
      id: quantityId,
      name: 'quantity',
      type: 'number',
      min: 1,
      max: Math.min(10, tier.available),
      step: 1,
      value: 1,
      required: true,
      disabled: soldOut || checkoutInProgress,
      'aria-label': `Quantity for ${tier.name}`,
    });
    form.append(
      el('label', { htmlFor: quantityId }, 'Quantity'),
      quantity,
      el('button', {
        className: 'button button--primary',
        type: 'submit',
        disabled: soldOut || checkoutInProgress,
      }, soldOut ? 'Sold out' : checkoutInProgress ? 'Checkout in progress' : 'Continue'),
      el('p', { className: 'tier-card__error', role: 'alert', hidden: true }),
    );

    form.addEventListener('submit', async (submitEvent) => {
      submitEvent.preventDefault();
      const error = form.querySelector('[role="alert"]');
      const requestedQuantity = Number(quantity.value);
      const maxQuantity = Math.min(10, tier.available);
      if (!Number.isSafeInteger(requestedQuantity) || requestedQuantity < 1 || requestedQuantity > maxQuantity) {
        error.textContent = `Choose between 1 and ${maxQuantity} tickets.`;
        error.hidden = false;
        return;
      }

      error.hidden = true;
      const button = form.querySelector('button');
      button.disabled = true;
      try {
        const result = await createBooking({
          eventId: eventDetails.id,
          tierId: tier.id,
          quantity: requestedQuantity,
        });
        currentBooking = result.booking;
        eventDetails = await getEvent(eventDetails.id);
        renderEventHero();
        renderTiers();
        renderCheckout(currentBooking);
      } catch (bookingError) {
        error.textContent = bookingError.message || 'Your tickets could not be held. Please try again.';
        error.hidden = false;
        button.disabled = false;
      }
    });

    card.append(form);
    return card;
  }));
}

function renderCheckout(booking) {
  if (countdownTimer) {
    window.clearInterval(countdownTimer);
  }

  const countdown = el('strong', { className: 'countdown', 'aria-live': 'polite' });
  const paymentStatus = el('p', { className: 'checkout-status', role: 'status', 'aria-live': 'polite' });
  const paymentError = el('p', { className: 'error-message', role: 'alert', hidden: true });
  const paymentForm = el('form', { className: 'payment-form' });
  const outcomeId = 'mock-payment-outcome';
  const outcome = el('select', { id: outcomeId, name: 'outcome' }, [
    el('option', { value: 'approved' }, 'Approve payment'),
    el('option', { value: 'declined' }, 'Simulate a declined card'),
  ]);
  const payButton = el('button', { className: 'button button--primary button--wide', type: 'submit' }, 'Pay securely');

  paymentForm.append(
    el('div', { className: 'checkout-field' }, [
      el('label', { htmlFor: outcomeId }, 'Mock card result'),
      outcome,
    ]),
    paymentError,
    payButton,
    el('p', { className: 'checkout-disclaimer' }, 'Demo checkout only. No real card details or payment are collected.'),
  );

  paymentForm.addEventListener('submit', async (submitEvent) => {
    submitEvent.preventDefault();
    paymentError.hidden = true;
    payButton.disabled = true;
    try {
      const result = await pay(booking.reference, { decline: outcome.value === 'declined' });
      currentBooking = result.booking;
      paymentForm.hidden = true;
      paymentStatus.className = 'checkout-status checkout-status--success';
      paymentStatus.textContent = 'Payment confirmed. Your tickets are booked!';
      if (countdownTimer) {
        window.clearInterval(countdownTimer);
      }
      renderTiers();
    } catch (error) {
      paymentError.textContent = error.message || 'Payment could not be completed. Try again.';
      paymentError.hidden = false;
      payButton.disabled = false;
    }
  });

  checkoutPanel.hidden = false;
  checkoutPanel.replaceChildren(
    el('div', { className: 'checkout-panel__heading' }, [
      el('p', { className: 'eyebrow eyebrow--dark' }, 'Almost there'),
      el('h2', { id: 'checkout-heading' }, 'Your checkout'),
      el('p', { className: 'checkout-panel__hold' }, [
        'Seats held for ',
        countdown,
      ]),
    ]),
    el('div', { className: 'checkout-summary' }, [
      el('div', { className: 'checkout-summary__row' }, [
        el('span', {}, `${booking.quantity} × ${eventDetails.tiers.find((tier) => tier.id === booking.tierId).name}`),
        el('strong', {}, formatPrice(booking.amountCents)),
      ]),
      el('p', { className: 'checkout-summary__total' }, [
        el('span', {}, 'Total'),
        el('strong', {}, formatPrice(booking.amountCents)),
      ]),
    ]),
    paymentStatus,
    paymentForm,
  );

  const deadline = Date.parse(booking.expiresAt);
  let expired = false;
  const updateCountdown = () => {
    const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    const minutes = String(Math.floor(remaining / 60)).padStart(2, '0');
    const seconds = String(remaining % 60).padStart(2, '0');
    countdown.textContent = `${minutes}:${seconds}`;

    if (remaining === 0 && !expired) {
      expired = true;
      window.clearInterval(countdownTimer);
      currentBooking.status = 'expired';
      payButton.disabled = true;
      paymentStatus.textContent = 'Your hold expired. Choose tickets again to restart checkout.';
      void getEvent(eventDetails.id).then((updatedEvent) => {
        eventDetails = updatedEvent;
        renderEventHero();
        renderTiers();
      }).catch(() => {
        paymentStatus.textContent = 'Your hold expired. Return to the event list to try again.';
      });
    }
  };
  updateCountdown();
  countdownTimer = window.setInterval(updateCountdown, 1000);
}

async function loadEvent() {
  if (!eventId) {
    setPageError('No event was selected. Browse events to choose one.');
    return;
  }

  try {
    eventDetails = await getEvent(eventId);
    document.title = `${eventDetails.title} | OpenStage`;
    pageStatus.hidden = true;
    eventContent.hidden = false;
    renderEventHero();
    renderTiers();
  } catch (error) {
    setPageError(error.message || 'This event could not be found.');
  }
}

void loadEvent();
