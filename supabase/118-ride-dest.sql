-- 118-ride-dest.sql — Ride to an RWB event: one destination, no stops (Bodhi, 2 Dec 2026)
--
-- events.ride_plan is now {dest:{name,lat,lng,place_id?,addr?}, link?, by, at}:
--   link = the event's map link the place was read from (the app saves it by itself when a team member opens an event
--          that has a map link but no plan, and again when the link changes), so every event with a map link gets
--          directions in the RWB app and on the bike screen without anyone setting it up.
-- Stops are gone: event_ride_plan ignores them and existing plans lose them. track_car (file 117) passes the plan on
-- as it is; trips now always count 1 destination.
-- Safe to run twice.

create or replace function public.event_ride_plan(p_event bigint, p_plan jsonb) returns jsonb
language plpgsql security definer set search_path = public, private as $$
declare d jsonb; plan jsonb; who text; lk text;
begin
  if not (select is_moderator()) then raise exception 'Only the RWB team can set where the ride goes'; end if;
  if not exists (select 1 from events where id = p_event) then raise exception 'That event is no longer there'; end if;
  if p_plan is not null and jsonb_typeof(p_plan) = 'object' then
    d := private.plan_pt(p_plan->'dest');
    if d is null then raise exception 'Pick where the ride goes'; end if;
    lk := nullif(left(btrim(coalesce(p_plan->>'link', '')), 500), '');
    select private.first_name(full_name) into who from members where user_id = (select auth.uid());
    plan := jsonb_strip_nulls(jsonb_build_object('dest', d, 'link', lk, 'by', coalesce(who, 'RWB team'), 'at', now()));
  end if;
  perform set_config('rwb.ride_plan', 'on', true);
  update events set ride_plan = plan where id = p_event;
  perform set_config('rwb.ride_plan', '', true);
  return plan;
end $$;
revoke all on function public.event_ride_plan(bigint, jsonb) from public, anon;
grant execute on function public.event_ride_plan(bigint, jsonb) to authenticated;

-- plans saved with stops before: keep the destination only
do $$ begin
  perform set_config('rwb.ride_plan', 'on', true);
  update public.events set ride_plan = ride_plan - 'stops' where ride_plan ? 'stops';
  perform set_config('rwb.ride_plan', '', true);
end $$;

notify pgrst, 'reload schema';
