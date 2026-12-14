// Supabase from the server: who is asking, the daily limit, and the routes and photos caches.
// SUPABASE_SERVICE_ROLE_KEY exists only in Vercel's environment variables.

import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '../js/config.js';

const url = () => process.env.SUPABASE_URL || SUPABASE_URL;
const TIMEOUT_MS = 10_000;

// The signed-in user behind the request's token, or null.
export async function getUser(authorization) {
  if (!/^Bearer \S+$/.test(authorization || '')) return null;
  const res = await fetch(`${url()}/auth/v1/user`, {
    headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: authorization },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) return null;
  const user = await res.json();
  return user?.id ? user : null;
}

async function rest(path, { method = 'GET', body, headers = {} } = {}) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error('SUPABASE_SERVICE_ROLE_KEY is missing');
  const res = await fetch(`${url()}/rest/v1/${path}`, {
    method,
    headers: { apikey: key, 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`database request failed: ${res.status}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

// Counts one AI call. False when today's limit is already reached.
export async function useAiCall(userId) {
  const limit = Number.parseInt(process.env.AI_DAILY_LIMIT, 10) || 50;
  return (await rest('rpc/use_ai_call', { method: 'POST', body: { p_user: userId, p_limit: limit } })) === true;
}

// A Postgres text[] written as a filter value: {"a","b"}.
const textArray = (items) => `{${items.map((s) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`).join(',')}}`;

// The cached routes for exactly this request, or null. A cache problem never stops a trip from being created.
export async function readCache(key) {
  try {
    const query = new URLSearchParams({
      select: 'result',
      destinations: `eq.${textArray(key.destinations)}`,
      days: `eq.${key.days}`,
      month: `eq.${key.month}`,
      budget_tier: `eq.${key.budget_tier}`,
      trip_type: `eq.${key.trip_type}`,
      youngest_age: key.youngest_age === null ? 'is.null' : `eq.${key.youngest_age}`,
    });
    const rows = await rest(`trips_cache?${query}`);
    return rows?.[0]?.result ?? null;
  } catch (error) {
    console.warn('cache read failed:', error.message);
    return null;
  }
}

// The saved photos for these places: Map key -> row. A database problem only means searching again.
export async function readImages(keys) {
  try {
    const found = new Map();
    // In groups, so the address of the request stays short.
    for (let i = 0; i < keys.length; i += 30) {
      const list = textArray(keys.slice(i, i + 30)).slice(1, -1);
      const query = new URLSearchParams({ select: 'place_key,image_url,source,credit', place_key: `in.(${list})` });
      for (const row of (await rest(`place_images?${query}`)) ?? []) found.set(row.place_key, row);
    }
    return found;
  } catch (error) {
    console.warn('image cache read failed:', error.message);
    return new Map();
  }
}

export async function writeImages(rows) {
  if (!rows.length) return;
  try {
    await rest('place_images?on_conflict=place_key', {
      method: 'POST',
      body: rows,
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    });
  } catch (error) {
    console.warn('image cache write failed:', error.message);
  }
}

export async function writeCache(key, routes) {
  try {
    await rest('trips_cache?on_conflict=destinations,days,month,budget_tier,trip_type,youngest_age', {
      method: 'POST',
      body: { ...key, result: routes },
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    });
  } catch (error) {
    console.warn('cache write failed:', error.message);
  }
}

// ---------- Reminders (lib/reminders.js) ----------

// Saved trips that had no reminder yet and are not over.
export async function tripsAwaitingReminder(today) {
  const query = new URLSearchParams({
    select: 'id,user_id,start_date,flights',
    status: 'eq.saved',
    reminder_sent_at: 'is.null',
    end_date: `gte.${today}`,
    order: 'start_date',
    limit: '1000',
  });
  return (await rest(`trips?${query}`)) ?? [];
}

// Marks the reminder as sent. False when another run got there first. Only this column changes.
export async function claimReminder(id) {
  const rows = await rest(`trips?id=eq.${id}&reminder_sent_at=is.null&select=id`, {
    method: 'PATCH',
    body: { reminder_sent_at: new Date().toISOString() },
    headers: { Prefer: 'return=representation' },
  });
  return rows?.length === 1;
}

export async function releaseReminder(id) {
  await rest(`trips?id=eq.${id}`, { method: 'PATCH', body: { reminder_sent_at: null }, headers: { Prefer: 'return=minimal' } });
}

// The owner's confirmed email address, or null. Needs the service_role key.
export async function adminUserEmail(userId) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error('SUPABASE_SERVICE_ROLE_KEY is missing');
  const res = await fetch(`${url()}/auth/v1/admin/users/${userId}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`user lookup failed: ${res.status}`);
  const user = await res.json();
  return user?.email_confirmed_at ? user.email : null;
}
