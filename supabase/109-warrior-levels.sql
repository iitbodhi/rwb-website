-- 109-warrior-levels.sql (Nov 29 2026, Bodhi): Warrior Levels (riders) and Ride Levels (events).
-- • members.warrior_level 1–4. Everyone starts at 1; admins and coordinators at 4 (and whenever they join the team).
-- • Moving up: only rides an admin/coordinator marks as attended count (event_attendance). Rides are counted from when
--   the rider reached their current level (members.level_since; null = from the start): 5 → Level 2, then 15 more →
--   Level 3, then 25 more → Level 4 (private.level_steps). Leftover rides carry on to the next step.
-- • Admins promote/demote members and coordinators; only the super admin changes admins (admin_set_level). A manual
--   change restarts the count. Every move UP notifies the rider ("You're now Warrior Level 3!") and everyone
--   ("Sayantan is now at Warrior Level 3!", kind 'level', switch "Riders moving up a Warrior Level").
-- • events.ride_level 1–4: riders can join (Going) only if warrior_level >= ride_level (rsvp_guard). The team can still
--   add anyone (event_team_set). level_contact() = the founder's WhatsApp for "Message admin to join".
-- • member_directory and event_people now return warrior_level (it's shown to every member; riders can't hide it).
-- Safe to run twice.

alter table public.members add column if not exists warrior_level smallint not null default 1;
alter table public.members add column if not exists level_since timestamptz;
do $$ begin
  alter table public.members add constraint members_warrior_level_chk check (warrior_level between 1 and 4);
exception when duplicate_object then null; end $$;

alter table public.events add column if not exists ride_level smallint not null default 1;
do $$ begin
  alter table public.events add constraint events_ride_level_chk check (ride_level between 1 and 4);
exception when duplicate_object then null; end $$;
grant insert (ride_level), update (ride_level) on public.events to authenticated;

create table if not exists public.event_attendance (
  event_id bigint not null references public.events(id) on delete cascade,
  member_id bigint not null references public.members(id) on delete cascade,
  marked_by uuid,
  marked_at timestamptz not null default now(),
  primary key (event_id, member_id)
);
create index if not exists event_attendance_member_idx on public.event_attendance(member_id);
alter table public.event_attendance enable row level security;   -- read and written only through the functions below

-- the team is Level 4 (once now, and whenever someone joins the team)
update public.members set warrior_level = 4, level_since = now()
 where role in ('coordinator','admin','superadmin') and warrior_level <> 4;

create or replace function private.members_team_level() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.role in ('coordinator','admin','superadmin') and coalesce(old.role, '') not in ('coordinator','admin','superadmin') then
    new.warrior_level := 4; new.level_since := now();
  end if;
  return new;
end $$;
drop trigger if exists members_team_level on public.members;
create trigger members_team_level before update of role on public.members
  for each row execute function private.members_team_level();

-- rides needed for the next level: [1→2, 2→3, 3→4]
create or replace function private.level_steps() returns int[] language sql immutable as $$ select array[5, 15, 25] $$;

-- "🏅 You're now Warrior Level N!" to the rider, "X is now at Warrior Level N!" to everyone
create or replace function private.level_notify(p_member bigint, p_level int, p_by uuid) returns void
language plpgsql security definer set search_path = public, private as $$
declare m members; who text;
begin
  if coalesce(current_setting('rwb.quiet', true), '') = 'on' then return; end if;
  select * into m from members where id = p_member;
  if m.id is null or m.status <> 'active' then return; end if;
  who := coalesce(private.disp_name(m.nickname, m.full_name), 'A rider');
  delete from notifications where kind = 'level' and created_at < now() - interval '7 days';
  if m.user_id is not null then
    insert into notifications (kind, title, body, url, audience, target_user, created_by)
    values ('personal', '🏅 You''re now Warrior Level ' || p_level || '!',
            'Well ridden, ' || who || '! Keep riding with RWB to reach the next level.', '#me', 'user', m.user_id, coalesce(p_by, m.user_id));
  end if;
  if (select count(*) from notifications where kind = 'level' and created_at > now() - interval '1 hour') < 20 then
    insert into notifications (kind, title, body, url, audience, created_by)
    values ('level', left('🏅 ' || who || ' is now at Warrior Level ' || p_level || '!', 120),
            'Congratulations from RWB! Ride with us to level up too.', '#members', 'all', coalesce(m.user_id, p_by));
  end if;
