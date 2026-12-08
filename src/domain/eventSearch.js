import { DomainError } from './errors.js';
import { parseIsoDate } from './dateUtils.js';
import { mergeSort } from './sorting.js';

function invalid(message) {
  throw new DomainError(message, 'VALIDATION');
}

function validateSummaries(summaries) {
  if (!Array.isArray(summaries)) {
    invalid('Event summaries must be an array.');
  }

  for (const summary of summaries) {
    if (!summary || typeof summary !== 'object' || Array.isArray(summary)) {
      invalid('Each event summary must be an object.');
    }
  }
}

function validateOptionalText(value, label) {
  if (value !== undefined && typeof value !== 'string') {
    invalid(`${label} must be a string.`);
  }
}

function getTiers(summary) {
  if (summary.tiers === undefined) {
    return [];
  }
  if (!Array.isArray(summary.tiers)) {
    invalid('Event tiers must be an array.');
  }

  for (const tier of summary.tiers) {
    if (!tier || typeof tier !== 'object' || Array.isArray(tier)) {
      invalid('Each ticket tier must be an object.');
    }
  }
  return summary.tiers;
}

function getCheapestPrice(summary) {
  const tiers = getTiers(summary);
  if (tiers.length === 0) {
    return null;
  }

  let cheapest = Infinity;
  for (const tier of tiers) {
    if (!Number.isSafeInteger(tier.priceCents) || tier.priceCents < 0) {
      invalid('Tier prices must be non-negative whole cents.');
    }
    if (tier.priceCents < cheapest) {
      cheapest = tier.priceCents;
    }
  }
  return cheapest;
}

function getAvailableSeats(summary) {
  if (summary.availableSeats !== undefined) {
    if (!Number.isSafeInteger(summary.availableSeats) || summary.availableSeats < 0) {
      invalid('Available seats must be a non-negative whole number.');
    }
    return summary.availableSeats;
  }

  let available = 0;
  for (const tier of getTiers(summary)) {
    const seats = tier.available === undefined ? tier.seatsLeft : tier.available;
    if (seats === undefined) {
      continue;
    }
    if (!Number.isSafeInteger(seats) || seats < 0) {
      invalid('Tier availability must be a non-negative whole number.');
    }
    available += seats;
    if (!Number.isSafeInteger(available)) {
      invalid('Total available seats exceed the safe integer range.');
    }
  }
  return available;
}

function eventTitle(summary) {
  return typeof summary.title === 'string' ? summary.title : '';
}

function compareText(left, right) {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
}

function compareTieBreakers(left, right) {
  return compareText(eventTitle(left), eventTitle(right)) ||
    compareText(typeof left.id === 'string' ? left.id : '', typeof right.id === 'string' ? right.id : '');
}

function dateFor(summary) {
  const parsed = parseIsoDate(summary.date);
  if (!parsed) {
    invalid('Event dates must be valid ISO date or date-time strings.');
  }
  return parsed;
}

export function filterEvents(summaries, criteria = {}) {
  validateSummaries(summaries);
  if (!criteria || typeof criteria !== 'object' || Array.isArray(criteria)) {
    invalid('Search criteria must be an object.');
  }

  const { q, city, from, to, maxPriceCents, onlyAvailable } = criteria;
  validateOptionalText(q, 'Search query');
  validateOptionalText(city, 'City');

  const start = from === undefined ? null : parseIsoDate(from);
  if (from !== undefined && !start) {
    invalid('From must be a valid ISO date or date-time.');
  }
  const end = to === undefined ? null : parseIsoDate(to);
  if (to !== undefined && !end) {
    invalid('To must be a valid ISO date or date-time.');
  }

  if (
    maxPriceCents !== undefined &&
    (!Number.isSafeInteger(maxPriceCents) || maxPriceCents < 0)
  ) {
    invalid('Maximum price must be a non-negative whole number of cents.');
  }
  if (onlyAvailable !== undefined && typeof onlyAvailable !== 'boolean') {
    invalid('onlyAvailable must be a boolean.');
  }

  const normalizedQuery = q === undefined ? null : q.trim().toLowerCase();
  const normalizedCity = city === undefined ? null : city.trim().toLowerCase();
  const filtered = [];

  for (const summary of summaries) {
    if (normalizedQuery !== null) {
      const title = eventTitle(summary).toLowerCase();
      const venue = typeof summary.venue === 'string' ? summary.venue.toLowerCase() : '';
      if (!title.includes(normalizedQuery) && !venue.includes(normalizedQuery)) {
        continue;
      }
    }

    if (normalizedCity !== null) {
      const eventCity = typeof summary.city === 'string' ? summary.city.toLowerCase() : '';
      if (eventCity !== normalizedCity) {
        continue;
      }
    }

    if (start || end) {
      const eventDate = dateFor(summary);
      if (start) {
        const beforeStart = start.isDateOnly
          ? eventDate.day < start.day
          : eventDate.timestamp < start.timestamp;
        if (beforeStart) {
          continue;
        }
      }
      if (end) {
        const afterEnd = end.isDateOnly
          ? eventDate.day > end.day
          : eventDate.timestamp > end.timestamp;
        if (afterEnd) {
          continue;
        }
      }
    }

    if (maxPriceCents !== undefined) {
      const cheapest = getCheapestPrice(summary);
      if (cheapest === null || cheapest > maxPriceCents) {
        continue;
      }
    }

    if (onlyAvailable === true && getAvailableSeats(summary) === 0) {
      continue;
    }

    filtered.push(summary);
  }

  return filtered;
}

export function sortEvents(summaries, sortBy) {
  validateSummaries(summaries);
  if (!['date', 'price', 'availability'].includes(sortBy)) {
    invalid('sortBy must be "date", "price", or "availability".');
  }

  const decorated = summaries.map((event) => {
    if (sortBy === 'date') {
      return { event, value: dateFor(event).timestamp };
    }
    if (sortBy === 'price') {
      return { event, value: getCheapestPrice(event) };
    }
    return { event, value: getAvailableSeats(event) };
  });

  const sorted = mergeSort(decorated, (left, right) => {
    let comparison = 0;
    if (sortBy === 'price') {
      if (left.value === null && right.value !== null) {
        comparison = 1;
      } else if (left.value !== null && right.value === null) {
        comparison = -1;
      } else if (left.value !== right.value) {
        comparison = left.value - right.value;
      }
    } else if (left.value !== right.value) {
      comparison = sortBy === 'availability'
        ? right.value - left.value
        : left.value - right.value;
    }

    return comparison || compareTieBreakers(left.event, right.event);
  });

  return sorted.map(({ event }) => event);
}

export function searchEvents(summaries, criteria, sortBy) {
  return sortEvents(filterEvents(summaries, criteria), sortBy);
}
