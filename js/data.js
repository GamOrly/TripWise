// The only data layer of the app. Screens call these functions and never touch storage directly.
// Sign-in: Supabase Auth (spec/ARCHITECTURE.md 5.1). Trips: the `trips` table in Supabase, where Row Level Security
// lets each user reach only their own rows (5.3). Routes and replacements: api/generate-trip.js (6).
//
// A trip has the shape of a row in the `trips` table (spec/ARCHITECTURE.md 4.1). Inside it: day.city,
// activity.start_time, activity.end_time, activity.image, route.cities, route.highlights, route.image (an image
// from the server also has image_source: 'wikipedia' | 'commons' | 'default', and image_credit), `avoid`
// (names of the activities the owner replaced, oldest first, so they are offered again only when nothing else is
// left), and `pending` (one replacement shown to the owner but not saved yet:
// { kind: 'activity' | 'day', day, slot, activities, token }).

import { tripTiming } from './dates.js';
import { db, arrivalHash } from './supabase.js';

// ---------- Images ----------

const DESTINATION_IMAGES = {
  'Japan': 'img/hero-mount-fuji.jpg',
  'Italy': 'img/trip-italy.jpg',
  'Spain': 'img/trip-spain.jpg',
  'USA – National Parks': 'img/trip-usa.jpg',
  'Athens': 'img/trip-greece.jpg',
};

// The photo for a trip, or null when there is none yet (the screen shows a placeholder tile).
export function tripImage(trip) {
  return DESTINATION_IMAGES[trip.destinations[0]] || null;
}

export function tripName(trip) {
  return trip.destinations.join(' and ');
}

const clone = (v) => JSON.parse(JSON.stringify(v));

// ---------- Trips (Supabase) ----------

const LOAD_FAILED = 'Something went wrong. Please try again.';
const NOT_AVAILABLE = 'This trip is not available.';
const ONE_CHANGE = 'Save or discard this change to make another one.';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Runs a database query. The raw Supabase error never reaches the screen.
async function query(run) {
  let result;
  try {
    result = await run();
  } catch {
    throw new Error(LOAD_FAILED);
  }
  if (result.error) throw new Error(LOAD_FAILED);
  return result.data;
}

// The signed-in user's saved trips and drafts, with the fields the lists need.
export async function getTrips() {
  return query(() => db.from('trips').select('id, status, destinations, start_date, end_date, created_at').order('start_date'));
}

// Deletes one of the signed-in user's trips for good. Row Level Security refuses another user's trip.
export async function deleteTrip(id) {
  const rows = await query(() => db.from('trips').delete().eq('id', id).select('id'));
  if (!rows.length) throw new Error(NOT_AVAILABLE);
}

// One of the signed-in user's trips, or null (also for another user's trip, and for an address that is not an id).
export async function getTrip(id) {
  if (!UUID.test(id || '')) return null;
  return query(() => db.from('trips').select('*').eq('id', id).maybeSingle());
}

// Changes only the columns in `changes`, never the whole row from a copy in the browser (ARCHITECTURE 11.1).
// `where` adds conditions the row must still meet when it is written. Returns the row as saved, or null when
// no row met them.
async function updateTrip(id, changes, where = (q) => q) {
  return query(() => where(db.from('trips').update(changes).eq('id', id)).select('*').maybeSingle());
}

// updateTrip() for a change that must wait while a route change is not saved: checked by the database in the same
// step as the write, so a change made meanwhile in another tab or on another device is not written over.
async function updateWithNoPending(id, changes, where = (q) => q) {
  const row = await updateTrip(id, changes, (q) => where(q.is('pending', null)));
  if (row) return row;
  const now = await getTrip(id);
  throw new Error(now?.pending ? ONE_CHANGE : NOT_AVAILABLE);
}

// What a visitor may see. The owner reads the row itself. Anyone else, signed in or not, gets a trip only through
// get_shared_trip(), which returns it only while it is shared, and without the owner's unsaved change.
// Returns { trip, mode: 'owner' | 'viewer' }, or null when the trip is missing, a draft, or not shared with a visitor.
export async function getTripForViewing(id) {
  if (!UUID.test(id || '')) return null;
  if (await getSession()) {
    const own = await getTrip(id);
    if (own) {
      if (own.status !== 'saved') return null;
      // Signed out later (Back/Forward restores this page from the browser's cache, or another tab signs out):
      // load the page again, so it shows only what a visitor may see.
      watchSession(() => location.reload());
      return { trip: own, mode: 'owner' };
    }
  }
  const shared = await query(() => db.rpc('get_shared_trip', { trip_id: id }));
  return shared ? { trip: shared, mode: 'viewer' } : null;
}

