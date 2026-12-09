// Set a new password (screens 21 and 22), opened from the link in the reset email. spec/PRD.md F14.

import { canSetNewPassword, updatePassword, MIN_PASSWORD } from '../data.js';
import { decorate, clearOnInput, fieldError, notice, busy, checkPassword } from '../auth-ui.js';
import { showToast } from '../ui.js';

const form = document.getElementById('reset');
const field = form.querySelector('[data-field="password"]');
const input = field.querySelector('input');

if (await canSetNewPassword()) {
  decorate(form);
  clearOnInput(form);
  form.hidden = false;
  input.focus();
} else {
  const expired = document.getElementById('expired');
  expired.hidden = false;
  expired.querySelector('.signin__title').focus();
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  notice(form, null);
  const password = checkPassword(field, { isNew: true, min: MIN_PASSWORD });
  if (!password) return;

  const button = form.querySelector('[type="submit"]');
  busy(button, true);
  const result = await updatePassword(password);
  if (result.ok) {
    showToast('Your password was updated.');
    setTimeout(() => location.replace('index.html'), 1200);
    return;
  }
  busy(button, false);
  if (result.reason === 'short' || result.reason === 'same_password') {
    fieldError(field, result.message);
    input.focus();
  } else {
    notice(form, result.message);
  }
});
