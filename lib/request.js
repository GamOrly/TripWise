// Checks what the browser sent, and computes in code everything the model must not guess:
// the number of days, the dates, the month, the youngest child and the driving limit.

export const BUDGETS = ['budget', 'mid', 'luxury'];
export const TRIP_TYPES = ['backpacking', 'nature', 'mixed'];
export const MAX_DESTINATIONS = 2;
export const MAX_DAYS = 30;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

export class BadRequest extends Error {}

const need = (ok) => {
  if (!ok) throw new BadRequest();
};

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const oneLine = (v) => String(v).replace(/\s+/g, ' ').trim();

function parseDate(iso) {
  need(typeof iso === 'string' && ISO_DATE.test(iso));
  const date = new Date(`${iso}T00:00:00Z`);
  need(!Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === iso);
  return date;
}

// The trip form, checked (spec/ARCHITECTURE.md 3.1).
export function readTrip(input) {
  need(isObject(input));
  const { destinations, start_date, end_date, flex_days = 0, has_children, children_ages = [], budget_tier, trip_type } = input;

  need(Array.isArray(destinations) && destinations.length >= 1 && destinations.length <= MAX_DESTINATIONS);
  const places = destinations.map((d) => {
    need(typeof d === 'string');
    const name = oneLine(d);
    need(name.length >= 1 && name.length <= 80);
    return name;
  });
  need(new Set(places.map((p) => p.toLowerCase())).size === places.length);

  const start = parseDate(start_date);
  const days = Math.round((parseDate(end_date) - start) / DAY_MS) + 1;
  need(days >= 2 && days <= MAX_DAYS);

  need(Number.isInteger(flex_days) && flex_days >= 0 && flex_days <= 14);
  need(typeof has_children === 'boolean' && Array.isArray(children_ages) && children_ages.length <= 10);
  need(has_children === children_ages.length > 0);
  need(children_ages.every((a) => Number.isInteger(a) && a >= 0 && a <= 17));
  need(BUDGETS.includes(budget_tier) && TRIP_TYPES.includes(trip_type));

  const youngest = has_children ? Math.min(...children_ages) : null;
  return {
    destinations: places,
    dates: Array.from({ length: days }, (_, i) => new Date(start.getTime() + i * DAY_MS).toISOString().slice(0, 10)),
    days,
    month: start.getUTCMonth() + 1,
    flex_days,
    children_ages,
    youngest,
    max_drive_hours: youngest !== null && youngest < 6 ? 3 : 4,
    budget_tier,
    trip_type,
  };
}

// What makes two requests "the same" for the cache (roadmap decision 7). Every one of these must match.
export function cacheKey(trip) {
  return {
    destinations: trip.destinations.map((d) => d.toLowerCase()).sort(),
    days: trip.days,
    month: trip.month,
    budget_tier: trip.budget_tier,
    trip_type: trip.trip_type,
    youngest_age: trip.youngest,
  };
}

function readName(v) {
  need(typeof v === 'string');
  const name = oneLine(v);
  need(name.length >= 1 && name.length <= 200);
  return name;
}

// One day of the plan as context: its city and the names of its activities.
function readDay(day) {
  need(isObject(day) && Array.isArray(day.activities) && day.activities.length <= 6);
  need(day.city == null || (typeof day.city === 'string' && day.city.length <= 80));
  return { city: day.city ? oneLine(day.city) : '', activities: day.activities.map((a) => readName(a?.name)) };
}

// replace_activity and replace_day: the day being changed, its neighbours (locked context), and `avoid`.
export function readReplacement(body, action) {
  const trip = readTrip(body.trip);
  const day = readDay(body.day);
  need(day.activities.length >= 1);
  const prev = body.prev_day == null ? null : readDay(body.prev_day);
  const next = body.next_day == null ? null : readDay(body.next_day);
  const avoid = body.avoid ?? [];
  need(Array.isArray(avoid) && avoid.length <= 500);

  const used = body.used_images ?? [];
  need(Array.isArray(used) && used.length <= 200);
  need(used.every((u) => typeof u === 'string' && u.length <= 300));

  // The city comes from the plan; a day without one falls back to the first destination.
  if (!day.city) day.city = trip.destinations[0];

  let slot = null;
  if (action === 'replace_activity') {
    slot = body.activity_index ?? null;
    need(slot === null || (Number.isInteger(slot) && slot >= 0 && slot < day.activities.length));
  }
  return {
    trip,
    day,
    prev,
    next,
    slot,
    used_images: used,
    forbidden: [...avoid.map(readName), ...day.activities, ...(prev?.activities ?? []), ...(next?.activities ?? [])],
    // Edit Activity offers 3 to choose from; Replace whole day needs one per activity of the day.
    count: action === 'replace_activity' ? 3 : day.activities.length,
  };
}
