-- 111-fuel-k-event-claim.sql (Dec 1 2026, Bodhi)
-- 1) Mileage: k (km per litre the dash's DTE uses) is learnt only from Full tank + DTE fill-ups with 3+ L above the empty
--    level. Near empty a few DTE km over a fraction of a litre gave silly k values (Bodhi's 1 Dec fill: DTE 8 with 0.6 L
--    above empty → k 13 → his last two readings showed 42.9 and 30.7 km/l instead of 38.6 and 37.6). Same rule as
--    tanks() in app/js/app.js (KLEARN_L): keep both the same.
-- 2) Events: riders the team added before they were on the app (event_added) were moved to the Going list when they
--    signed in by a trigger running as the rider, so rsvp_guard's Ride Level / slots checks blocked it and the error was
--    swallowed (Indranil, Sheeth e Netarhat, Ride Level 3). The claim now skips those checks (the team already chose
--    them) and keeps "Added by". Riders already stuck are moved now.
-- Safe to run twice.

create or replace function private.fuel_readings(p_user uuid, p_slot int default 1)
returns table(end_d date, dist numeric, used numeric, exact boolean)
language plpgsql stable security definer set search_path = public as $$
declare m record; model text; vk text; ronin boolean; size numeric; empty numeric; av numeric; kk numeric;
begin
  select * into m from members where user_id = p_user limit 1;
  if p_slot = 1 then model := m.bike; vk := coalesce(private.vrn_key(m.vrn), 'main');
  else select b.model, coalesce(private.vrn_key(b.vrn), 'slot' || p_slot) into model, vk from member_bikes b where b.member_id = m.id and b.slot = p_slot; end if;
  ronin := private.is_ronin(model);
  size := case when ronin then 14 else nullif(m.tanks ->> vk, '')::numeric end;
  empty := case when ronin then 2 else 0 end;
  select sum(p.dist) / nullif(sum(p.used), 0) into av from private.fuel_pass(p_user, p_slot, false, 40, 40) p;
  av := coalesce(av, 40);
  if size is not null then
    select percentile_cont(0.5) within group (order by x.k) into kk
      from (select f.range_km / (size - f.litres - empty) k from fuel_logs f
             where f.user_id = p_user and f.bike_slot = p_slot and f.full_tank and f.range_km > 0 and size - f.litres - empty >= 3
               and (p_slot = 1 or f.bike_vrn is null or private.vrn_key(f.bike_vrn) = vk)) x
     where x.k between 10 and 90;
  end if;
  kk := least(90, greatest(10, coalesce(kk, av)));
  return query select * from private.fuel_pass(p_user, p_slot, true, kk, av);
end $$;
revoke execute on function private.fuel_readings(uuid, int) from public, anon, authenticated;

create or replace function private.rsvp_guard()
returns trigger language plpgsql security definer set search_path = public, private as $$
declare e events; me uuid := (select auth.uid()); lv int; claim boolean := coalesce(current_setting('rwb.rsvp_claim', true), '') = 'on';
begin
  select * into e from events where id = new.event_id;
  if e.status <> 'live' then raise exception 'This event was cancelled'; end if;
  if new.status <> 'going' then raise exception 'Please close and reopen the RWB app to update it, then try again.'; end if;
  if not e.allow_guests then new.guests := 0; end if;
  if claim then new.updated_at := coalesce(new.updated_at, now()); return new; end if;   /* added by the team before the rider was on the app */
  if new.user_id = me then new.set_by := null; end if;
  if tg_op = 'UPDATE' and new.set_by is distinct from old.set_by and new.set_by is not null and not public.is_moderator() then new.set_by := old.set_by; end if;
  if tg_op = 'INSERT' and new.user_id = me and not public.is_moderator() and coalesce(e.ride_level, 1) > 1 then
    select warrior_level into lv from members where user_id = me limit 1;
    if coalesce(lv, 1) < e.ride_level then
      raise exception 'This is a Ride Level % ride and you''re Warrior Level %. Message the admin to join.', e.ride_level, coalesce(lv, 1);
    end if;
  end if;
  if e.capacity is not null and new.user_id = me and not public.is_moderator()
     and (tg_op = 'INSERT' or new.guests > old.guests)
     and private.event_heads(new.event_id, new.user_id) + 1 + new.guests > e.capacity then
    raise exception '%', case when tg_op = 'INSERT' then 'Sorry, this event is full.' else 'No slot left for a guest.' end;
  end if;
  new.updated_at := now();
  return new;
end $$;

create or replace function private.event_added_claim()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.user_id is not null and old.user_id is null then
    begin
      perform set_config('rwb.rsvp_quiet', 'on', true);
      perform set_config('rwb.rsvp_claim', 'on', true);
      insert into event_rsvps (event_id, user_id, status, guests, set_by, updated_at)
      select a.event_id, new.user_id, 'going', a.guests, a.set_by, a.updated_at
      from event_added a join events e on e.id = a.event_id
      where a.member_id = new.id and e.status = 'live'
      on conflict (event_id, user_id) do nothing;
      delete from event_added where member_id = new.id;
      perform set_config('rwb.rsvp_claim', '', true);
      perform set_config('rwb.rsvp_quiet', '', true);
    exception when others then
      perform set_config('rwb.rsvp_claim', '', true);
      perform set_config('rwb.rsvp_quiet', '', true);
      raise warning 'event_added_claim for member %: %', new.id, sqlerrm;
    end;
  end if;
  return new;
end $$;

-- riders who joined the app while their team-added place was stuck
do $$ begin
  perform set_config('rwb.rsvp_quiet', 'on', true);
  perform set_config('rwb.rsvp_claim', 'on', true);
  insert into event_rsvps (event_id, user_id, status, guests, set_by, updated_at)
  select a.event_id, m.user_id, 'going', a.guests, a.set_by, a.updated_at
  from event_added a join members m on m.id = a.member_id join events e on e.id = a.event_id
  where m.user_id is not null and e.status = 'live'
  on conflict (event_id, user_id) do nothing;
  delete from event_added a using members m where m.id = a.member_id and m.user_id is not null;
  perform set_config('rwb.rsvp_claim', '', true);
  perform set_config('rwb.rsvp_quiet', '', true);
end $$;

-- recalculate everyone's mileage with the new k rule
do $$ declare u uuid; begin
  for u in select distinct user_id from fuel_logs where user_id is not null loop
    perform private.kmpl_refresh(u);
  end loop;
end $$;

notify pgrst, 'reload schema';
