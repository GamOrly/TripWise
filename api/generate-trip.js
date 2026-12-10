// The app's only server function (spec/ARCHITECTURE.md 6). It holds the secrets; the browser never talks to
// Anthropic. Actions: generate, replace_activity, replace_day. It never writes to the `trips` table.

import { BadRequest, cacheKey, readReplacement, readTrip } from '../lib/request.js';
import { routeSchema } from '../lib/schema.js';
import { ROUTE_ANGLES, routePrompt } from '../lib/prompt.js';
import { InvalidOutput, checkRoute } from '../lib/validate.js';
import { ModelFailed, askModel } from '../lib/model.js';
import { repairRoute } from '../lib/repair.js';
import { REVIEW_VERSION, makeRouteSafe, safeReplacements } from '../lib/review.js';
import { getUser, readCache, useAiCall, writeCache } from '../lib/store.js';
import { addActivityImages, addRouteImages } from '../lib/images.js';

const MAX_BODY = 30 * 1024;

const ERRORS = {
  method_not_allowed: [405, 'Use POST.'],
  forbidden_origin: [403, 'This request is not allowed.'],
  unauthorized: [401, 'Please sign in again.'],
  bad_request: [400, 'The request is not valid.'],
  too_large: [413, 'The request is too large.'],
  daily_limit: [429, "You've reached today's limit. Please try again tomorrow."],
  model_failed: [502, "We couldn't create a route. Please try again."],
  invalid_output: [502, "We couldn't create a route. Please try again."],
  internal: [500, 'Something went wrong. Please try again.'],
};

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

const fail = (code) => json({ ok: false, error: { code, message: ERRORS[code][1] } }, ERRORS[code][0]);

class Refused extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

// The pages and this function share one address, so a request from any other site is refused.
function sameOrigin(request) {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host');
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

async function countCall(user) {
  if (!(await useAiCall(user.id))) throw new Refused('daily_limit');
}

const withDates = (routes, trip) =>
  routes.map((r) => ({ ...r, days: r.days.map((d, i) => ({ ...d, date: trip.dates[i] })) }));

// A saved answer is checked again, so it matches this request just like a new one.
function checkCached(routes, trip) {
  try {
    if (!Array.isArray(routes) || routes.length !== 3) return null;
    // With children, only routes that passed the current safety review are served.
    if (trip.youngest !== null && !routes.every((r) => r.safety_review === REVIEW_VERSION)) return null;
    const checked = routes.map((r) => checkRoute(r, trip));
    return checked.every((c) => !c.bad.length) ? checked.map((c) => c.route) : null;
  } catch {
    return null;
  }
}

async function generate(body, user) {
  const trip = readTrip(body.trip);
  const key = cacheKey(trip);

  const stored = await readCache(key);
  // Destinations are matched without regard to capitals, so the stored spelling is aligned with this request's.
  const spelled = new Map(trip.destinations.map((d) => [d.toLowerCase(), d]));
  const aligned = stored?.map?.((r) => ({
    ...r,
    days: r.days?.map((d) => ({ ...d, destination: spelled.get(String(d.destination).toLowerCase()) })),
  }));
  const cached = aligned && checkCached(aligned, trip);
  // Photos are added to every answer; the routes cache holds text only, and photos have their own.
  if (cached) return { routes: withDates(await addRouteImages(cached), trip), cached: true };

  await countCall(user);
  // The 3 routes are generated side by side, so the wait is that of one route.
  const schema = routeSchema(trip);
  const routes = await Promise.all(
    ROUTE_ANGLES.map(async (angle) => {
      const { route, bad } = await askModel({
        prompt: routePrompt(trip, angle),
        schema,
        maxTokens: 2000 + trip.days * 1000,
        check: (raw) => checkRoute(raw, trip),
      });
      const complete = bad.length ? await repairRoute(route, bad, trip) : route;
      return trip.youngest === null ? complete : makeRouteSafe(complete, trip);
    }),
  );
  await writeCache(key, trip.youngest === null ? routes : routes.map((r) => ({ ...r, safety_review: REVIEW_VERSION })));
  return { routes: withDates(await addRouteImages(routes), trip), cached: false };
}

// Replacements always go to the model: they depend on this particular plan.
async function replace(body, user, action) {
  const wanted = readReplacement(body, action);
  await countCall(user);
  const activities = await safeReplacements(wanted);
  return { activities: await addActivityImages(activities, wanted.day.city, wanted.used_images) };
}

async function handle(request) {
  if (request.method !== 'POST') return fail('method_not_allowed');
  if (!sameOrigin(request)) return fail('forbidden_origin');

  const user = await getUser(request.headers.get('authorization'));
  if (!user) return fail('unauthorized');

  if (Number(request.headers.get('content-length')) > MAX_BODY) return fail('too_large');
  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_BODY) return fail('too_large');
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return fail('bad_request');
  }

  if (body?.action === 'generate') return json({ ok: true, data: await generate(body, user) });
  if (body?.action === 'replace_activity' || body?.action === 'replace_day') {
    return json({ ok: true, data: await replace(body, user, body.action) });
  }
  return fail('bad_request');
}

export default {
  async fetch(request) {
    try {
      return await handle(request);
    } catch (error) {
      if (error instanceof BadRequest) return fail('bad_request');
      if (error instanceof Refused) return fail(error.code);
      if (error instanceof InvalidOutput) {
        console.warn('giving up:', error.problems.join('; '));
        return fail('invalid_output');
      }
      if (error instanceof ModelFailed) return fail('model_failed');
      console.error('unexpected error:', error?.message);
      return fail('internal');
    }
  },
};