// ---------- Destination suggestions ----------
// Real app: could call a places search service. Demo: a local list of countries and popular family cities.

const COUNTRIES = [
  'Albania', 'Argentina', 'Australia', 'Austria', 'Belgium', 'Bosnia and Herzegovina', 'Brazil', 'Bulgaria', 'Cambodia',
  'Canada', 'Chile', 'China', 'Colombia', 'Costa Rica', 'Croatia', 'Cyprus', 'Czech Republic', 'Denmark', 'Ecuador',
  'Egypt', 'Estonia', 'Finland', 'France', 'Georgia', 'Germany', 'Greece', 'Hungary', 'Iceland', 'India', 'Indonesia',
  'Ireland', 'Israel', 'Italy', 'Japan', 'Jordan', 'Kenya', 'Latvia', 'Lithuania', 'Luxembourg', 'Malaysia', 'Maldives',
  'Malta', 'Mauritius', 'Mexico', 'Montenegro', 'Morocco', 'Nepal', 'Netherlands', 'New Zealand', 'North Macedonia',
  'Norway', 'Peru', 'Philippines', 'Poland', 'Portugal', 'Romania', 'Scotland', 'Serbia', 'Seychelles', 'Singapore',
  'Slovakia', 'Slovenia', 'South Africa', 'South Korea', 'Spain', 'Sri Lanka', 'Sweden', 'Switzerland', 'Taiwan',
  'Tanzania', 'Thailand', 'Tunisia', 'Turkey', 'United Arab Emirates', 'United Kingdom', 'United States', 'Uruguay', 'Vietnam',
];

const CITIES = [
  ['Amsterdam', 'Netherlands'], ['Athens', 'Greece'], ['Bangkok', 'Thailand'], ['Barcelona', 'Spain'], ['Berlin', 'Germany'],
  ['Budapest', 'Hungary'], ['Buenos Aires', 'Argentina'], ['Cape Town', 'South Africa'], ['Copenhagen', 'Denmark'],
  ['Crete', 'Greece'], ['Dubai', 'United Arab Emirates'], ['Dublin', 'Ireland'], ['Edinburgh', 'United Kingdom'],
  ['Florence', 'Italy'], ['Hakone', 'Japan'], ['Hanoi', 'Vietnam'], ['Hawaii', 'United States'], ['Hokkaido', 'Japan'],
  ['Istanbul', 'Turkey'], ['Kyoto', 'Japan'], ['Lisbon', 'Portugal'], ['London', 'United Kingdom'], ['Los Angeles', 'United States'],
  ['Madeira', 'Portugal'], ['Madrid', 'Spain'], ['Mallorca', 'Spain'], ['Marrakesh', 'Morocco'], ['Melbourne', 'Australia'],
  ['Milan', 'Italy'], ['Munich', 'Germany'], ['Naples', 'Italy'], ['New York', 'United States'], ['Nice', 'France'],
  ['Orlando', 'United States'], ['Osaka', 'Japan'], ['Paris', 'France'], ['Phuket', 'Thailand'], ['Prague', 'Czech Republic'],
  ['Reykjavik', 'Iceland'], ['Rhodes', 'Greece'], ['Rome', 'Italy'], ['Salzburg', 'Austria'], ['San Francisco', 'United States'],
  ['Santorini', 'Greece'], ['Sardinia', 'Italy'], ['Seoul', 'South Korea'], ['Seville', 'Spain'], ['Sicily', 'Italy'],
  ['Singapore', 'Singapore'], ['Stockholm', 'Sweden'], ['Sydney', 'Australia'], ['Tenerife', 'Spain'], ['Tokyo', 'Japan'],
  ['Toronto', 'Canada'], ['Tuscany', 'Italy'], ['Vancouver', 'Canada'], ['Venice', 'Italy'], ['Vienna', 'Austria'],
  ['Zurich', 'Switzerland'],
];

