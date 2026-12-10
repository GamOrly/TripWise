// The second safety check, only for trips with children. The model that writes the routes labels min_age itself and
// is sometimes wrong, so a stronger model looks at every place again, without seeing those labels.
// If this check cannot run, nothing is shown.

import { askModel } from './model.js';
import { SYSTEM, replacementPrompt } from './prompt.js';
import { repairRoute } from './repair.js';
import { replacementSchema, reviewSchema } from './schema.js';
import { InvalidOutput, checkReplacements } from './validate.js';

// Raise this when the check changes: saved routes with an older number are then generated again.
export const REVIEW_VERSION = 1;

const ROUNDS = 3;

const REVIEWER = 'You check family trip plans for child safety. You judge each real place by what you know about it, ' +
  'especially official minimum ages, height limits and entry rules.';

// Replacing a rejected place takes the same knowledge: the faster model tends to offer more of the same.
const SAFE_PLANNER = `${SYSTEM}\nEvery place must be clearly fine for the youngest child: no age or height limit above them, ` +
  'nothing above 2,500 m, on cliffs or in gorges when they are small. When in doubt, choose an easy, ordinary place in the town ' +
  'itself: a park, a playground, a lakeside or riverside promenade, a family-friendly museum or cafe.';

function reviewPrompt(places, trip) {
  return [
    `A family is travelling in month ${trip.month} of the year. Their children's ages: ${trip.children_ages.join(', ')}.`,
    `The youngest child is ${trip.youngest}, and the whole family goes everywhere together.`,
    '',
    'Places in their plan:',
    ...places.map((p, i) => `${i + 1}. ${p.name} (${p.city})`),
    '',
    'List the number of every place that the youngest child cannot or should not visit, because:',
    '- the site or operator refuses children that young, or sets a minimum age or height they are unlikely to meet;',
    '- or it is clearly unsafe at that age: for example gorges or tunnels with steep stairs, cliff-edge walkways,',
    '  going above 2,500 m with a child under 3, long rough boat or jeep rides, adventure sports.',
    'When a place is known to have such a rule and you are unsure of the exact age, list it.',
    'Do not list ordinary parks, promenades, museums, villages, town centres, restaurants, easy walks, or mountain',
    'places below 2,500 m that families with a baby visit normally by train or cable car and without a cliff walk.',
    'If every place is fine, return an empty list.',
  ].join('\n');
}

// Returns a Map from the index of each unsuitable place to the reason.
async function findUnsuitable(places, trip) {
  return askModel({
    prompt: reviewPrompt(places, trip),
    schema: reviewSchema,
    maxTokens: 4000,
    strongSystem: REVIEWER,
    check: (raw) => {
      const list = raw?.unsuitable;
      if (!Array.isArray(list) || !list.every((u) => Number.isInteger(u?.number) && u.number >= 1 && u.number <= places.length)) {
        throw new InvalidOutput(['"unsuitable" must list numbers from the list of places']);
      }
      return new Map(list.map((u) => [u.number - 1, String(u.why).slice(0, 200)]));
    },
  });
}

const unsuitable = (name, why) => `"${name}" does not suit the youngest child: ${why}`;

// Reviews a whole route, replaces what does not pass, and reviews the replacements too.
export async function makeRouteSafe(route, trip) {
  let current = route;
  let spots = current.days.flatMap((d, day) => d.activities.map((_, slot) => ({ day, slot })));
  const removed = [];

  for (let round = 1; round <= ROUNDS; round++) {
    const places = spots.map(({ day, slot }) => ({ name: current.days[day].activities[slot].name, city: current.days[day].city }));
    const found = await findUnsuitable(places, trip);
    if (!found.size) return current;

    const bad = [...found].map(([i, why]) => ({ ...spots[i], problems: [unsuitable(places[i].name, why)] }));
    if (round === ROUNDS) throw new InvalidOutput(bad.flatMap((b) => b.problems));
    removed.push(...[...found.keys()].map((i) => places[i].name));
    current = await repairRoute(current, bad, trip, removed, SAFE_PLANNER);
    spots = bad.map(({ day, slot }) => ({ day, slot }));
  }
}

// Alternatives for one activity or a whole day: only those that pass the review are returned.
export async function safeReplacements(wanted) {
  const safe = [];
  const problems = [];
  let { forbidden } = wanted;

  for (let round = 1; round <= ROUNDS && safe.length < wanted.count; round++) {
    const request = { ...wanted, forbidden };
    const batch = await askModel({
      prompt: replacementPrompt(request),
      schema: replacementSchema,
      maxTokens: 8000,
      check: (raw) => checkReplacements(raw, request),
      // If the first offer did not pass the review, the stronger model makes the next one.
      strongSystem: round > 1 ? SAFE_PLANNER : undefined,
      think: round > 1,
    });
    if (wanted.trip.youngest === null) return batch;

    const found = await findUnsuitable(batch.map((a) => ({ name: a.name, city: wanted.day.city })), wanted.trip);
    for (const [i, why] of found) problems.push(unsuitable(batch[i].name, why));
    safe.push(...batch.filter((_, i) => !found.has(i)));
    forbidden = [...forbidden, ...batch.map((a) => a.name)];
  }

  if (safe.length < wanted.count) throw new InvalidOutput(problems);
  return safe.slice(0, wanted.count);
}
