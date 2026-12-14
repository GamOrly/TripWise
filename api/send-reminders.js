// The daily reminder run (spec/plans_backend/milestone-5.md). Private: it has no public address, and only
// Vercel's scheduler calls it (vercel.json "schedules"). To run it now: Vercel → Schedules → Run.

import { handleSchedule } from '@vercel/schedules';
import { gmailSender } from '../lib/mail.js';
import { sendDueReminders } from '../lib/reminders.js';

export const POST = handleSchedule(async () => {
  const result = await sendDueReminders(gmailSender());
  console.log('reminders:', JSON.stringify(result));
  // A failed run shows as failed in Vercel's history. The trips that failed are tried again tomorrow.
  if (result.failed) throw new Error(`${result.failed} reminders failed`);
});
