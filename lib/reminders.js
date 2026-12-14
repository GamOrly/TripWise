// The reminder before a trip (ARCHITECTURE 7.3): which trips are due, and sending each one exactly once.
// Runs on the server only, with the service_role key.

import { adminUserEmail, claimReminder, releaseReminder, tripsAwaitingReminder } from './store.js';

export const DAYS_BEFORE = 7;
const MAX_PER_RUN = 50; // Gmail allows about 500 a day, and sign-up mails use it too.

// Today's date as people in Israel see it, 'YYYY-MM-DD'.
export const todayInIsrael = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(now);

const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

// The outbound flight's date, or the trip's first day when no flight was added.
// Due from 7 days before, also when a daily run was missed or the trip was saved late.
export function isDue(trip, today) {
  const date = trip.flights?.outbound?.date || trip.start_date;
  return date >= today && date <= addDays(today, DAYS_BEFORE);
}

export async function sendDueReminders(send, today = todayInIsrael()) {
  const due = (await tripsAwaitingReminder(today)).filter((t) => isDue(t, today)).slice(0, MAX_PER_RUN);
  const result = { due: due.length, sent: 0, failed: 0, skipped: 0 };
  for (const trip of due) {
    try {
      const email = await adminUserEmail(trip.user_id);
      // Marked before sending, so two runs at once never send the same reminder twice.
      if (!email || !(await claimReminder(trip.id))) {
        result.skipped++;
        continue;
      }
      try {
        await send(email);
        result.sent++;
      } catch (error) {
        await releaseReminder(trip.id); // Tried again on the next run.
        throw error;
      }
    } catch (error) {
      result.failed++;
      console.warn('reminder failed for trip', trip.id, error.code || error.message);
    }
  }
  return result;
}
