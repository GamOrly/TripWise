// Sign in, Create account, Forgot password and Check your email (screens 01, 17–20): one page, one card at a time.
// spec/PRD.md F14, spec/DESIGN.md "מסכי הכניסה".

import { signIn, signUp, resendConfirmation, sendPasswordReset, getSession, arrivedWithExpiredLink, MIN_PASSWORD } from '../data.js';
import { icon } from '../icons.js';
import { decorate, clearOnInput, fieldError, notice, busy, checkEmail, checkPassword, suggestEmail } from '../auth-ui.js';

const cards = {
  signin: document.getElementById('signin'),
  signup: document.getElementById('signup'),
  forgot: document.getElementById('forgot'),
  sent: document.getElementById('sent'),
};
const unconfirmed = document.getElementById('unconfirmed');
const TITLES = { signin: 'Sign in', signup: 'Create account', forgot: 'Reset your password', sent: 'Check your email' };
const field = (card, name) => card.querySelector(`[data-field="${name}"]`);
const input = (card, name) => field(card, name).querySelector('input');

// Already signed in (also right after the confirmation link): straight to My Trips.
if (await getSession()) location.replace('index.html');

decorate(document);
clearOnInput(document);
document.getElementById('sent-tile').append(icon('mail', { size: 'lg' }));

// Shows one card. The email typed so far follows the user from card to card.
function show(name, { focus = true } = {}) {
  const from = Object.values(cards).find((c) => !c.hidden && c.querySelector('[data-field="email"]'));
  const email = from ? input(from, 'email').value.trim() : '';
  for (const [key, card] of Object.entries(cards)) card.hidden = key !== name;
  const card = cards[name];
  document.title = `${TITLES[name]} · Tripwise`;
  if (card.querySelector('[data-notice]')) notice(card, null);
  if (name !== 'signin') unconfirmed.hidden = true;
  const emailField = field(card, 'email');
  if (emailField && email && !input(card, 'email').value) input(card, 'email').value = email;
  if (focus) {
    const first = emailField && !input(card, 'email').value ? input(card, 'email') : card.querySelector('input[type="password"]') || card.querySelector('.signin__title');
    (first || card.querySelector('.signin__title')).focus();
  }
}

for (const btn of document.querySelectorAll('[data-go]')) btn.addEventListener('click', () => show(btn.dataset.go));

// "Did you mean …?" under the email field. Sending the same value again means "yes, I meant it".
const hinted = new WeakMap();
function needsHint(card, value) {
  const f = field(card, 'email');
  f.querySelector('.signin__hint')?.remove();
  const suggestion = suggestEmail(value);
  if (!suggestion || hinted.get(card) === value) return false;
  hinted.set(card, value);
  const hint = document.createElement('p');
  hint.className = 'signin__hint';
  hint.setAttribute('aria-live', 'polite');
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'signin__hint-btn';
  btn.textContent = suggestion;
  btn.addEventListener('click', () => {
    input(card, 'email').value = suggestion;
    hint.remove();
    input(card, 'email').focus();
  });
  hint.append('Did you mean ', btn, '?');
  f.querySelector('.tw-input').after(hint);
  return true;
}
for (const card of [cards.signin, cards.signup, cards.forgot]) {
  input(card, 'email').addEventListener('input', () => field(card, 'email').querySelector('.signin__hint')?.remove());
}

function showSent(text, email) {
  const p = document.getElementById('sent-text');
  const b = document.createElement('b');
  b.textContent = email;
  const [before, after] = text.split('[email]');
  p.replaceChildren(before, b, after);
  show('sent', { focus: false });
  document.getElementById('sent-title').focus();
}

// ---------- Sign in ----------
cards.signin.addEventListener('submit', async (e) => {
  e.preventDefault();
  const card = cards.signin;
  notice(card, null);
  unconfirmed.hidden = true;
  const email = checkEmail(field(card, 'email'));
  if (!email) return;
  if (needsHint(card, email)) return;
  const password = checkPassword(field(card, 'password'), { isNew: false });
  if (!password) return;

  const button = card.querySelector('[type="submit"]');
  busy(button, true);
  const result = await signIn(email, password);
  if (result.ok) {
    location.replace('index.html');
    return;
  }
  busy(button, false);
  if (result.reason === 'unconfirmed') {
    unconfirmed.hidden = false;
    return;
  }
  notice(card, result.message);
  if (result.reason === 'incorrect') {
    input(card, 'password').value = '';
    input(card, 'password').focus();
  }
});

document.getElementById('resend').addEventListener('click', async () => {
  const email = input(cards.signin, 'email').value.trim();
  const result = await resendConfirmation(email);
  if (!result.ok && result.reason === 'too_many') {
    unconfirmed.hidden = true;
    notice(cards.signin, result.message);
    return;
  }
  showSent('We sent a confirmation link to [email]. Open it to finish creating your account.', email);
});

// ---------- Create account ----------
cards.signup.addEventListener('submit', async (e) => {
  e.preventDefault();
  const card = cards.signup;
  notice(card, null);
  const email = checkEmail(field(card, 'email'));
  if (!email) return;
  if (needsHint(card, email)) return;
  const password = checkPassword(field(card, 'password'), { isNew: true, min: MIN_PASSWORD });
  if (!password) return;

  const button = card.querySelector('[type="submit"]');
  busy(button, true);
  const result = await signUp(email, password);
  busy(button, false);
  if (result.ok) {
    input(card, 'password').value = '';
    showSent('We sent a confirmation link to [email]. Open it to finish creating your account.', email);
  } else if (result.reason === 'short') {
    fieldError(field(card, 'password'), result.message);
    input(card, 'password').focus();
  } else {
    notice(card, result.message);
  }
});

// ---------- Forgot password ----------
cards.forgot.addEventListener('submit', async (e) => {
  e.preventDefault();
  const card = cards.forgot;
  notice(card, null);
  const email = checkEmail(field(card, 'email'));
  if (!email) return;
  if (needsHint(card, email)) return;

  const button = card.querySelector('[type="submit"]');
  busy(button, true);
  const result = await sendPasswordReset(email);
  busy(button, false);
  if (result.ok) showSent('If [email] has a Tripwise account, we sent a link to set a new password.', email);
  else notice(card, result.message);
});

// ---------- Arriving here ----------
// From an expired confirmation link (index.html sends it here), or "Send a new link" on reset-password.html.
const params = new URLSearchParams(location.search);
if (params.get('view') === 'forgot') {
  show('forgot');
} else {
  show('signin', { focus: false });
  if (params.get('link') === 'expired' || arrivedWithExpiredLink()) notice(cards.signin, 'This link has expired or was already used.');
}
if (params.size) history.replaceState(null, '', location.pathname);
