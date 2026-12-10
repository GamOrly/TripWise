// A route with a few unsuitable activities (too young a child, above the budget, a repeated place) is not thrown
// away: only those activities are asked for again, and then the whole route is checked once more.

import { replacementPrompt } from './prompt.js';
import { replacementSchema } from './schema.js';
import { InvalidOutput, checkReplacements, checkRoute } from './validate.js';
import { askModel } from './model.js';

export async function repairRoute(route, bad, trip) {
  console.warn(`replacing ${bad.length} activities:`, bad.flatMap((b) => b.problems).join('; '));
  const days = route.days.map((d) => ({ ...d, activities: [...d.activities] }));

  // One day at a time, so the same new place is not picked for two days.
  for (const index of new Set(bad.map((b) => b.day))) {
    const slots = bad.filter((b) => b.day === index).map((b) => b.slot);
    const day = days[index];
    const wanted = {
      trip,
      day: { city: day.city, activities: day.activities.map((a) => a.name) },
      prev: null,
      next: null,
      slot: slots.length === 1 ? slots[0] : null,
      forbidden: days.flatMap((d) => d.activities.map((a) => a.name)),
      count: slots.length,
    };
    const fresh = await askModel({
      prompt: replacementPrompt(wanted),
      schema: replacementSchema,
      maxTokens: 8000,
      check: (raw) => checkReplacements(raw, wanted, { matchType: false }),
    });
    slots.forEach((slot, i) => {
      const { start_time, end_time } = day.activities[slot];
      day.activities[slot] = { ...fresh[i], start_time, end_time };
    });
  }

  const checked = checkRoute({ ...route, days }, trip);
  if (checked.bad.length) throw new InvalidOutput(checked.bad.flatMap((b) => b.problems));
  return checked.route;
}
