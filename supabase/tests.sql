-- TripWise permission and input tests (backend milestone 2). Results: supabase/tests.md.
-- Run in the Supabase SQL Editor (as postgres) after schema.sql and seed.sql. Nothing is kept: every test runs in a
-- sub-transaction that is rolled back, together with a temporary user B and B's trip.
-- Columns returned: n, name, res, pass. Test 37 passes when res is "t,t,f" (booleans print as t/f).

create or replace function pg_temp.t(r text, uid uuid, pre text, q text) returns text language plpgsql as $f$
declare v text;
begin
  begin
    insert into auth.users (id, email, aud, role, instance_id)
      values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'user-b@test.invalid', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
    insert into public.trips (id, user_id, status, destinations, start_date, end_date, has_children, budget_tier, trip_type)
      values ('b0b0b0b0-0000-4000-8000-00000000000b', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'saved', '["Paris"]', '2027-03-01', '2027-03-05', false, 'mid', 'mixed');
    if pre is not null then execute pre; end if;
    perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', r)::text, true);
    execute format('set local role %I', r);
    execute q into v;
    raise exception using errcode = 'TW000', message = coalesce(v, 'NULL');
  exception
    when sqlstate 'TW000' then return 'ok: ' || sqlerrm;
    when others then return 'error ' || sqlstate;
  end;
end $f$;