exception when others then return;   -- a notification problem never blocks a level change
end $$;

-- moves a rider up as long as their marked rides allow (never down)
create or replace function private.level_up(p_member bigint, p_by uuid) returns int
language plpgsql security definer set search_path = public, private as $$
declare m members; need int; got timestamptz;
begin
  loop
    select * into m from members where id = p_member;
    if m.id is null or m.warrior_level >= 4 then return coalesce(m.warrior_level, 1); end if;
    need := (private.level_steps())[m.warrior_level];
    -- the start of the need-th counted ride since this level began
    select x.starts_at into got from (
      select e.starts_at from event_attendance a join events e on e.id = a.event_id
       where a.member_id = p_member and e.status = 'live' and (m.level_since is null or e.starts_at >= m.level_since)
       order by e.starts_at, e.id limit need) x
     order by x.starts_at desc limit 1;
    if (select count(*) from (
          select 1 from event_attendance a join events e on e.id = a.event_id
           where a.member_id = p_member and e.status = 'live' and (m.level_since is null or e.starts_at >= m.level_since) limit need) c) < need then
      return m.warrior_level;
    end if;
    update members set warrior_level = m.warrior_level + 1, level_since = got + interval '1 microsecond' where id = p_member;
    perform private.level_notify(p_member, m.warrior_level + 1, p_by);
  end loop;
end $$;

-- admins: set a rider's level (only the super admin changes admins' levels)
create or replace function public.admin_set_level(p_member bigint, p_level int) returns int
language plpgsql security definer set search_path = public, private as $$
declare m members; me uuid := (select auth.uid());
begin
  if p_level not between 1 and 4 then raise exception 'Pick a level from 1 to 4'; end if;
  select * into m from members where id = p_member;
  if m.id is null then raise exception 'That member was not found'; end if;
  if m.role in ('admin','superadmin') then
    if not public.is_superadmin() then raise exception 'Only the super admin can change an admin''s Warrior Level'; end if;
  elsif not public.is_admin() then raise exception 'Only RWB admins can change Warrior Levels';
  end if;
  if p_level = m.warrior_level then return p_level; end if;
  update members set warrior_level = p_level, level_since = now() where id = p_member;
  if p_level > m.warrior_level then perform private.level_notify(p_member, p_level, me); end if;
  return p_level;
end $$;

-- the team: who was on the list and who came (going riders first, then anyone else marked)
create or replace function public.event_attendance(p_event bigint)
returns table(member_id bigint, full_name text, nickname text, avatar_url text, warrior_level smallint, going boolean, attended boolean)
language plpgsql stable security definer set search_path = public, private as $$
begin
  if not public.is_moderator() then raise exception 'Only the RWB team can do this'; end if;
  return query
    with g as (
      select m.id from event_rsvps r join members m on m.user_id = r.user_id where r.event_id = p_event and r.status = 'going'
      union select a.member_id from event_added a where a.event_id = p_event
    ), x as (select g.id, true going from g
             union select a.member_id, false from event_attendance a where a.event_id = p_event and a.member_id not in (select id from g))
    select m.id, m.full_name, m.nickname, m.avatar_url, m.warrior_level, x.going,
           exists (select 1 from event_attendance a where a.event_id = p_event and a.member_id = m.id)
    from x join members m on m.id = x.id
    order by x.going desc, m.full_name;
end $$;

