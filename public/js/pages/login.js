import { login, signup } from '../api.js';
import { saveSession } from '../session.js';

const forms = [
  { form: document.getElementById('login-form'), action: login, signup: false },
  { form: document.getElementById('signup-form'), action: signup, signup: true },
];

function destination(role) {
  return role === 'organizer' ? 'organizer.html' : role === 'attendee' ? 'tickets.html' : 'index.html';
}

for (const { form, action, signup: isSignup } of forms) {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    const error = form.querySelector('[role="alert"]');
    const values = Object.fromEntries(new FormData(form));
    if (isSignup && values.role === 'attendee') {
      delete values.role;
    }

    error.hidden = true;
    button.disabled = true;
    button.textContent = isSignup ? 'Creating account…' : 'Logging in…';
    try {
      const session = await action(values);
      saveSession(session);
      window.location.assign(destination(session.user.role));
    } catch (requestError) {
      error.textContent = requestError.message || 'Your request could not be completed.';
      error.hidden = false;
    } finally {
      button.disabled = false;
      button.textContent = isSignup ? 'Sign up' : 'Log in';
    }
  });
}
