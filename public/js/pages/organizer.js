import { addTicketTier, createEvent, getCurrentUser, publishEvent } from '../api.js';
import { clearSession } from '../session.js';

const status = document.getElementById('organizer-status');
const errorMessage = document.getElementById('organizer-error');
const eventPanel = document.getElementById('event-panel');
const tierPanel = document.getElementById('tier-panel');
const eventForm = document.getElementById('event-form');
const tierForm = document.getElementById('tier-form');
const publishButton = document.getElementById('publish-button');
const eventTitle = document.getElementById('current-event-title');
let currentEvent;
let hasTier = false;

function setBusy(form, busy, label) {
  const button = form.querySelector('button[type="submit"]');
  button.disabled = busy;
  if (busy) {
    button.dataset.originalText = button.textContent;
    button.textContent = label;
  } else {
    button.textContent = button.dataset.originalText || button.textContent;
  }
}

async function initialize() {
  try {
    const { user } = await getCurrentUser();
    if (user.role !== 'organizer') {
      throw new Error('Only organizer accounts can create events.');
    }
    status.hidden = true;
    eventPanel.hidden = false;
  } catch (error) {
    status.hidden = true;
    if (error.code === 'UNAUTHENTICATED') {
      clearSession();
      window.location.assign('login.html');
      return;
    }
    errorMessage.textContent = error.message || 'Organizer dashboard could not be loaded.';
    errorMessage.hidden = false;
  }
}

eventForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  errorMessage.hidden = true;
  setBusy(eventForm, true, 'Creating draft...');
  try {
    const values = Object.fromEntries(new FormData(eventForm));
    values.date = new Date(values.date).toISOString();
    const result = await createEvent(values);
    currentEvent = result.event;
    eventTitle.textContent = `Ticket tiers for ${currentEvent.title}`;
    eventPanel.hidden = true;
    tierPanel.hidden = false;
    status.textContent = 'Draft event created. Add at least one tier, then publish it.';
    status.hidden = false;
  } catch (error) {
    errorMessage.textContent = error.message || 'The event could not be created.';
    errorMessage.hidden = false;
  } finally {
    setBusy(eventForm, false);
  }
});

tierForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  errorMessage.hidden = true;
  setBusy(tierForm, true, 'Adding tier...');
  const values = Object.fromEntries(new FormData(tierForm));
  values.priceCents = Number(values.priceCents);
  values.capacity = Number(values.capacity);
  try {
    await addTicketTier(currentEvent.id, values);
    hasTier = true;
    publishButton.disabled = false;
    status.textContent = 'Ticket tier added. Add another or publish this event.';
    status.hidden = false;
    tierForm.reset();
  } catch (error) {
    errorMessage.textContent = error.message || 'The ticket tier could not be added.';
    errorMessage.hidden = false;
  } finally {
    setBusy(tierForm, false);
  }
});

publishButton.addEventListener('click', async () => {
  if (!currentEvent || !hasTier) {
    return;
  }
  errorMessage.hidden = true;
  publishButton.disabled = true;
  publishButton.textContent = 'Publishing...';
  try {
    await publishEvent(currentEvent.id);
    status.textContent = 'Your event is published and available to attendees.';
    status.hidden = false;
    tierForm.hidden = true;
    publishButton.hidden = true;
  } catch (error) {
    errorMessage.textContent = error.message || 'The event could not be published.';
    errorMessage.hidden = false;
    publishButton.disabled = false;
  } finally {
    if (!publishButton.hidden) {
      publishButton.textContent = 'Publish event';
    }
  }
});

void initialize();