-- the team: tick / untick a rider who came (after the ride has started); returns the rider's level
create or replace function public.event_attend_set(p_event bigint, p_member bigint, p_on boolean) returns int
language plpgsql security definer set search_path = public, private as $$
declare e events; me uuid := (select auth.uid());
begin
  if not public.is_moderator() then raise exception 'Only the RWB team can do this'; end if;
  select * into e from events where id = p_event;
  if e.id is null or e.status <> 'live' then raise exception 'That event is no longer available'; end if;
  if e.starts_at > now() then raise exception 'Attendance opens when the ride starts'; end if;
  if not exists (select 1 from members where id = p_member and status = 'active') then raise exception 'That member was not found'; end if;
  if p_on then
    insert into event_attendance (event_id, member_id, marked_by) values (p_event, p_member, me) on conflict do nothing;
    return private.level_up(p_member, me);
  end if;
  delete from event_attendance where event_id = p_event and member_id = p_member;
  return (select warrior_level from members where id = p_member);
end $$;

-- the team: ended rides (last 30 days) with riders going but no attendance marked yet
create or replace function public.events_need_attendance() returns setof bigint
language sql stable security definer set search_path = public as $$
  select e.id from events e
   where public.is_moderator() and e.status = 'live' and e.starts_at < now() and e.starts_at > now() - interval '30 days'
     and coalesce(e.ends_at, e.starts_at + interval '6 hours') < now()
     and not exists (select 1 from event_attendance a where a.event_id = e.id)
     and (exists (select 1 from event_rsvps r where r.event_id = e.id and r.status = 'going') or exists (select 1 from event_added a where a.event_id = e.id))
$$;

-- members: how many marked rides they have, and how many the next level needs
create or replace function public.my_level() returns json
language plpgsql stable security definer set search_path = public, private as $$
declare m members; n int; need int;
begin
  select * into m from members where user_id = (select auth.uid()) limit 1;
  if m.id is null then return null; end if;
  select count(*) into n from event_attendance a join events e on e.id = a.event_id
   where a.member_id = m.id and e.status = 'live' and (m.level_since is null or e.starts_at >= m.level_since);
  need := case when m.warrior_level < 4 then (private.level_steps())[m.warrior_level] end;
  return json_build_object('level', m.warrior_level, 'rides', n, 'need', need,
    'total', (select count(*) from event_attendance a join events e on e.id = a.event_id where a.member_id = m.id and e.status = 'live'));
end $$;

-- the founder's WhatsApp for "Message admin to join" (members only)
insert into private.config (key, value)
select 'level_contact', m.id::text from members m
 where m.full_name ilike 'sayantan sarkar%' and m.role in ('superadmin','admin','coordinator') and m.status = 'active'
 order by m.id limit 1
on conflict (key) do nothing;
create or replace function public.level_contact() returns json
language sql stable security definer set search_path = public, private as $$
  select case when public.is_member() then
    (select json_build_object('phone', m.phone, 'name', private.disp_name(m.nickname, m.full_name))
       from members m where m.id = (select value::bigint from private.config where key = 'level_contact') and m.status = 'active')
  end
$$;

-- joining an event: Warrior Level must reach the Ride Level (the team can still add anyone)
create or replace function private.rsvp_guard() returns trigger
language plpgsql security definer set search_path = public, private as $$
declare e events; me uuid := (select auth.uid()); lv int;
begin
  select * into e from events where id = new.event_id;
  if e.status <> 'live' then raise exception 'This event was cancelled'; end if;
  if new.status <> 'going' then raise exception 'Please close and reopen the RWB app to update it, then try again.'; end if;
  if not e.allow_guests then new.guests := 0; end if;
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

-- member lists now carry the level
drop function if exists public.member_directory();
create function public.member_directory()
returns table(id bigint, full_name text, nickname text, avatar_url text, bike text, vrn text, locality text, role text, phone text,
              on_app boolean, avg_kmpl numeric, vrn_verified boolean, bikes jsonb, warrior_level smallint)
