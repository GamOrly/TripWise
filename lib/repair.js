// A route with a few unsuitable activities (too young a child, above the budget, a repeated place) is not thrown
// away: only those activities are asked for again, and then the whole route is checked once more.

import { replacementPrompt } from './prompt.js';
import { replacementSchema } from './schema.js';
import { InvalidOutput, checkReplacements, checkRoute } from './validate.js';
import { askModel } from './model.js';

const rejectedNote = (spots) =>
  `\n\nThese were rejected, so do not suggest anything of the same kind (give each new place only its own real name):\n- ${spots.flatMap((s) => s.problems).join('\n- ')}`;

// `removed` names places already taken out of this route, so they are not suggested again.
export async function repairRoute(route, bad, trip, removed = [], strongSystem) {
  console.warn(`replacing ${bad.length} activities:`, bad.flatMap((b) => b.problems).join('; '));
  const days = route.days.map((d) => ({ ...d, activities: [...d.activities] }));

  // One request per city, all at once: places in different cities cannot collide.
  const forbidden = [...removed, ...days.flatMap((d) => d.activities.map((a) => a.name))];
  const byCity = Map.groupBy(bad, (b) => days[b.day].city);
  await Promise.all(
    [...byCity].map(async ([city, spots]) => {
      const first = days[spots[0].day];
      const wanted = {
        trip,
        day: { city, activities: first.activities.map((a) => a.name) },
        prev: null,
        next: null,
        slot: spots.length === 1 ? spots[0].slot : null,
        forbidden,
        count: spots.length,
      };
      const fresh = await askModel({
        prompt: replacementPrompt(wanted) + rejectedNote(spots),
        schema: replacementSchema,
        maxTokens: 8000,
        strongSystem,
        think: Boolean(strongSystem),
        check: (raw) => checkReplacements(raw, wanted, { matchType: false }),
      });
      spots.forEach(({ day, slot }, i) => {
        const { start_time, end_time } = days[day].activities[slot];
        days[day].activities[slot] = { ...fresh[i], start_time, end_time };
      });
    }),
  );

  const checked = checkRoute({ ...route, days }, trip);
  if (checked.bad.length) throw new InvalidOutput(checked.bad.flatMap((b) => b.problems));
  return checked.route;
}
