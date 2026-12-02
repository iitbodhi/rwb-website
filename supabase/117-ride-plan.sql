-- 117-ride-plan.sql — Group ride plan (Android Auto Part 3, Dec 2026)
--
-- The ride lead (an admin or coordinator) sets where an RWB event ride goes and its stops once:
--   events.ride_plan = {dest:{name,lat,lng,place_id?,addr?}, stops:[{name,lat,lng,place_id?,addr?}…≤8}], by, at}
-- written only through event_ride_plan(p_event, p_plan) (p_plan null removes it); a trigger keeps every other write
-- (the event form, the website sync) from changing it. Members and RWB FAM read it with the event (events_read).
-- track_car:
--   view → 'ride' = {id, title, plan} of the live event I'm sharing on, else one I'm Going to (from 3 h before the
--          start to 3 h after the end): the bike screen opens on "RWB ride: <place>" → Start.
--   nav  → args.n = how many places the trip routes to (stops + the end, 1–10). Google bills every destination
--          (Navigation Request, India 7,000 free a month), so the monthly and daily caps count n, not trips.
-- Safe to run twice.

alter table public.events add column if not exists ride_plan jsonb;

create or replace function private.events_plan_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('rwb.ride_plan', true), '') <> 'on' then
    if tg_op = 'INSERT' then new.ride_plan := null; else new.ride_plan := old.ride_plan; end if;
  end if;
  return new;
end $$;
drop trigger if exists events_plan_guard on public.events;
create trigger events_plan_guard before insert or update on public.events for each row execute function private.events_plan_guard();

-- one place of a plan, checked and tidied (null = not a place)
create or replace function private.plan_pt(p jsonb) returns jsonb
language plpgsql immutable set search_path = public as $$
declare la float8; ln float8; nm text;
begin
  if p is null or jsonb_typeof(p) <> 'object' then return null; end if;
  begin la := (p->>'lat')::float8; ln := (p->>'lng')::float8; exception when others then return null; end;
  if la is null or ln is null or la not between -90 and 90 or ln not between -180 and 180 or (la = 0 and ln = 0) then return null; end if;
  nm := left(btrim(regexp_replace(coalesce(p->>'name', ''), '\s+', ' ', 'g')), 80);
  return jsonb_strip_nulls(jsonb_build_object('name', coalesce(nullif(nm, ''), 'Stop'),
    'lat', round(la::numeric, 6), 'lng', round(ln::numeric, 6),
    'place_id', nullif(left(btrim(coalesce(p->>'place_id', '')), 300), ''),
    'addr', nullif(left(btrim(regexp_replace(coalesce(p->>'addr', ''), '\s+', ' ', 'g')), 120), '')));
end $$;

create or replace function public.event_ride_plan(p_event bigint, p_plan jsonb) returns jsonb
language plpgsql security definer set search_path = public, private as $$
declare d jsonb; s jsonb := '[]'::jsonb; x jsonb; y jsonb; plan jsonb; who text;
begin
  if not (select is_moderator()) then raise exception 'Only the RWB team can set a ride plan'; end if;
  if not exists (select 1 from events where id = p_event) then raise exception 'That event is no longer there'; end if;
  if p_plan is not null and jsonb_typeof(p_plan) = 'object' then
    d := private.plan_pt(p_plan->'dest');
    if d is null then raise exception 'Pick where the ride goes'; end if;
    if jsonb_typeof(p_plan->'stops') = 'array' then
      if jsonb_array_length(p_plan->'stops') > 8 then raise exception 'Up to 8 stops'; end if;
      for x in select value from jsonb_array_elements(p_plan->'stops') loop
        y := private.plan_pt(x);
        if y is null then raise exception 'One of the stops has no place'; end if;
        s := s || jsonb_build_array(y);
      end loop;
    end if;
    select private.first_name(full_name) into who from members where user_id = (select auth.uid());
    plan := jsonb_build_object('dest', d, 'stops', s, 'by', coalesce(who, 'RWB team'), 'at', now());
  end if;
  perform set_config('rwb.ride_plan', 'on', true);
  update events set ride_plan = plan where id = p_event;
  perform set_config('rwb.ride_plan', '', true);
  return plan;
end $$;
revoke all on function public.event_ride_plan(bigint, jsonb) from public, anon;
grant execute on function public.event_ride_plan(bigint, jsonb) to authenticated;

