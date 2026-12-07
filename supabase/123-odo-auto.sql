-- 123: Auto odometer (Dec 7 2026, Bodhi): riders shouldn't have to type the odometer all the time. The km a rider
-- rides while sharing on Track are added to their last odometer reading, so Home, My Ride, the fuel gauge and the next
-- service move by themselves; the rider can still update it to the bike's real number (that becomes the new start).
-- * private.odo_track: Track km per rider per hour (kept ~400 days), filled by a trigger on track_stats (Track itself
--   doesn't change). Started from track_days (one row at noon India time per day) when this file first runs.
-- * members.odo_at: when the rider last typed the odometer (set by trigger), so km ridden after it count.
-- * public.my_odo_auto(): the rider's latest MAIN-bike reading (Update odometer, services, main-bike fill-ups; same
--   order as the app's latestOdo: newest date, then highest km) and the Track km ridden since it was taken:
--   {km, d, auto, since}. A reading typed on its own day counts from the moment it was saved; a back-dated one from
--   the next day. Only the rider's own numbers; one small row (no egress worry). Boards keep using real readings.
-- Safe to run twice.

alter table public.members add column if not exists odo_at timestamptz;

create or replace function private.members_odo_at() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.odo_km is distinct from old.odo_km or new.odo_date is distinct from old.odo_date then new.odo_at := now(); end if;
  return new;
end $$;
drop trigger if exists members_odo_at on public.members;
create trigger members_odo_at before update of odo_km, odo_date on public.members for each row execute function private.members_odo_at();
revoke execute on function private.members_odo_at() from public, anon, authenticated;

create table if not exists private.odo_track (
  member_id bigint not null references public.members(id) on delete cascade,
  hr        timestamptz not null,
  km        numeric(9,2) not null default 0,
  primary key (member_id, hr)
);
revoke all on private.odo_track from public, anon, authenticated;

-- first run only: the Track km already counted day by day (since 25 Nov 2026)
do $$ begin
  if not exists (select 1 from private.odo_track) then
    insert into private.odo_track (member_id, hr, km)
    select d.member_id,
           case when d.day >= (now() at time zone 'Asia/Kolkata')::date then date_trunc('hour', now()) - interval '1 hour'
                else (d.day + time '12:00') at time zone 'Asia/Kolkata' end,
           d.km
    from public.track_days d where d.km > 0
    on conflict do nothing;
  end if;
end $$;

create or replace function private.odo_track_add() returns trigger
language plpgsql security definer set search_path = public as $$
declare dk numeric := greatest(new.km - coalesce(case when tg_op = 'UPDATE' then old.km end, 0), 0);
begin
  if dk > 0 then
    insert into private.odo_track (member_id, hr, km) values (new.member_id, date_trunc('hour', now()), dk)
    on conflict (member_id, hr) do update set km = private.odo_track.km + excluded.km;
    if random() < 0.002 then delete from private.odo_track where hr < now() - interval '400 days'; end if;
  end if;
  return new;
exception when others then
  return new;   -- the odometer log must never stop Track
end $$;
drop trigger if exists odo_track_add on public.track_stats;
create trigger odo_track_add after insert or update of km on public.track_stats for each row execute function private.odo_track_add();
revoke execute on function private.odo_track_add() from public, anon, authenticated;

create or replace function public.my_odo_auto() returns json
language plpgsql stable security definer set search_path = public as $$
declare me public.members; b record; since timestamptz; k numeric;
begin
  select * into me from members m where m.user_id = (select auth.uid()) limit 1;
  if me.id is null or not public.is_member() then return null; end if;
  select r.km, r.d, r.c into b from (
      select s.odometer_km km, s.service_date d, s.created_at c from service_records s where s.user_id = me.user_id and s.odometer_km > 0
      union all
      select f.odometer_km, f.fill_date, f.created_at from fuel_logs f where f.user_id = me.user_id and coalesce(f.bike_slot, 1) = 1 and f.odometer_km > 0
      union all
      select me.odo_km, me.odo_date, me.odo_at where me.odo_km > 0 and me.odo_date is not null
    ) r order by r.d desc, r.km desc limit 1;
  if b.km is null then return null; end if;
  since := case when b.c is not null and (b.c at time zone 'Asia/Kolkata')::date = b.d then b.c
                else (b.d + 1)::timestamp at time zone 'Asia/Kolkata' end;
  select coalesce(sum(t.km), 0) into k from private.odo_track t where t.member_id = me.id and t.hr + interval '30 minutes' > since;
  return json_build_object('km', b.km, 'd', b.d, 'auto', round(k)::int, 'since', since);
end $$;
revoke execute on function public.my_odo_auto() from public, anon;
grant execute on function public.my_odo_auto() to authenticated;

notify pgrst, 'reload schema';