const DESTINATIONS = [
  ...COUNTRIES.map((name) => ({ name, detail: 'Country' })),
  ...CITIES.filter(([name, country]) => name !== country).map(([name, country]) => ({ name, detail: country })),
];

// Up to `limit` places whose name (or a word in it) starts with the query. Countries come before cities on a tie.
// Returns [{ name, detail }], where detail is 'Country' or the city's country.
export async function searchDestinations(query, { limit = 6, exclude = [] } = {}) {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const skip = new Set(exclude.map((x) => x.toLowerCase()));
  const rank = (d) => {
    const name = d.name.toLowerCase();
    if (name.startsWith(q)) return 0;
    if (name.split(/[\s-]+/).some((w) => w.startsWith(q))) return 1;
    return -1;
  };
  return DESTINATIONS
    .filter((d) => !skip.has(d.name.toLowerCase()))
    .map((d) => [rank(d), d])
    .filter(([r]) => r >= 0)
    .sort((a, b) => a[0] - b[0] || (a[1].detail === 'Country' ? 0 : 1) - (b[1].detail === 'Country' ? 0 : 1) || a[1].name.localeCompare(b[1].name))
    .slice(0, limit)
    .map(([, d]) => ({ ...d }));
}

// ---------- Route generation (api/generate-trip.js) ----------

// Longer than the server ever needs for a trip, so the screen is not left waiting forever.
const ENGINE_TIMEOUT_MS = 180_000;

// An Error the screens may show. `code` is the server's error code, e.g. 'daily_limit'.
const engineError = (message, code) => Object.assign(new Error(message), { code });

// Calls the server function as the signed-in user. Only its own fixed texts, or `failed`, reach the screen.
async function engine(body, failed) {
  let answer;
  try {
    const session = await getSession();
    const res = await fetch('/api/generate-trip', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(ENGINE_TIMEOUT_MS),
    });
    answer = await res.json();
  } catch {
    throw engineError(failed);
  }
  if (answer?.ok) return answer.data;
  const code = answer?.error?.code;
  throw engineError(code === 'daily_limit' ? answer.error.message : failed, code);
}

// The Create trip form, as the server expects it. Also read from a saved trip, for replacements.
const tripForm = ({ destinations, start_date, end_date, flex_days, has_children, children_ages, budget_tier, trip_type }) =>
  ({ destinations, start_date, end_date, flex_days, has_children, children_ages, budget_tier, trip_type });

// Creates 3 route options from the Create trip form and stores them as a draft trip. Returns the draft's id.
// input: { destinations, start_date, end_date, flex_days, has_children, children_ages, budget_tier, trip_type }
// `fail` simulates a model error (create.html?demo=error, screen 11).
export async function generateRoutes(input, { fail = false } = {}) {
  const failed = "We couldn't create a route. Please try again.";
  if (fail) throw engineError(failed);
  const { routes } = await engine({ action: 'generate', trip: tripForm(input) }, failed);
  // The owner is filled in by the database (user_id defaults to the signed-in user).
  const draft = await query(() => db.from('trips').insert({ ...tripForm(input), status: 'draft', routes }).select('id').single());
  return draft.id;
}

// ---------- Day-level editing (F9) ----------
// api/generate-trip.js, actions "replace_activity" and "replace_day". The day before and the day after go along as
// locked context, `avoid` keeps the model from repeating an activity, and the server checks the answer like a
// generated route.

const youngestChild = (t) => (t.has_children && t.children_ages?.length ? Math.min(...t.children_ages) : Infinity);

// Whether the owner may change a trip's activities: a draft with a chosen route (Trip Details), or a saved trip
// that has not ended yet (the Trip screen). Changes to a saved trip are saved right away.
export function canEdit(t) {
  if (!t?.plan) return false;
  if (t.status === 'draft') return t.selected_route != null;
  return t.status === 'saved' && tripTiming(t) !== 'past';
}

// The trip being edited, as it is in the database now. Throws when it is missing or may not be changed.
async function editableTrip(id) {
  const t = await getTrip(id);
  if (!canEdit(t)) throw new Error(NOT_AVAILABLE);
  return t;
}

