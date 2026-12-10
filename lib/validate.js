// Checks the model's answer against everything the user asked for. Nothing with a problem is ever shown:
// a few unsuitable activities are replaced one by one (lib/repair.js), and anything bigger is asked for again.

import { BUDGETS } from './request.js';
import { ACTIVITY_TYPES, RISK_LABELS, STYLES } from './schema.js';
import { ACTIVITIES_PER_DAY } from './prompt.js';

const SLOTS = [['09:00', '11:00'], ['11:30', '13:00'], ['14:00', '17:00']];

export class InvalidOutput extends Error {
  constructor(problems) {
    super('invalid output');
    this.problems = problems.slice(0, 10);
  }
}

// Longer text than the screens expect is shortened at a word, not rejected.
function clip(value, max) {
  const s = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  return `${cut.slice(0, cut.lastIndexOf(' ') > max / 2 ? cut.lastIndexOf(' ') : cut.length)}…`;
}

// "The Louvre Museum" and "louvre museum" are the same place.
export const placeKey = (name) =>
  String(name)
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/^the /, '');

// One activity: returns { activity, problems }.
function checkActivity(a, trip) {
  const problems = [];
  const name = clip(a?.name, 100);
  const reason = clip(a?.reason, 300);
  if (!name) problems.push('an activity has no name');
  // A question mark means the model wrote its deliberation instead of a place name.
  else if (name.includes('?')) problems.push(`"${name}" is not a place name`);
  if (!reason) problems.push(`"${name}" has no reason`);
  if (!RISK_LABELS.includes(a?.risk_label)) problems.push(`"${name}" has no valid risk_label`);
  if (!Number.isInteger(a?.min_age) || a.min_age < 0 || a.min_age > 18) problems.push(`"${name}" has no valid min_age`);
  else if (trip.youngest !== null && a.min_age > trip.youngest) {
    problems.push(`"${name}" needs age ${a.min_age}, but the youngest child is ${trip.youngest}`);
  }
  if (!BUDGETS.includes(a?.price_level)) problems.push(`"${name}" has no valid price_level`);
  else if (BUDGETS.indexOf(a.price_level) > BUDGETS.indexOf(trip.budget_tier)) {
    problems.push(`"${name}" is "${a.price_level}", above the "${trip.budget_tier}" budget`);
  }
  const notes = clip(a?.notes, 300);
  return {
    problems,
    activity: {
      name,
      reason,
      risk_label: a?.risk_label,
      min_age: a?.min_age,
      ...(notes ? { notes } : {}),
      price_level: a?.price_level,
      styles: Array.isArray(a?.styles) ? a.styles.filter((s) => STYLES.includes(s)) : [],
      type: ACTIVITY_TYPES.includes(a?.type) ? a.type : 'attraction',
      wiki_title: clip(a?.wiki_title, 200) || null,
      image_query: clip(a?.image_query, 100) || name,
    },
  };
}

// For a nature or backpacking trip, more than half of the activities must be of that kind.
function checkTripType(activities, trip) {
  if (trip.trip_type === 'mixed') return [];
  const fitting = activities.filter((a) => a.styles.includes(trip.trip_type)).length;
  return fitting * 2 > activities.length
    ? []
    : [`only ${fitting} of ${activities.length} activities suit a ${trip.trip_type} trip; most of them must`];
}

// A generated route, in the shape the screens use (spec/ARCHITECTURE.md 4.3), without dates.
// Returns { route, bad }: `bad` lists single activities that do not suit the request and must be replaced.
// Throws when the route itself is wrong, or when too much of it would need replacing.
export function checkRoute(raw, trip) {
  const problems = [];
  const bad = [];
  const rawDays = Array.isArray(raw?.days) ? raw.days : [];
  if (rawDays.length !== trip.days) problems.push(`the route has ${rawDays.length} days, it must have exactly ${trip.days}`);

  const seen = new Set();
  const days = rawDays.map((d, i) => {
    const n = i + 1;
    if (d?.day_number !== n) problems.push(`day_number must run from 1 to ${trip.days} without gaps`);
    if (!trip.destinations.includes(d?.destination)) problems.push(`day ${n} is not in one of the chosen destinations`);
    const city = clip(d?.city, 80);
    if (!city) problems.push(`day ${n} has no city`);
    const drive = d?.drive_hours;
    if (typeof drive !== 'number' || drive < 0) problems.push(`day ${n} has no valid drive_hours`);
    else if (drive > trip.max_drive_hours) problems.push(`day ${n} has ${drive} driving hours, the limit is ${trip.max_drive_hours}`);

    const rawActivities = Array.isArray(d?.activities) ? d.activities : [];
    if (rawActivities.length !== ACTIVITIES_PER_DAY) problems.push(`day ${n} must have exactly ${ACTIVITIES_PER_DAY} activities`);
    const activities = rawActivities.slice(0, ACTIVITIES_PER_DAY).map((a, slot) => {
      const checked = checkActivity(a, trip);
      const key = placeKey(checked.activity.name);
      if (seen.has(key)) checked.problems.push(`"${checked.activity.name}" appears more than once`);
      seen.add(key);
      if (checked.problems.length) bad.push({ day: i, slot, problems: checked.problems });
      return { ...checked.activity, start_time: SLOTS[slot][0], end_time: SLOTS[slot][1] };
    });
    return { day_number: n, destination: d?.destination, city, drive_hours: drive, activities };
  });

  for (const destination of trip.destinations) {
    if (!days.some((d) => d.destination === destination)) problems.push(`no day is in ${destination}`);
  }
  problems.push(...checkTripType(days.flatMap((d) => d.activities), trip));

  const title = clip(raw?.title, 60);
  const summary = clip(raw?.summary, 250);
  const highlights = (Array.isArray(raw?.highlights) ? raw.highlights : []).map((h) => clip(h, 80)).filter(Boolean).slice(0, 2);
  if (!title || !summary || !highlights.length) problems.push('title, summary and highlights are required');

  const total = days.length * ACTIVITIES_PER_DAY;
  if (problems.length || bad.length > Math.max(3, total / 4)) {
    throw new InvalidOutput([...new Set([...problems, ...bad.flatMap((b) => b.problems)])]);
  }
  return { route: { title, summary, highlights, cities: [...new Set(days.map((d) => d.city))], days }, bad };
}

// Replacements: the model is asked for a few extra, and only those that pass every check are kept.
// `matchType` is off when single activities are replaced inside a route that is checked as a whole afterwards.
export function checkReplacements(raw, { trip, forbidden, count }, { matchType = true } = {}) {
  const taken = new Set(forbidden.map(placeKey));
  const rejected = [];
  const good = [];
  for (const a of Array.isArray(raw?.activities) ? raw.activities : []) {
    const { activity, problems } = checkActivity(a, trip);
    const key = placeKey(activity.name);
    if (problems.length) rejected.push(...problems);
    else if (taken.has(key)) rejected.push(`"${activity.name}" is on the list of places not to suggest`);
    else good.push(activity);
    taken.add(key);
  }
  // Those that suit the trip type come first.
  const fits = (a) => trip.trip_type === 'mixed' || a.styles.includes(trip.trip_type);
  const chosen = [...good.filter(fits), ...good.filter((a) => !fits(a))].slice(0, count);
  if (chosen.length < count) throw new InvalidOutput([`only ${chosen.length} of the ${count} activities needed were usable`, ...rejected]);
  const typeProblems = matchType ? checkTripType(chosen, trip) : [];
  if (typeProblems.length) throw new InvalidOutput(typeProblems);
  return chosen;
}
