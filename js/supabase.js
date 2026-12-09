// The one Supabase client of the app. Only js/data.js imports it: screens never talk to Supabase directly.
// supabase-js is pinned to an exact version on jsDelivr (no build step). See spec/ARCHITECTURE.md 5.1.

import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config.js';

// The address as it arrived, before supabase-js reads the tokens (or the error) out of it and clears it.
// Tells a fresh link from the email ("#...type=recovery", "#error_code=otp_expired") apart from a plain visit.
export const arrivalHash = location.hash;

export const db = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    // 'implicit': a confirmation or reset link also works on another device or browser than the one that asked for it.
    flowType: 'implicit',
    detectSessionInUrl: true,
    persistSession: true,
    autoRefreshToken: true,
  },
});