// What the server needs to know about day `dayIndex` in order to suggest new activities for it.
function replacementRequest(t, dayIndex, action) {
  const days = t.plan.days;
  const brief = (d) => (d ? { city: d.city, activities: d.activities.map((a) => ({ name: a.name })) } : null);
  // Not suggested: what the owner replaced before, and everything already somewhere in the route.
  const avoid = [...new Set([...(t.avoid || []), ...days.flatMap((d) => d.activities.map((a) => a.name))])];
  // The file names of the photos already in the route, so a new activity does not get one of them.
  const photos = days.flatMap((d) => d.activities)
    .filter((a) => a.image && a.image_source !== 'default')
    .map((a) => a.image.split('?')[0].split('/').pop().slice(-300));
  return {
    action,
    used_images: [...new Set(photos)].slice(0, 200),
    trip: tripForm(t),
    day: brief(days[dayIndex]),
    prev_day: brief(days[dayIndex - 1]),
    next_day: brief(days[dayIndex + 1]),
    avoid: avoid.slice(-500).map((name) => name.slice(0, 200)),
  };
}

// `activity` at the hours of the one it replaces.
const atHoursOf = (old, activity) => ({ ...activity, start_time: old.start_time, end_time: old.end_time });

// "View route" on Choose Your Route: the chosen option becomes the draft's plan.
// Choosing the same option again keeps its replacements; another option starts from that option as created.
export async function selectRoute(id, index) {
  const t = await getTrip(id);
  if (!t || t.status !== 'draft' || !t.routes?.[index]) throw new Error(NOT_AVAILABLE);
  if (t.selected_route === index && t.plan) return t;
  const row = await updateTrip(id, { selected_route: index, plan: t.routes[index], avoid: [], pending: null }, (q) => q.eq('status', 'draft'));
  if (!row) throw new Error(NOT_AVAILABLE);
  return row;
}

// The route as the owner sees it: the plan with the change that is not saved yet (if any) in place.
export function shownPlan(t) {
  const p = t.pending;
  if (!p) return t.plan;
  const plan = clone(t.plan);
  const day = plan.days[p.day];
  if (p.kind === 'activity') day.activities[p.slot] = p.activities[0];
  else day.activities = p.activities;
  return plan;
}

// One change at a time: a new replacement waits until the last one is saved or discarded.
function noPending(t) {
  if (t.pending) throw new Error(ONE_CHANGE);
}

// Keeps a replacement that is shown but not saved. `token` tells this change apart from a later one.
function savePending(id, change) {
  return updateWithNoPending(id, { pending: { ...change, token: crypto.randomUUID() } });
}

// Edit Activity: 3 activities that could take the place of the one at `slot`.
export async function getAlternatives(id, dayIndex, slot, { fail = false } = {}) {
  const failed = "We couldn't find new activities. Please try again.";
  if (fail) throw engineError(failed);
  const t = await editableTrip(id);
  noPending(t);
  const request = replacementRequest(t, dayIndex, 'replace_activity');
  return (await engine({ ...request, activity_index: slot }, failed)).activities;
}

// "Replace activity" on Edit Activity: `activity` will take the place of the one at `slot`, at the same hours.
// It is only shown for now (`pending`); commitChange() puts it in the plan, discardChange() drops it.
export async function replaceActivity(id, dayIndex, slot, activity) {
  const t = await editableTrip(id);
  noPending(t);
  const days = t.plan.days;
  const near = [dayIndex - 1, dayIndex, dayIndex + 1].flatMap((i) => days[i]?.activities ?? []);
  const name = activity.name.toLowerCase();
  // The trip may have changed since the options were shown, so this is checked again.
  if (near.some((a) => a.name.toLowerCase() === name) || activity.min_age > youngestChild(t)) {
    throw new Error("We couldn't replace the activity. Please try again.");
  }
  return savePending(id, { kind: 'activity', day: dayIndex, slot, activities: [atHoursOf(days[dayIndex].activities[slot], activity)] });
}

// Replace whole day: new activities at the day's hours, waiting to be saved or discarded like a single activity.
export async function replaceDay(id, dayIndex, { fail = false } = {}) {
  const failed = "We couldn't replace the day. Please try again.";
  if (fail) throw engineError(failed);
  const t = await editableTrip(id);
  noPending(t);
  const { activities } = await engine(replacementRequest(t, dayIndex, 'replace_day'), failed);
  const day = t.plan.days[dayIndex];
  if (activities.length < day.activities.length) throw engineError(failed);
  return savePending(id, { kind: 'day', day: dayIndex, activities: day.activities.map((old, i) => atHoursOf(old, activities[i])) });
}

