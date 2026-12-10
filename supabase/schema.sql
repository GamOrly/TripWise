-- TripWise database schema (backend milestone 2, 10.12.2026).
-- Applied through the Supabase connector as migrations. Explained in spec/ARCHITECTURE.md 4.1 and 5.3.
--
-- Who can do what:
--   trips              owner (authenticated, user_id = auth.uid()) only. No direct access for anyone else.
--   get_shared_trip()  anyone, signed in or not: one shared trip by its id, without editing fields.
--   trips_cache, place_images, ai_usage, use_ai_call()
--                      server only (service_role, from api/generate-trip.js). No grant to the browser.

-- ---------------------------------------------------------------------------
-- Input checks (ARCHITECTURE 11.6), used as CHECK constraints on trips.
-- They live in a schema the API does not expose.
-- ---------------------------------------------------------------------------

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

-- 'YYYY-MM-DD' and a real date.
create or replace function private.is_iso_date(v text)
returns boolean language sql immutable set search_path = '' as $$
  select v ~ '^\d{4}-\d{2}-\d{2}$' and pg_catalog.pg_input_is_valid(v, 'date');
$$;

-- One flight direction: { date, time?, arrival_time?, from?, to?, flight_number? }. Empty fields are left out.
create or replace function private.valid_flight_leg(leg jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select leg is null or jsonb_typeof(leg) = 'null' or (
    jsonb_typeof(leg) = 'object'
    and not exists (
      select 1 from jsonb_object_keys(leg) k
      where k not in ('date', 'time', 'arrival_time', 'from', 'to', 'flight_number'))
    and coalesce(private.is_iso_date(leg->>'date'), false)
    and coalesce(leg->>'time' ~ '^([01]\d|2[0-3]):[0-5]\d$', true)
    and coalesce(leg->>'arrival_time' ~ '^([01]\d|2[0-3]):[0-5]\d$', true)
    and coalesce(char_length(leg->>'from') between 1 and 4 and leg->>'from' = upper(leg->>'from'), true)
    and coalesce(char_length(leg->>'to') between 1 and 4 and leg->>'to' = upper(leg->>'to'), true)
    and coalesce(char_length(leg->>'flight_number') between 1 and 10, true)
  );
$$;

-- { outbound, return }: each direction optional, return not before outbound.
create or replace function private.valid_flights(f jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select f is null or (
    jsonb_typeof(f) = 'object'
    and not exists (select 1 from jsonb_object_keys(f) k where k not in ('outbound', 'return'))
    and private.valid_flight_leg(f->'outbound')
    and private.valid_flight_leg(f->'return')
    and coalesce(f->'return'->>'date' >= f->'outbound'->>'date', true)
  );
$$;

-- [{ name, city?, check_in, check_out }]: name up to 80, city up to 80 (older hotels have none), check-out after check-in.
create or replace function private.valid_hotels(h jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select h is null or (
    jsonb_typeof(h) = 'array'
    and jsonb_array_length(h) <= 50
    and not exists (
      select 1 from jsonb_array_elements(h) x
      where not (
        jsonb_typeof(x) = 'object'
        and coalesce(char_length(btrim(x->>'name')) between 1 and 80, false)
        and coalesce(char_length(btrim(x->>'city')) between 1 and 80, x->'city' is null)
        and coalesce(private.is_iso_date(x->>'check_in'), false)
        and coalesce(private.is_iso_date(x->>'check_out'), false)
        and x->>'check_out' > x->>'check_in'
      ))
  );
$$;

-- A JSON array of short strings (destinations, avoid).
create or replace function private.is_text_array(a jsonb, max_items int, max_len int)
returns boolean language sql immutable set search_path = '' as $$
  select jsonb_typeof(a) = 'array'
    and jsonb_array_length(a) <= max_items
    and not exists (
      select 1 from jsonb_array_elements(a) x
      where jsonb_typeof(x) <> 'string' or char_length(x #>> '{}') not between 1 and max_len);
$$;

-- Children's ages: whole numbers 0–17.
create or replace function private.valid_ages(a jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select jsonb_typeof(a) = 'array'
    and jsonb_array_length(a) <= 10
    and not exists (
      select 1 from jsonb_array_elements(a) x
      where jsonb_typeof(x) <> 'number' or (x #>> '{}')::numeric not in (0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17));
$$;

revoke all on all functions in schema private from public;
grant execute on all functions in schema private to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- trips: one row per trip, owned by one user.
-- ---------------------------------------------------------------------------

create table public.trips (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  status           text not null default 'draft' check (status in ('draft', 'saved')),

  -- The create-trip form
  destinations     jsonb not null check (private.is_text_array(destinations, 10, 100) and jsonb_array_length(destinations) >= 1),
  start_date       date not null,
  end_date         date not null,
  flex_days        int  not null default 0 check (flex_days between 0 and 14),
  has_children     boolean not null,
  children_ages    jsonb not null default '[]' check (private.valid_ages(children_ages)),
  budget_tier      text not null check (budget_tier in ('budget', 'mid', 'luxury')),
  trip_type        text not null check (trip_type in ('backpacking', 'nature', 'mixed')),

  -- AI output and editing (shapes in ARCHITECTURE 4.3 and 11.2)
  routes           jsonb check (routes is null or (jsonb_typeof(routes) = 'array' and jsonb_array_length(routes) = 3)),
  selected_route   int check (selected_route between 0 and 2),
  plan             jsonb check (plan is null or jsonb_typeof(plan) = 'object'),
  pending          jsonb check (pending is null or jsonb_typeof(pending) = 'object'),
  avoid            jsonb not null default '[]' check (private.is_text_array(avoid, 500, 200)),

  -- Entered by the owner
  flights          jsonb check (private.valid_flights(flights)),
  hotels           jsonb check (private.valid_hotels(hotels)),
  notes            text check (notes is null or (char_length(notes) <= 2000 and btrim(notes) <> '')),

  -- Sharing
  is_shared        boolean not null default false,
  reminder_sent_at timestamptz,  -- for the reminder after the MVP (n8n)
  created_at       timestamptz not null default now(),

  check (end_date > start_date),
  check (has_children = (jsonb_array_length(children_ages) > 0)),
  check (not is_shared or status = 'saved'),
  check (plan is null or selected_route is not null)
);

create index trips_user_id_idx on public.trips (user_id, start_date);

alter table public.trips enable row level security;

-- The owner, and only the owner. (select auth.uid()) is evaluated once per query.
create policy "trips: owner reads"   on public.trips for select to authenticated
  using (user_id = (select auth.uid()));
create policy "trips: owner inserts" on public.trips for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "trips: owner updates" on public.trips for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "trips: owner deletes" on public.trips for delete to authenticated
  using (user_id = (select auth.uid()));

-- No policy for anon: a viewer reads a shared trip only through get_shared_trip().
revoke all on public.trips from anon, authenticated;
grant select, insert, update, delete on public.trips to authenticated;

-- One shared trip by its id, for the viewer link (signed in or not). A trip that is not shared, or does not
-- exist, returns null. There is no way to list shared trips. Editing fields are left out.
create or replace function public.get_shared_trip(trip_id uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(t) - 'user_id' - 'pending' - 'avoid' - 'routes' - 'reminder_sent_at'
  from public.trips t
  where t.id = trip_id and t.is_shared and t.status = 'saved';
$$;

revoke all on function public.get_shared_trip(uuid) from public;
grant execute on function public.get_shared_trip(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Server-only tables: RLS on, no policy, no grant to the browser.
-- ---------------------------------------------------------------------------

-- The 3 routes for a request. "The same request" (roadmap decision 7): same destinations, days, budget,
-- trip type, youngest child's age (null = no children) and month.
create table public.trips_cache (
  id            bigint generated always as identity primary key,
  destinations  text[] not null check (cardinality(destinations) between 1 and 10),
  days          int  not null check (days between 2 and 90),
  month         int  not null check (month between 1 and 12),
  budget_tier   text not null check (budget_tier in ('budget', 'mid', 'luxury')),
  trip_type     text not null check (trip_type in ('backpacking', 'nature', 'mixed')),
  youngest_age  int check (youngest_age between 0 and 17),
  result        jsonb not null check (jsonb_typeof(result) = 'array' and jsonb_array_length(result) = 3),
  created_at    timestamptz not null default now(),
  constraint trips_cache_request_key
    unique nulls not distinct (destinations, days, month, budget_tier, trip_type, youngest_age)
);

-- One photo per place ("place name, city"), found once and reused.
create table public.place_images (
  place_key   text primary key check (char_length(place_key) between 1 and 300),
  image_url   text not null check (char_length(image_url) between 1 and 2000),
  source      text not null check (source in ('wikipedia', 'commons', 'default')),
  credit      text check (char_length(credit) <= 500),
  created_at  timestamptz not null default now()
);

-- AI calls per user per day (UTC), for AI_DAILY_LIMIT. Cache hits are not counted.
create table public.ai_usage (
  user_id  uuid not null references auth.users(id) on delete cascade,
  day      date not null default current_date,
  count    int  not null default 0 check (count >= 0),
  primary key (user_id, day)
);

alter table public.trips_cache  enable row level security;
alter table public.place_images enable row level security;
alter table public.ai_usage     enable row level security;

revoke all on public.trips_cache, public.place_images, public.ai_usage from anon, authenticated;
grant select, insert, update, delete on public.trips_cache, public.place_images, public.ai_usage to service_role;

-- Counts one AI call for the user, in one step. Returns false (and counts nothing) when today's limit is reached.
create or replace function public.use_ai_call(p_user uuid, p_limit int)
returns boolean
language plpgsql security invoker set search_path = '' as $$
begin
  if p_limit is null or p_limit < 1 then
    return false;
  end if;
  insert into public.ai_usage as u (user_id, day, count)
  values (p_user, current_date, 1)
  on conflict (user_id, day) do update set count = u.count + 1
    where u.count < p_limit;
  return found;
end;
$$;

revoke all on function public.use_ai_call(uuid, int) from public, anon, authenticated;
grant execute on function public.use_ai_call(uuid, int) to service_role;