language plpgsql stable security definer set search_path = public, private as $$
declare staff boolean := public.is_moderator();
begin
  if not (is_member() or private.fam_ok()) then raise exception 'Members only'; end if;
  return query
    select m.id, m.full_name, m.nickname, m.avatar_url,
           case when staff or m.user_id = auth.uid() or private.shares(m, 'bike') then m.bike end,
           case when staff or m.user_id = auth.uid() or private.shares(m, 'vrn') then m.vrn end,
           case when staff or m.user_id = auth.uid() or private.shares(m, 'locality') then m.locality end,
           m.role,
           case when staff or m.role in ('superadmin','admin','coordinator') then m.phone end,   -- the RWB team stays reachable
           m.user_id is not null,
           case when m.show_on_leaderboard and (staff or m.user_id = auth.uid() or private.shares(m, 'mileage')) then m.avg_kmpl end,
           case when staff or m.user_id = auth.uid() or private.shares(m, 'vrn') then m.vrn_verified end,
           case when staff or m.user_id = auth.uid() or private.shares(m, 'vrn') then
             (select jsonb_agg(jsonb_build_object('slot', b.slot, 'vrn', b.vrn, 'model', case when staff or m.user_id = auth.uid() or private.shares(m, 'bike') then b.model end, 'verified', b.verified) order by b.slot)
                from member_bikes b where b.member_id = m.id) end,
           m.warrior_level
    from members m where m.status = 'active'
    order by case m.role when 'superadmin' then 0 when 'admin' then 1 when 'coordinator' then 2 else 3 end, m.full_name;
end $$;
grant execute on function public.member_directory() to authenticated;

drop function if exists public.event_people(bigint);
create function public.event_people(p_event bigint)
returns table(user_id uuid, member_id bigint, full_name text, nickname text, avatar_url text, status text, guests integer,
              updated_at timestamptz, set_by_name text, on_app boolean, warrior_level smallint)
language plpgsql stable security definer set search_path = public as $$
declare mod boolean := public.is_moderator();
begin
  if not (is_member() or private.fam_ok()) then raise exception 'Members only'; end if;
  return query
    select x.user_id, x.member_id, x.full_name, x.nickname, x.avatar_url, 'going'::text, x.guests, x.updated_at,
           case when x.set_by is null then null
                when mod then coalesce((select private.disp_name(t.nickname, t.full_name) from members t where t.user_id = x.set_by limit 1), 'RWB team')
                else 'RWB team' end,
           x.on_app, x.warrior_level
    from (
      select r.user_id, m.id member_id, m.full_name, m.nickname, m.avatar_url, r.guests, r.updated_at, r.set_by, true on_app, m.warrior_level
      from event_rsvps r join members m on m.user_id = r.user_id
      where r.event_id = p_event and r.status = 'going'
      union all
      select null::uuid, m.id, m.full_name, m.nickname, m.avatar_url, a.guests, a.updated_at, a.set_by, false, m.warrior_level
      from event_added a join members m on m.id = a.member_id
      where a.event_id = p_event
    ) x order by x.updated_at;
end $$;
grant execute on function public.event_people(bigint) to authenticated;

revoke execute on function private.level_up(bigint, uuid) from public, anon, authenticated;
revoke execute on function private.level_notify(bigint, int, uuid) from public, anon, authenticated;
grant execute on function public.admin_set_level(bigint, int), public.event_attendance(bigint), public.event_attend_set(bigint, bigint, boolean),
  public.events_need_attendance(), public.my_level(), public.level_contact() to authenticated;
revoke execute on function public.admin_set_level(bigint, int), public.event_attendance(bigint), public.event_attend_set(bigint, bigint, boolean),
  public.events_need_attendance(), public.my_level(), public.level_contact() from anon;

notify pgrst, 'reload schema';
