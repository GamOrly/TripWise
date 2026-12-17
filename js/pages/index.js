// My Trips (screens 02 and 09): the featured trip as a big card, the rest as a compact list.

import { requireOwner, getTrips, deleteTrip, signOut, tripImage, tripName } from '../data.js';
import { formatRange, tripTiming, sortTrips, pickFeatured } from '../dates.js';
import { icon } from '../icons.js';
import { showToast, showLoadError, openSheet } from '../ui.js';

const CHIPS = {
  current: ['tw-chip--upcoming', 'Now'],
  upcoming: ['tw-chip--upcoming', 'Upcoming'],
  past: ['tw-chip--past', 'Past'],
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function chip(trip) {
  const [cls, label] = CHIPS[tripTiming(trip)];
  return el('span', `tw-chip ${cls}`, label);
}

function label(trip) {
  return `${tripName(trip)}, ${formatRange(trip.start_date, trip.end_date)}, ${CHIPS[tripTiming(trip)][1].toLowerCase()}`;
}

function photo(trip, cls) {
  const src = tripImage(trip);
  if (src) {
    const img = el('img', cls);
    img.src = src;
    img.alt = '';
    return img;
  }
  const tile = el('div', `${cls} ${cls}--placeholder`);
  tile.appendChild(icon('location', { size: 'lg' }));
  return tile;
}

function heroCard(trip) {
  const a = el('a', 'tw-trip-hero');
  a.href = `trip.html?id=${encodeURIComponent(trip.id)}`;
  a.setAttribute('aria-label', label(trip));
  const text = el('div', 'tw-trip-hero__text');
  text.append(el('p', 'tw-trip-hero__name', tripName(trip)), el('p', 'tw-trip-hero__dates', formatRange(trip.start_date, trip.end_date)), chip(trip));
  const go = el('span', 'tw-trip-hero__go');
  go.appendChild(icon('chevron-right'));
  const body = el('div', 'tw-trip-hero__body');
  body.append(text, go);
  a.append(photo(trip, 'tw-trip-hero__img'), body);
  return a;
}

function rowCard(trip) {
  const a = el('a', 'tw-trip-row');
  a.href = `trip.html?id=${encodeURIComponent(trip.id)}`;
  a.setAttribute('aria-label', label(trip));
  const thumb = photo(trip, 'tw-thumb');
  const text = el('div', 'tw-trip-row__text');
  text.append(el('p', 'tw-trip-row__name', tripName(trip)), el('p', 'tw-trip-row__dates', formatRange(trip.start_date, trip.end_date)), chip(trip));
  a.append(thumb, text, icon('chevron-right'));
  return a;
}

// The card is a link, so its delete button sits next to it, on top.
function withDelete(card, trip, kind, onDelete) {
  const item = el('div', `trip-item trip-item--${kind}`);
  const button = el('button', 'tw-iconbtn trip-item__delete');
  button.type = 'button';
  button.setAttribute('aria-label', `Delete ${tripName(trip)}, ${formatRange(trip.start_date, trip.end_date)}`);
  button.appendChild(icon('trash', { size: 'md' }));
  button.addEventListener('click', () => onDelete(trip));
  item.append(card, button);
  return item;
}

function askDelete(trip, done) {
  const $ = (id) => document.getElementById(id);
  let busy = false;
  $('delete-title').textContent = `Delete your trip to ${tripName(trip)}?`;
  $('delete-error').hidden = true;
  const close = openSheet($('delete-sheet'), { beforeClose: () => !busy });
  const confirm = $('delete-confirm');
  confirm.onclick = async () => {
    if (busy) return;
    busy = true;
    confirm.classList.add('is-busy');
    $('delete-error').hidden = true;
    try {
      await deleteTrip(trip.id);
      close();
      done();
    } catch {
      $('delete-error').textContent = "We couldn't delete the trip. Please try again.";
      $('delete-error').hidden = false;
    } finally {
      busy = false;
      confirm.classList.remove('is-busy');
    }
  };
}

const session = await requireOwner();
// undefined: not signed in (on the way to Sign in), or the trips could not be loaded.
const all = session ? await getTrips().catch(showLoadError) : undefined;
if (all) {
  const trips = sortTrips(all.filter((t) => t.status === 'saved'));
  // ?demo=empty shows screen 09 without touching the data (linked from styleguide.html).
  const params = new URLSearchParams(location.search);
  const shown = params.get('demo') === 'empty' ? [] : trips;
  // index.html?saved=<id>, right after "Save as trip" (screen 07): that trip is the big card, this visit only.
  const saved = shown.find((t) => t.id === params.get('saved'));
  if (params.has('saved')) history.replaceState(null, '', location.pathname);

  const createLabel = (btn) => {
    btn.append(icon('plus', { size: 'sm' }), document.createTextNode('Create trip'));
  };
  createLabel(document.getElementById('create-trip'));
  createLabel(document.getElementById('create-trip-empty'));

  const list = document.getElementById('trips');
  document.getElementById('empty-tile').appendChild(icon('location'));
  document.getElementById('empty-badge').appendChild(icon('plane', { size: 'lg' }));
  let visible = shown;
  const render = () => {
    list.replaceChildren();
    const empty = visible.length === 0;
    document.getElementById('create-trip').hidden = empty;
    document.getElementById('empty').hidden = !empty;
    list.hidden = empty;
    if (empty) return;
    const onDelete = (trip) => askDelete(trip, () => {
      visible = visible.filter((t) => t.id !== trip.id);
      render();
      showToast('Trip deleted.');
      (list.querySelector('a') || document.getElementById('create-trip-empty')).focus();
    });
    const featured = visible.find((t) => t.id === saved?.id) || pickFeatured(visible);
    if (featured) list.appendChild(withDelete(heroCard(featured), featured, 'hero', onDelete));
    const rest = el('div', 'tw-stack tw-stack--tight');
    for (const t of visible) if (t.id !== featured?.id) rest.appendChild(withDelete(rowCard(t), t, 'row', onDelete));
    list.appendChild(rest);
  };
  render();

  document.getElementById('sign-out').addEventListener('click', async () => {
    await signOut();
    location.replace('login.html');
  });
  document.getElementById('page').hidden = false;
  if (saved) showToast('Trip saved to My Trips', { action: { text: 'Open', href: `trip.html?id=${encodeURIComponent(saved.id)}` } });
}