// "Save changes to trip" (a saved trip) or "Keep change" (a draft): the waiting change goes into the plan.
export async function commitChange(id) {
  const t = await editableTrip(id);
  const p = t.pending;
  if (!p) return t;
  const day = t.plan.days[p.day];
  const out = p.kind === 'activity' ? [day.activities[p.slot].name] : day.activities.map((a) => a.name);
  const avoid = [...(t.avoid || []).filter((name) => !out.includes(name)), ...out];
  // Written only if the same change is still waiting.
  const row = await updateTrip(id, { plan: shownPlan(t), pending: null, avoid }, (q) => q.eq('pending->>token', p.token));
  return row || editableTrip(id);
}

// "Discard change" (or "Leave" without saving): the route stays exactly as it was.
export async function discardChange(id) {
  const row = await updateTrip(id, { pending: null });
  if (!row) throw new Error(NOT_AVAILABLE);
  return row;
}

// Save as trip (F10): the draft becomes a saved trip, with its plan as edited.
export async function saveAsTrip(id) {
  const t = await editableTrip(id);
  if (t.status !== 'draft') throw new Error(NOT_AVAILABLE);
  noPending(t);
  return updateWithNoPending(id, { status: 'saved', avoid: [] }, (q) => q.eq('status', 'draft'));
}

// ---------- Flights, hotels and notes (F17, F18, F19) ----------
// The owner adds them to a saved trip, also one that has ended. Each save is explicit (the sheet's Save,
// "Save notes"), and none while a route change waits to be saved or discarded.

export const NOTES_MAX = 2000;
export const HOTEL_NAME_MAX = 80;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const LEG_FIELDS = ['from', 'to', 'date', 'time', 'arrival_time', 'flight_number'];

export function canEditDetails(t) {
  return t?.status === 'saved';
}

async function detailsTrip(id) {
  const t = await getTrip(id);
  if (!canEditDetails(t)) throw new Error(NOT_AVAILABLE);
  noPending(t);
  return t;
}

// Writes one of the owner's details (flights, hotels or notes), and nothing else.
function saveDetail(id, changes) {
  return updateWithNoPending(id, changes, (q) => q.eq('status', 'saved'));
}

// A flight leg as typed: trimmed, airport codes in capitals, empty fields left out. null when nothing was typed.
function cleanLeg(leg) {
  if (!leg) return null;
  const out = {};
  for (const k of LEG_FIELDS) {
    let v = String(leg[k] ?? '').trim();
    if (k === 'from' || k === 'to' || k === 'flight_number') v = v.toUpperCase();
    if (v) out[k] = v;
  }
  return Object.keys(out).length ? out : null;
}

// Errors by field ('outbound.date', 'return.time', …), empty when the flights may be saved.
// Each direction is optional, but a direction with anything typed in it needs its date.
export function flightErrors(flights) {
  const errors = {};
  const legs = { outbound: cleanLeg(flights?.outbound), return: cleanLeg(flights?.return) };
  for (const [dir, leg] of Object.entries(legs)) {
    if (!leg) continue;
    if (!leg.date) errors[`${dir}.date`] = `Enter the ${dir} date.`;
    else if (!ISO_DATE.test(leg.date)) errors[`${dir}.date`] = 'Enter a valid date.';
    for (const k of ['time', 'arrival_time']) if (leg[k] && !TIME.test(leg[k])) errors[`${dir}.${k}`] = 'Enter a valid time.';
    for (const k of ['from', 'to']) if (leg[k] && leg[k].length > 4) errors[`${dir}.${k}`] = 'Use the airport code, up to 4 letters.';
    if (leg.flight_number && leg.flight_number.length > 10) errors[`${dir}.flight_number`] = 'Up to 10 characters.';
  }
  if (!legs.outbound && !legs.return) errors['outbound.date'] = 'Enter the outbound date.';
  if (legs.outbound?.date && legs.return?.date && !errors['return.date'] && legs.return.date < legs.outbound.date) {
    errors['return.date'] = "Return can't be before outbound.";
  }
  return errors;
}