-- the car's only door (file 114), now with the ride plan and stop-counting caps
create or replace function public.track_car(p_key text, p_op text, p_args jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, private as $$
declare ck private.car_keys; m members; v jsonb; fam boolean; u timestamptz; tok text; a jsonb := coalesce(p_args, '{}'::jsonb);
        rider bigint; my_ev bigint;
begin
  if length(coalesce(p_key, '')) < 40 then return jsonb_build_object('error', 'signin'); end if;
  select * into ck from private.car_keys where hash = private.car_hash(p_key);
  if ck.hash is null then return jsonb_build_object('error', 'signin'); end if;
  if ck.used_at < now() - interval '1 hour' then update private.car_keys set used_at = now() where hash = ck.hash; end if;
  -- act as the key's owner for this call only (auth.uid() reads these)
  perform set_config('request.jwt.claim.sub', ck.user_id::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', ck.user_id, 'role', 'authenticated')::text, true);
  select * into m from members where user_id = ck.user_id and status = 'active';
  fam := m.id is null;
  if fam and not private.fam_ok() then return jsonb_build_object('error', 'signin'); end if;

  if p_op = 'start' then
    if fam then return jsonb_build_object('error', 'members'); end if;
    u := public.track_start((a->>'lat')::float8, (a->>'lng')::float8, (a->>'acc')::real,
                            coalesce((a->>'hours')::int, 4), nullif(a->>'event', '')::bigint, null);
    tok := public.track_token();
    return jsonb_build_object('until', floor(extract(epoch from u) * 1000), 'key', tok);
  elsif p_op = 'stop' then
    if not fam then perform public.track_stop(); end if;
    return jsonb_build_object('ok', true);
  elsif p_op = 'nav' then
    -- n = how many places Google routes to in this trip (stops + the end): Google bills each one (file 117)
    declare d date := (now() at time zone 'Asia/Kolkata')::date; mine int; month_n int;
            k int := least(greatest(coalesce(nullif(a->>'n', '')::int, 1), 1), 10);
            cap_m int := coalesce((select nullif(value, '')::int from private.config where key = 'car_nav_month'), 6000);
            cap_r int := coalesce((select nullif(value, '')::int from private.config where key = 'car_nav_rider'), 25);
    begin
      if coalesce((select value from private.config where key = 'car_nav'), 'on') = 'off' then return jsonb_build_object('ok', false, 'why', 'off'); end if;
      select coalesce(sum(n), 0) into month_n from private.car_nav_log where day >= date_trunc('month', d)::date;
      select coalesce(n, 0) into mine from private.car_nav_log where day = d and user_id = ck.user_id;
      if month_n + k > cap_m then return jsonb_build_object('ok', false, 'why', 'month'); end if;
      if coalesce(mine, 0) + k > cap_r then return jsonb_build_object('ok', false, 'why', 'rider'); end if;
      insert into private.car_nav_log (day, user_id, n) values (d, ck.user_id, k)
      on conflict (day, user_id) do update set n = private.car_nav_log.n + k;
      delete from private.car_nav_log where day < d - 70;
      return jsonb_build_object('ok', true, 'left', cap_m - month_n - k);
    end;
  elsif p_op <> 'view' then
    return jsonb_build_object('error', 'op');
  end if;

  v := public.track_view();
  -- the RWB ride plan for the car's Start card (file 117): the live event I'm sharing on, else one I'm Going to
  -- (RWB FAM: the event their rider is sharing on)
  rider := case when fam then (select f.member_id from fam_members f where f.user_id = ck.user_id) else m.id end;
  select l.event_id into my_ev from track_live l where l.member_id = rider and l.until > now();
  return jsonb_build_object(
    'ride', (select jsonb_build_object('id', e.id, 'title', e.title, 'plan', e.ride_plan) from events e
             where e.ride_plan is not null and e.status = 'live'
               and now() between e.starts_at - interval '3 hours' and coalesce(e.ends_at, e.starts_at + interval '12 hours') + interval '3 hours'
               and (e.id = my_ev or (not fam and exists (select 1 from event_rsvps r where r.event_id = e.id and r.user_id = ck.user_id and r.status = 'going')))
             order by coalesce(e.id = my_ev, false) desc, e.starts_at limit 1),
    'now', floor(extract(epoch from now())),
    'fam', fam,
    'me', case when fam then null else private.first_name(m.full_name) end,
    'nav', coalesce((select value from private.config where key = 'car_nav'), 'on') <> 'off',
    -- [id, first name, lat, lng, km/h now (null for FAM), seconds since moving, event title, me, mine (FAM's rider), ride km, phone (team only)]
    'r', coalesce((select jsonb_agg(jsonb_build_array(
            (x->>'id')::bigint, private.first_name(x->>'name'),
            round((x->>'lat')::numeric, 5), round((x->>'lng')::numeric, 5),
            case when fam then null else round(coalesce((x->>'spd')::numeric, 0) * 3.6) end,
            greatest(0, floor(extract(epoch from now() - coalesce((x->>'moved_at')::timestamptz, (x->>'at')::timestamptz)))),
            x->>'event', coalesce((x->>'me')::boolean, false), coalesce((x->>'mine')::boolean, false),
            (x->>'ride_km')::numeric, x->>'phone'))
          from jsonb_array_elements(v->'riders') x), '[]'::jsonb),
    'my', (select jsonb_build_object('until', floor(extract(epoch from l.until) * 1000)) from track_live l where l.member_id = m.id and l.until > now()),
    'sos', coalesce((select jsonb_agg(jsonb_build_array((s->>'id')::bigint, private.first_name(s->>'name'),
            round((s->>'lat')::numeric, 5), round((s->>'lng')::numeric, 5), floor(extract(epoch from (s->>'at')::timestamptz)), coalesce((s->>'me')::boolean, false), s->>'phone'))
          from jsonb_array_elements(v->'sos') s), '[]'::jsonb));
exception when others then
  return jsonb_build_object('error', 'fail', 'msg', left(sqlerrm, 120));
end $$;
grant execute on function public.track_car(text, text, jsonb) to anon, authenticated;

notify pgrst, 'reload schema';
