-- 121-ride-route.sql (3 Dec 2026, Bodhi): the RWB team picks the ROUTE of an event ride, not only where it goes.
--
-- events.ride_plan = {dest, link?, route?, by, at}; route = {via:[{lat,lng,h?}…1–3], text, m, s, poly?, from?:{name,lat,lng}}
--   via  = points on the picked road (h = the riding direction there, 0–359) that every rider's directions pass through
--          (no stop, no "arrived"), so everyone rides the team's road whatever their start point;
--   text = "NH16" style words, m/s = km and time from the start point the team used, poly = the line (simplified,
--          Google's encoding) for the maps, from = that start point.
-- Only admins/coordinators write it (event_ride_plan, is_moderator, as before). Google bills each place a trip routes
-- through (Navigation Request), so a trip with 2 via points counts 3 in track_car's 'nav' caps (args.n, file 117).
-- Safe to run twice.

create or replace function private.plan_route(r jsonb) returns jsonb
language plpgsql immutable set search_path = public, private as $$
declare v jsonb := '[]'::jsonb; x jsonb; p jsonb; h int; fr jsonb;
begin
  if r is null or jsonb_typeof(r) <> 'object' or jsonb_typeof(r->'via') <> 'array' then return null; end if;
  if jsonb_array_length(r->'via') < 1 or jsonb_array_length(r->'via') > 3 then return null; end if;
  for x in select value from jsonb_array_elements(r->'via') loop
    p := private.plan_pt(x || jsonb_build_object('name', 'On the RWB route'));
    if p is null then return null; end if;
    begin h := round((x->>'h')::numeric)::int; exception when others then h := null; end;
    v := v || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('lat', p->'lat', 'lng', p->'lng',
      'h', case when h between 0 and 359 then h end)));
  end loop;
  fr := private.plan_pt(r->'from');
  return jsonb_strip_nulls(jsonb_build_object('via', v,
    'text', nullif(left(btrim(regexp_replace(coalesce(r->>'text', ''), '\s+', ' ', 'g')), 100), ''),
    'm', case when (r->>'m') ~ '^\d{1,7}(\.\d+)?$' then round((r->>'m')::numeric) end,
    's', case when (r->>'s') ~ '^\d{1,7}(\.\d+)?$' then round((r->>'s')::numeric) end,
    'poly', case when length(coalesce(r->>'poly', '')) between 4 and 6000 then r->>'poly' end,
    'from', case when fr is not null then jsonb_build_object('name', fr->'name', 'lat', fr->'lat', 'lng', fr->'lng') end));
end $$;

create or replace function public.event_ride_plan(p_event bigint, p_plan jsonb) returns jsonb
language plpgsql security definer set search_path = public, private as $$
declare d jsonb; plan jsonb; who text; lk text; rt jsonb;
begin
  if not (select is_moderator()) then raise exception 'Only the RWB team can set where the ride goes'; end if;
  if not exists (select 1 from events where id = p_event) then raise exception 'That event is no longer there'; end if;
  if p_plan is not null and jsonb_typeof(p_plan) = 'object' then
    d := private.plan_pt(p_plan->'dest');
    if d is null then raise exception 'Pick where the ride goes'; end if;
    lk := nullif(left(btrim(coalesce(p_plan->>'link', '')), 500), '');
    if p_plan ? 'route' and p_plan->'route' <> 'null'::jsonb then
      rt := private.plan_route(p_plan->'route');
      if rt is null then raise exception 'That route could not be saved. Pick it again'; end if;
    end if;
    select private.first_name(full_name) into who from members where user_id = (select auth.uid());
    plan := jsonb_strip_nulls(jsonb_build_object('dest', d, 'link', lk, 'route', rt, 'by', coalesce(who, 'RWB team'), 'at', now()));
  end if;
  perform set_config('rwb.ride_plan', 'on', true);
  update events set ride_plan = plan where id = p_event;
  perform set_config('rwb.ride_plan', '', true);
  return plan;
end $$;
revoke all on function public.event_ride_plan(bigint, jsonb) from public, anon;
grant execute on function public.event_ride_plan(bigint, jsonb) to authenticated;

notify pgrst, 'reload schema';
