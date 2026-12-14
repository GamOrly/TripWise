// Sends the reminder from the owner's Gmail. GMAIL_USER and GMAIL_APP_PASSWORD exist only in Vercel.
// The message is the same for everyone and holds nothing that a user typed.

import nodemailer from 'nodemailer';

const SITE = 'https://tripwise-pi-tan.vercel.app';
const TEXT = `Your trip is coming up. This is a good time to check that your documents and gear are ready.

Open TripWise: ${SITE}
`;

export function gmailSender() {
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD?.replace(/\s/g, ''); // Google shows it in groups of four.
  if (!user || !pass) throw new Error('GMAIL_USER or GMAIL_APP_PASSWORD is missing');
  const transport = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: { user, pass },
    connectionTimeout: 10_000,
    socketTimeout: 15_000,
  });
  return (to) =>
    transport.sendMail({ from: { name: 'TripWise', address: user }, to, subject: 'Your trip is coming up', text: TEXT });
}
