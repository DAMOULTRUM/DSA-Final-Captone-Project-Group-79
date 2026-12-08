import {
  addTicketTier,
  createEvent,
  getCurrentUser,
  publishEvent,
  unpublishEvent,
  updateEvent,
} from '../api.js';
import { clearSession } from '../session.js';

const status = document.getElementById('organizer-status');
const errorMessage = document.getElementById('organizer-error');
const eventPanel = document.getElementById('event-panel');
const tierPanel = document.getElementById('tier-panel');
const eventForm = document.getElementById('event-form');
const editEventForm = document.getElementById('edit-event-form');
const tierForm = document.getElementById('tier-form');
const publishButton = document.getElementById('publish-button');
const unpublishButton = document.getElementById('unpublish-button');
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

function populateEditForm(event) {
  editEventForm.elements.title.value = event.title;
  editEventForm.elements.city.value = event.city;
  editEventForm.elements.venue.value = event.venue;
  const date = new Date(event.date);
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  editEventForm.elements.date.value = date.toISOString().slice(0, 16);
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
    populateEditForm(currentEvent);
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

editEventForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!currentEvent) {
    return;
  }
  errorMessage.hidden = true;
  setBusy(editEventForm, true, 'Saving event...');
  try {
    const values = Object.fromEntries(new FormData(editEventForm));
    values.date = new Date(values.date).toISOString();
    const result = await updateEvent(currentEvent.id, values);
    currentEvent = result.event;
    eventTitle.textContent = `Ticket tiers for ${currentEvent.title}`;
    populateEditForm(currentEvent);
    status.textContent = 'Event details saved.';
    status.hidden = false;
  } catch (error) {
    errorMessage.textContent = error.message || 'Event details could not be saved.';
    errorMessage.hidden = false;
  } finally {
    setBusy(editEventForm, false);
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
    unpublishButton.hidden = false;
    currentEvent.status = 'published';
  } catch (error) {
    errorMessage.textContent = error.message || 'The event could not be published.';
    errorMessage.hidden = false;
    publishButton.disabled = false;
  } finally {
    publishButton.textContent = 'Publish event';
  }
});

unpublishButton.addEventListener('click', async () => {
  if (!currentEvent || currentEvent.status !== 'published') {
    return;
  }
  errorMessage.hidden = true;
  unpublishButton.disabled = true;
  unpublishButton.textContent = 'Unpublishing...';
  try {
    const result = await unpublishEvent(currentEvent.id);
    currentEvent = result.event;
    status.textContent = 'Your event is unpublished and hidden from attendees.';
    status.hidden = false;
    editEventForm.hidden = false;
    publishButton.hidden = false;
    publishButton.disabled = false;
    unpublishButton.hidden = true;
  } catch (error) {
    errorMessage.textContent = error.message || 'The event could not be unpublished.';
    errorMessage.hidden = false;
  } finally {
    unpublishButton.disabled = false;
    unpublishButton.textContent = 'Unpublish event';
  }
});

void initialize();