export function hotelErrors(hotel) {
  const errors = {};
  const name = String(hotel?.name ?? '').trim();
  const checkIn = String(hotel?.check_in ?? '');
  const checkOut = String(hotel?.check_out ?? '');
  const city = String(hotel?.city ?? '').trim();
  if (!name) errors.name = 'Enter the hotel name.';
  else if (name.length > HOTEL_NAME_MAX) errors.name = `Up to ${HOTEL_NAME_MAX} characters.`;
  if (!city) errors.city = 'Choose the city.';
  else if (city.length > HOTEL_NAME_MAX) errors.city = `Up to ${HOTEL_NAME_MAX} characters.`;
  if (!checkIn) errors.check_in = 'Enter the check-in date.';
  else if (!ISO_DATE.test(checkIn)) errors.check_in = 'Enter a valid date.';
  if (!checkOut) errors.check_out = 'Enter the check-out date.';
  else if (!ISO_DATE.test(checkOut)) errors.check_out = 'Enter a valid date.';
  if (!errors.check_in && !errors.check_out && checkOut <= checkIn) errors.check_out = 'Check-out must be after check-in.';
  return errors;
}

const invalid = (errors) => {
  if (Object.keys(errors).length) throw new Error(Object.values(errors)[0]);
};

// Save on Add flights / Edit flights. Checked here too, like the database does.
export async function saveFlights(id, flights) {
  await detailsTrip(id);
  invalid(flightErrors(flights));
  return saveDetail(id, { flights: { outbound: cleanLeg(flights.outbound), return: cleanLeg(flights.return) } });
}

export async function removeFlights(id) {
  await detailsTrip(id);
  return saveDetail(id, { flights: null });
}

// The cities of the trip's route, in route order, each once. The hotel form offers them first.
export function tripCities(t) {
  return [...new Set((t?.plan?.days || []).map((d) => d.city).filter(Boolean))];
}

// The route's other cities on the nights of a hotel (check-in up to the night before check-out), so the screen can
// say "Your route is in Kyoto on these nights.". Empty when they match, or when the hotel has no city
// (hotels added before the city field) or its nights are outside the route.
export function hotelCityMismatch(t, hotel) {
  if (!hotel?.city) return [];
  const want = hotel.city.trim().toLowerCase();
  const other = new Set();
  for (const day of t?.plan?.days || []) {
    if (!day.date || !day.city || day.date < hotel.check_in || day.date >= hotel.check_out) continue;
    if (day.city.trim().toLowerCase() !== want) other.add(day.city);
  }
  return [...other];
}

const byCheckIn = (a, b) => a.check_in.localeCompare(b.check_in) || a.check_out.localeCompare(b.check_out);

// Adds a hotel (index null) or changes the one at `index`. The list stays in check-in order.
export async function saveHotel(id, index, hotel) {
  const t = await detailsTrip(id);
  invalid(hotelErrors(hotel));
  const row = { name: hotel.name.trim(), city: hotel.city.trim(), check_in: hotel.check_in, check_out: hotel.check_out };
  const hotels = [...(t.hotels || [])];
  if (index == null) hotels.push(row);
  else if (hotels[index]) hotels[index] = row;
  else throw new Error('This hotel is not available.');
  return saveDetail(id, { hotels: hotels.sort(byCheckIn) });
}

export async function removeHotel(id, index) {
  const t = await detailsTrip(id);
  if (!t.hotels?.[index]) throw new Error('This hotel is not available.');
  const hotels = t.hotels.filter((_, i) => i !== index);
  return saveDetail(id, { hotels: hotels.length ? hotels : null });
}

// "Save notes". Empty notes are saved as null.
export async function saveNotes(id, text) {
  await detailsTrip(id);
  const notes = String(text ?? '').replace(/\s+$/, '');
  if (notes.length > NOTES_MAX) throw new Error(`Notes can be up to ${NOTES_MAX} characters.`);
  return saveDetail(id, { notes: notes.trim() ? notes : null });
}

// The Shared switch: only this field changes, so nothing else on the trip is written from an old copy.
export async function setShared(id, shared) {
  const row = await updateTrip(id, { is_shared: Boolean(shared) }, (q) => q.eq('status', 'saved'));
  if (!row) throw new Error(NOT_AVAILABLE);
  return row;
}

// ---------- Sign-in (Supabase Auth, spec/ARCHITECTURE.md 5.1) ----------
// Every function returns { ok: true } or { ok: false, reason, message }. `message` is one of the fixed texts of
// spec/PRD.md (F14): the raw Supabase error never reaches the screen.

