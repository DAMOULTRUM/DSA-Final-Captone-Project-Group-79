import { listEvents } from '../api.js';
import { el, formatEventDate, formatPrice } from '../ui.js';

const form = document.getElementById('search-form');
const eventList = document.getElementById('event-list');
const resultCount = document.getElementById('result-count');
const emptyState = document.getElementById('empty-state');
const errorMessage = document.getElementById('home-error');

function createEventCard(event, index) {
  const startingPrice = event.tiers.length > 0
    ? Math.min(...event.tiers.map((tier) => tier.priceCents))
    : null;
  const available = event.tiers.reduce((total, tier) => total + tier.available, 0);
  const eventUrl = `event.html?id=${encodeURIComponent(event.id)}`;

  return el('article', { className: 'event-card' }, [
    el('a', {
      className: `event-card__art event-card__art--${index % 4 + 1}`,
      href: eventUrl,
      'aria-label': `View ${event.title}`,
    }, [
      el('span', { className: 'event-card__art-label', 'aria-hidden': 'true' }, 'OPENSTAGE / 2027'),
      el('span', { className: 'event-card__art-mark', 'aria-hidden': 'true' }, String(index + 1).padStart(2, '0')),
      el('span', { className: 'event-card__art-shape', 'aria-hidden': 'true' }, '✳'),
    ]),
    el('div', { className: 'event-card__body' }, [
      el('p', { className: 'event-card__meta' }, `${event.city}  ·  ${formatEventDate(event.date)}`),
      el('h3', { className: 'event-card__title' }, [
        el('a', { href: eventUrl }, event.title),
      ]),
      el('p', { className: 'event-card__venue' }, event.venue),
      el('div', { className: 'event-card__bottom' }, [
        el('p', { className: 'event-card__price' }, [
          el('span', { className: 'muted' }, startingPrice === null ? 'Tickets' : 'From '),
          startingPrice === null ? 'Price to be announced' : formatPrice(startingPrice),
        ]),
        el('span', { className: 'event-card__availability' }, available > 0 ? `${available} left` : 'Sold out'),
      ]),
      el('a', { className: 'event-card__link', href: eventUrl }, [
        'Explore event ',
        el('span', { 'aria-hidden': 'true' }, '↗'),
      ]),
    ]),
  ]);
}

async function renderEvents() {
  errorMessage.hidden = true;
  const maxPriceValue = document.getElementById('max-price').value.trim();
  const criteria = {
    q: document.getElementById('search-query').value,
    city: document.getElementById('city-filter').value,
    sortBy: document.getElementById('sort-by').value,
  };

  if (maxPriceValue !== '') {
    const maxPrice = Number(maxPriceValue);
    const cents = Math.round(maxPrice * 100);
    if (
      !Number.isFinite(maxPrice) ||
      maxPrice < 0 ||
      !Number.isSafeInteger(cents) ||
      Math.abs(maxPrice * 100 - cents) > 1e-8
    ) {
      errorMessage.textContent = 'Enter a valid maximum price.';
      errorMessage.hidden = false;
      return;
    }
    criteria.maxPriceCents = cents;
  }

  try {
    const events = await listEvents(criteria);
    eventList.replaceChildren(...events.map(createEventCard));
    resultCount.textContent = `${events.length} ${events.length === 1 ? 'event' : 'events'} to explore`;
    emptyState.hidden = events.length !== 0;
  } catch (error) {
    eventList.replaceChildren();
    resultCount.textContent = 'Events could not be loaded.';
    errorMessage.textContent = error.message || 'Please try again.';
    errorMessage.hidden = false;
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  void renderEvents();
});

void renderEvents();