with a as (select id::text as id from auth.users order by created_at limit 1),
tests(n, name, r, who, pre, q, expect) as (values
 (1,  'B lists trips: sees only own',               'authenticated','B',null,'select count(*)::text from public.trips','ok: 1'),
 (2,  'B reads A trip by id',                       'authenticated','B',null,'select count(*)::text from public.trips where id=''a1b2c3d4-0001-4000-8000-000000000001''','ok: 0'),
 (3,  'B updates A trip',                           'authenticated','B',null,'with x as (update public.trips set notes=''hacked'' where id=''a1b2c3d4-0001-4000-8000-000000000001'' returning 1) select count(*)::text from x','ok: 0'),
 (4,  'B deletes A trip',                           'authenticated','B',null,'with x as (delete from public.trips where id=''a1b2c3d4-0001-4000-8000-000000000001'' returning 1) select count(*)::text from x','ok: 0'),
 (5,  'B creates trip in A name',                   'authenticated','B',null,'with x as (insert into public.trips (user_id,destinations,start_date,end_date,has_children,budget_tier,trip_type) values (''{A}'',''["X"]'',''2027-01-01'',''2027-01-05'',false,''mid'',''mixed'') returning 1) select count(*)::text from x','error 42501'),
 (6,  'B moves own trip to A',                      'authenticated','B',null,'with x as (update public.trips set user_id=''{A}'' where id=''b0b0b0b0-0000-4000-8000-00000000000b'' returning 1) select count(*)::text from x','error 42501'),
 (7,  'B edits own trip (control)',                 'authenticated','B',null,'with x as (update public.trips set notes=''mine'' where id=''b0b0b0b0-0000-4000-8000-00000000000b'' returning 1) select count(*)::text from x','ok: 1'),
 (8,  'B creates own trip (control, user_id default)','authenticated','B',null,'with x as (insert into public.trips (destinations,start_date,end_date,has_children,budget_tier,trip_type) values (''["Rome"]'',''2027-01-01'',''2027-01-05'',false,''mid'',''mixed'') returning user_id::text) select * from x','ok: bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
 (9,  'B lists shared trips of others',             'authenticated','B',null,'select count(*)::text from public.trips where is_shared','ok: 0'),
 (10, 'A lists trips: sees own 6',                  'authenticated','A',null,'select count(*)::text from public.trips','ok: 6'),
 (11, 'A reads B trip by id',                       'authenticated','A',null,'select count(*)::text from public.trips where id=''b0b0b0b0-0000-4000-8000-00000000000b''','ok: 0'),
 (12, 'anon lists trips',                           'anon',null,null,'select count(*)::text from public.trips','error 42501'),
 (13, 'anon lists shared trips',                    'anon',null,null,'select count(*)::text from public.trips where is_shared','error 42501'),
 (14, 'anon inserts trip',                          'anon',null,null,'with x as (insert into public.trips (user_id,destinations,start_date,end_date,has_children,budget_tier,trip_type) values (''{A}'',''["X"]'',''2027-01-01'',''2027-01-05'',false,''mid'',''mixed'') returning 1) select count(*)::text from x','error 42501'),
 (15, 'anon updates trip',                          'anon',null,null,'with x as (update public.trips set is_shared=true returning 1) select count(*)::text from x','error 42501'),
 (16, 'anon deletes trip',                          'anon',null,null,'with x as (delete from public.trips returning 1) select count(*)::text from x','error 42501'),
 (17, 'anon opens shared trip by id',               'anon',null,null,'select (public.get_shared_trip(''a1b2c3d4-0004-4000-8000-000000000004'')->>''id'')','ok: a1b2c3d4-0004-4000-8000-000000000004'),
 (18, 'shared trip hides editing fields',           'anon',null,null,'select (public.get_shared_trip(''a1b2c3d4-0004-4000-8000-000000000004'') ?| array[''user_id'',''pending'',''avoid'',''routes'',''reminder_sent_at''])::text','ok: false'),
 (19, 'shared trip includes flights, hotels, notes','anon',null,null,'select (public.get_shared_trip(''a1b2c3d4-0004-4000-8000-000000000004'') ?& array[''flights'',''hotels'',''notes'',''plan''])::text','ok: true'),
 (20, 'anon opens non-shared trip',                 'anon',null,null,'select public.get_shared_trip(''a1b2c3d4-0001-4000-8000-000000000001'')::text','ok: NULL'),
 (21, 'anon opens draft',                           'anon',null,null,'select public.get_shared_trip(''a1b2c3d4-0006-4000-8000-000000000006'')::text','ok: NULL'),
 (22, 'anon opens unknown id',                      'anon',null,null,'select public.get_shared_trip(gen_random_uuid())::text','ok: NULL'),
 (23, 'unshare blocks link at once',                'anon',null,'update public.trips set is_shared=false where id=''a1b2c3d4-0004-4000-8000-000000000004''','select public.get_shared_trip(''a1b2c3d4-0004-4000-8000-000000000004'')::text','ok: NULL'),
 (24, 'B (signed in) opens shared trip of A',       'authenticated','B',null,'select (public.get_shared_trip(''a1b2c3d4-0004-4000-8000-000000000004'') is not null)::text','ok: true'),
 (25, 'A reads trips_cache',                        'authenticated','A',null,'select count(*)::text from public.trips_cache','error 42501'),
 (26, 'A reads place_images',                       'authenticated','A',null,'select count(*)::text from public.place_images','error 42501'),
 (27, 'A reads ai_usage',                           'authenticated','A',null,'select count(*)::text from public.ai_usage','error 42501'),
 (28, 'A writes place_images',                      'authenticated','A',null,'with x as (insert into public.place_images (place_key,image_url,source) values (''x'',''https://x'',''default'') returning 1) select count(*)::text from x','error 42501'),
 (29, 'A writes trips_cache',                       'authenticated','A',null,'with x as (delete from public.trips_cache returning 1) select count(*)::text from x','error 42501'),
 (30, 'A resets own AI count',                      'authenticated','A',null,'with x as (delete from public.ai_usage returning 1) select count(*)::text from x','error 42501'),
 (31, 'anon reads trips_cache',                     'anon',null,null,'select count(*)::text from public.trips_cache','error 42501'),
 (32, 'anon reads place_images',                    'anon',null,null,'select count(*)::text from public.place_images','error 42501'),
 (33, 'anon reads ai_usage',                        'anon',null,null,'select count(*)::text from public.ai_usage','error 42501'),
 (34, 'A calls use_ai_call',                        'authenticated','A',null,'select public.use_ai_call(''{A}'',50)::text','error 42501'),
 (35, 'anon calls use_ai_call',                     'anon',null,null,'select public.use_ai_call(''{A}'',50)::text','error 42501'),
 (36, 'anon calls private check function',          'anon',null,null,'select private.is_iso_date(''2027-01-01'')::text','error 42501'),
 (37, 'server: daily limit 2 -> t,t,f',             'service_role',null,null,'select concat_ws('','', public.use_ai_call(''{A}'',2), public.use_ai_call(''{A}'',2), public.use_ai_call(''{A}'',2))','ok: t,t,f'),
 (38, 'server: cache same request twice (no kids)', 'service_role',null,null,'with r as (select ''[1,2,3]''::jsonb j), x as (insert into public.trips_cache (destinations,days,month,budget_tier,trip_type,youngest_age,result) select array[''Japan''],10,7,''budget'',''nature'',null,j from r), y as (insert into public.trips_cache (destinations,days,month,budget_tier,trip_type,youngest_age,result) select array[''Japan''],10,7,''budget'',''nature'',null,j from r) select 1::text','error 23505'),
 (39, 'check: return before outbound',              'authenticated','A',null,'with x as (update public.trips set flights=''{"outbound":{"date":"2027-02-10"},"return":{"date":"2027-02-01"}}'' where id=''a1b2c3d4-0005-4000-8000-000000000005'' returning 1) select count(*)::text from x','error 23514'),
 (40, 'check: return without date',                 'authenticated','A',null,'with x as (update public.trips set flights=''{"return":{"time":"10:00"}}'' where id=''a1b2c3d4-0005-4000-8000-000000000005'' returning 1) select count(*)::text from x','error 23514'),
 (41, 'check: airport code too long',               'authenticated','A',null,'with x as (update public.trips set flights=''{"outbound":{"date":"2027-04-09","from":"TLVXX"}}'' where id=''a1b2c3d4-0005-4000-8000-000000000005'' returning 1) select count(*)::text from x','error 23514'),
 (42, 'check: time 25:00',                          'authenticated','A',null,'with x as (update public.trips set flights=''{"outbound":{"date":"2027-04-09","time":"25:00"}}'' where id=''a1b2c3d4-0005-4000-8000-000000000005'' returning 1) select count(*)::text from x','error 23514'),
 (43, 'check: flight number 11 chars',              'authenticated','A',null,'with x as (update public.trips set flights=''{"outbound":{"date":"2027-04-09","flight_number":"ABCDEFGHIJK"}}'' where id=''a1b2c3d4-0005-4000-8000-000000000005'' returning 1) select count(*)::text from x','error 23514'),
 (44, 'check: valid flights (control)',             'authenticated','A',null,'with x as (update public.trips set flights=''{"outbound":{"date":"2027-04-09","time":"07:45","arrival_time":"10:20","from":"TLV","to":"LAS","flight_number":"LY 5"},"return":{"date":"2027-04-22"}}'' where id=''a1b2c3d4-0005-4000-8000-000000000005'' returning 1) select count(*)::text from x','ok: 1'),
 (45, 'check: hotel check-out before check-in',     'authenticated','A',null,'with x as (update public.trips set hotels=''[{"name":"H","city":"Zion","check_in":"2027-04-10","check_out":"2027-04-09"}]'' where id=''a1b2c3d4-0005-4000-8000-000000000005'' returning 1) select count(*)::text from x','error 23514'),
 (46, 'check: hotel without name',                  'authenticated','A',null,'with x as (update public.trips set hotels=''[{"name":"  ","city":"Zion","check_in":"2027-04-10","check_out":"2027-04-12"}]'' where id=''a1b2c3d4-0005-4000-8000-000000000005'' returning 1) select count(*)::text from x','error 23514'),
 (47, 'check: hotel name 81 chars',                 'authenticated','A',null,'with x as (update public.trips set hotels=jsonb_build_array(jsonb_build_object(''name'',repeat(''a'',81),''city'',''Zion'',''check_in'',''2027-04-10'',''check_out'',''2027-04-12'')) where id=''a1b2c3d4-0005-4000-8000-000000000005'' returning 1) select count(*)::text from x','error 23514'),
 (48, 'check: hotel without city (old, allowed)',   'authenticated','A',null,'with x as (update public.trips set hotels=''[{"name":"Lodge","check_in":"2027-04-10","check_out":"2027-04-12"}]'' where id=''a1b2c3d4-0005-4000-8000-000000000005'' returning 1) select count(*)::text from x','ok: 1'),
 (49, 'check: notes 2,001 chars',                   'authenticated','A',null,'with x as (update public.trips set notes=repeat(''a'',2001) where id=''a1b2c3d4-0005-4000-8000-000000000005'' returning 1) select count(*)::text from x','error 23514'),
 (50, 'check: notes blank',                         'authenticated','A',null,'with x as (update public.trips set notes=''   '' where id=''a1b2c3d4-0005-4000-8000-000000000005'' returning 1) select count(*)::text from x','error 23514'),
 (51, 'check: notes 2,000 chars (control)',         'authenticated','A',null,'with x as (update public.trips set notes=repeat(''a'',2000) where id=''a1b2c3d4-0005-4000-8000-000000000005'' returning 1) select count(*)::text from x','ok: 1'),
 (52, 'check: share a draft',                       'authenticated','A',null,'with x as (update public.trips set is_shared=true where id=''a1b2c3d4-0006-4000-8000-000000000006'' returning 1) select count(*)::text from x','error 23514'),
 (53, 'check: end before start',                    'authenticated','A',null,'with x as (update public.trips set end_date=start_date where id=''a1b2c3d4-0005-4000-8000-000000000005'' returning 1) select count(*)::text from x','error 23514'),
 (54, 'check: child age 18',                        'authenticated','A',null,'with x as (update public.trips set children_ages=''[18]'' where id=''a1b2c3d4-0005-4000-8000-000000000005'' returning 1) select count(*)::text from x','error 23514'),
 (55, 'check: owner saves pending + avoid',         'authenticated','A',null,'with x as (update public.trips set pending=''{"kind":"day","day":0}'', avoid=''["Zion Riverside Walk"]'' where id=''a1b2c3d4-0005-4000-8000-000000000005'' returning 1) select count(*)::text from x','ok: 1')
)
select n, name, res, (res like expect || '%') as pass
from tests, a,
  lateral (select pg_temp.t(tests.r,
     case tests.who when 'A' then a.id::uuid when 'B' then 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid end,
     replace(tests.pre, '{A}', a.id), replace(tests.q, '{A}', a.id)) as res) t
order by n;
