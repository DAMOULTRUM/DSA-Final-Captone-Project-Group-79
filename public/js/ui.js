function appendChild(parent, child) {
  if (child === null || child === undefined || child === false) {
    return;
  }
  if (Array.isArray(child)) {
    child.forEach((item) => appendChild(parent, item));
    return;
  }
  if (child instanceof Node) {
    parent.append(child);
    return;
  }

  const text = document.createTextNode('');
  text.textContent = String(child);
  parent.append(text);
}

export function el(tag, props = {}, children = []) {
  const element = document.createElement(tag);

  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined) {
      continue;
    }
    if (key === 'className') {
      element.className = value;
    } else if (key === 'htmlFor') {
      element.htmlFor = value;
    } else if (key === 'textContent') {
      element.textContent = String(value);
    } else if (key.startsWith('on') && typeof value === 'function') {
      element.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (
      key in element &&
      !key.startsWith('aria-') &&
      !key.startsWith('data-')
    ) {
      element[key] = value;
    } else if (value === true) {
      element.setAttribute(key, '');
    } else if (value !== false) {
      element.setAttribute(key, String(value));
    }
  }

  appendChild(element, children);
  return element;
}

export function formatPrice(cents) {
  if (!Number.isSafeInteger(cents) || cents < 0) {
    throw new TypeError('Price must be a non-negative whole number of cents.');
  }

  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

export function formatEventDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return 'Date to be announced';
  }

  return new Intl.DateTimeFormat('en-NG', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}