export const MIN_PASSWORD = 8;

const AUTH_TEXT = {
  incorrect: 'Email or password is incorrect.',
  unconfirmed: 'Please confirm your email first. Check your inbox and spam folder for the link.',
  short: 'Use at least 8 characters.',
  samePassword: 'Choose a password that is different from your current one.',
  tooMany: 'Too many attempts. Please wait a few minutes and try again.',
  generic: 'Something went wrong. Please try again.',
};

function authFailure(error) {
  const code = error?.code || '';
  if (error?.status === 429 || code.startsWith('over_')) return { ok: false, reason: 'too_many', message: AUTH_TEXT.tooMany };
  if (code === 'invalid_credentials') return { ok: false, reason: 'incorrect', message: AUTH_TEXT.incorrect };
  if (code === 'email_not_confirmed') return { ok: false, reason: 'unconfirmed', message: AUTH_TEXT.unconfirmed };
  if (code === 'weak_password') return { ok: false, reason: 'short', message: AUTH_TEXT.short };
  if (code === 'same_password') return { ok: false, reason: 'same_password', message: AUTH_TEXT.samePassword };
  return { ok: false, reason: 'generic', message: AUTH_TEXT.generic };
}

// Runs a Supabase Auth call; a network failure (it throws) is shown like any other failure.
async function authCall(run) {
  try {
    const { error } = await run();
    return error ? authFailure(error) : { ok: true };
  } catch {
    return { ok: false, reason: 'generic', message: AUTH_TEXT.generic };
  }
}

// Where the links in the emails lead back to: this site, on Vercel or under `vercel dev`.
const pageURL = (page) => `${location.origin}/${page}`;

// True when this page was opened from an email link that has expired or was already used.
export function arrivedWithExpiredLink() {
  return /error_code=|error=/.test(arrivalHash);
}

export async function signIn(email, password) {
  return authCall(() => db.auth.signInWithPassword({ email, password }));
}

// With "Confirm email" on, Supabase sends the confirmation link and returns no session. For an email that already
// has an account it answers the same way and sends nothing, so the screen never reveals who is registered.
export async function signUp(email, password) {
  return authCall(() => db.auth.signUp({ email, password, options: { emailRedirectTo: pageURL('index.html') } }));
}

export async function resendConfirmation(email) {
  return authCall(() => db.auth.resend({ type: 'signup', email, options: { emailRedirectTo: pageURL('index.html') } }));
}

// Same answer for every valid email, registered or not.
export async function sendPasswordReset(email) {
  return authCall(() => db.auth.resetPasswordForEmail(email, { redirectTo: pageURL('reset-password.html') }));
}

// reset-password.html: true when the reset link opened a session that may set a new password.
export async function canSetNewPassword() {
  if (arrivedWithExpiredLink()) return false;
  return Boolean(await getSession());
}

export async function updatePassword(password) {
  return authCall(() => db.auth.updateUser({ password }));
}

// The session from the browser (supabase-js keeps and refreshes it). Waits until a link in the address,
// if any, has been turned into a session. Access to data is enforced by RLS, not by this check.
export async function getSession() {
  try {
    const { data } = await db.auth.getSession();
    return data.session;
  } catch {
    return null;
  }
}

// This device only. The session is removed locally even when the network call fails.
export async function signOut() {
  try {
    await db.auth.signOut({ scope: 'local' });
  } catch {
    // ignore
  }
}

function toSignIn() {
  location.replace(arrivedWithExpiredLink() ? 'login.html?link=expired' : 'login.html');
}

let watching = null;

// After Sign out, Back or Forward can restore a signed-in page from the browser's cache without running its
// script again. The page is hidden and checked again when it comes back, and a sign-out in another tab is
// noticed too. `onLost` runs when the session is gone.
function watchSession(onLost) {
  if (watching) return;
  watching = onLost;
  window.addEventListener('pageshow', async (e) => {
    if (!e.persisted) return;
    document.documentElement.style.visibility = 'hidden';
    if (await getSession()) document.documentElement.style.visibility = '';
    else watching();
  });
  db.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') watching();
  });
}

// Sends a visitor without a session to the sign-in page.
export async function requireOwner() {
  const session = await getSession();
  if (!session) {
    toSignIn();
    return null;
  }
  watchSession(toSignIn);
  return session;
}
