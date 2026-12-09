// Shared pieces of the sign-in screens (login.html, reset-password.html): field icons, show/hide password,
// field errors (screen 17), the error notice at the top of a card, and the busy state of the main button.
// Every text goes into the page with textContent.

import { icon } from './icons.js';

export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Common providers, for the "Did you mean …?" hint. Nothing is checked against real accounts,
// so the hint never reveals who has access.
const DOMAINS = ['gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'live.com', 'icloud.com',
  'aol.com', 'msn.com', 'protonmail.com', 'walla.co.il', 'walla.com',
  // Real domains close to the ones above, so they never get a hint.
  'mail.com', 'ymail.com', 'gmx.com', 'me.com', 'mac.com'];

function editDistance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const keep = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = keep;
    }
  }
  return row[b.length];
}

// 'orly@gmial.com' → 'orly@gmail.com'; null when the domain is known or not close to one.
export function suggestEmail(value) {
  const at = value.lastIndexOf('@');
  const domain = value.slice(at + 1).toLowerCase();
  if (DOMAINS.includes(domain)) return null;
  let best = null;
  // Short domains allow one typo, longer ones two.
  let bestDistance = domain.length > 7 ? 3 : 2;
  for (const d of DOMAINS) {
    const distance = editDistance(domain, d);
    if (distance < bestDistance) {
      best = d;
      bestDistance = distance;
    }
  }
  return best && `${value.slice(0, at)}@${best}`;
}

// Adds the leading icon to every .tw-input[data-icon], and the eye button to every password input.
export function decorate(root) {
  for (const box of root.querySelectorAll('.tw-input[data-icon]')) box.prepend(icon(box.dataset.icon));
  for (const input of root.querySelectorAll('input[type="password"]')) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'signin__eye';
    btn.setAttribute('aria-controls', input.id);
    const sync = () => {
      const shown = input.type === 'text';
      btn.replaceChildren(icon(shown ? 'eye-off' : 'eye'));
      btn.setAttribute('aria-label', shown ? 'Hide password' : 'Show password');
      btn.setAttribute('aria-pressed', String(shown));
    };
    btn.addEventListener('click', () => {
      input.type = input.type === 'password' ? 'text' : 'password';
      sync();
      input.focus();
    });
    sync();
    input.after(btn);
  }
}

// One field (.tw-field): shows or clears its error, under the field (screen 17).
export function fieldError(field, message) {
  const input = field.querySelector('input');
  let error = field.querySelector('.tw-field__error');
  if (!message) {
    if (!error) return;
    error.remove();
    field.classList.remove('is-error');
    input.removeAttribute('aria-invalid');
    input.setAttribute('aria-describedby', input.dataset.describedby || '');
    if (!input.dataset.describedby) input.removeAttribute('aria-describedby');
    return;
  }
  if (!error) {
    error = document.createElement('p');
    error.className = 'tw-field__error';
    error.id = `${input.id}-error`;
    error.setAttribute('role', 'alert');
    error.append(icon('alert', { size: 'sm' }), document.createElement('span'));
    // The error sits after the input box, before any help text or link.
    field.querySelector('.tw-input').after(error);
  }
  error.querySelector('span').textContent = message;
  field.classList.add('is-error');
  input.setAttribute('aria-invalid', 'true');
  if (input.dataset.describedby === undefined) input.dataset.describedby = input.getAttribute('aria-describedby') || '';
  input.setAttribute('aria-describedby', [error.id, input.dataset.describedby].filter(Boolean).join(' '));
}

// Clears a field's error as soon as the user types in it.
export function clearOnInput(root) {
  for (const field of root.querySelectorAll('.tw-field')) {
    field.querySelector('input').addEventListener('input', () => fieldError(field, null));
  }
}

// The error box at the top of a card (wrong password, network failure, too many attempts).
export function notice(card, message) {
  const box = card.querySelector('[data-notice]');
  if (!message) {
    box.hidden = true;
    return;
  }
  box.replaceChildren(icon('alert'));
  const p = document.createElement('p');
  p.textContent = message;
  box.append(p);
  box.hidden = false;
}

// The main button while a request is on its way: disabled, with a spinner, so it cannot be sent twice.
export function busy(button, on) {
  if (on) {
    button.dataset.label = button.textContent;
    const spinner = document.createElement('span');
    spinner.className = 'tw-spinner';
    spinner.setAttribute('aria-hidden', 'true');
    button.replaceChildren(spinner, document.createTextNode(button.dataset.label));
    button.disabled = true;
    button.classList.add('is-busy');
  } else {
    button.textContent = button.dataset.label || button.textContent;
    button.disabled = false;
    button.classList.remove('is-busy');
  }
}

// Validates an email field; returns the trimmed value, or null after showing the error.
export function checkEmail(field) {
  const input = field.querySelector('input');
  const value = input.value.trim();
  input.value = value;
  if (!value) return fail(field, 'Enter your email address.');
  if (!EMAIL.test(value)) return fail(field, 'Enter a valid email address, like you@example.com.');
  return value;
}

// Validates a password field; `isNew` adds the minimum length (sign-up and new password).
export function checkPassword(field, { isNew, min }) {
  const value = field.querySelector('input').value;
  if (!value) return fail(field, 'Enter your password.');
  if (isNew && value.length < min) return fail(field, `Use at least ${min} characters.`);
  return value;
}

function fail(field, message) {
  fieldError(field, message);
  field.querySelector('input').focus();
  return null;
}
