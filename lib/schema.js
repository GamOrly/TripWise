// The JSON shapes the model must answer with (structured outputs). Counts, lengths and ranges are not
// supported by the schema, so lib/validate.js checks them.

import { BUDGETS } from './request.js';

export const RISK_LABELS = ['none', 'extreme_sport', 'deep_water', 'rough_terrain', 'other'];
export const ACTIVITY_TYPES = ['attraction', 'food', 'nature'];
export const STYLES = ['backpacking', 'nature', 'culture', 'city'];

const text = { type: 'string' };
const object = (properties) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const list = (items) => ({ type: 'array', items });
const oneOf = (values) => ({ type: 'string', enum: values });

const activity = object({
  name: text,
  reason: text,
  risk_label: oneOf(RISK_LABELS),
  min_age: { type: 'integer' },
  notes: text,
  price_level: oneOf(BUDGETS),
  styles: list(oneOf(STYLES)),
  type: oneOf(ACTIVITY_TYPES),
  wiki_title: { anyOf: [{ type: 'string' }, { type: 'null' }] },
  image_query: text,
});

// One route. `destination` is limited to the destinations the user chose.
export function routeSchema(trip) {
  return object({
    title: text,
    summary: text,
    highlights: list(text),
    days: list(
      object({
        day_number: { type: 'integer' },
        destination: oneOf(trip.destinations),
        city: text,
        drive_hours: { type: 'number' },
        activities: list(activity),
      }),
    ),
  });
}

export const replacementSchema = object({ activities: list(activity) });

// The safety review: the numbers of the places that do not suit the youngest child (lib/review.js).
export const reviewSchema = object({ unsuitable: list(object({ number: { type: 'integer' }, why: text })) });
