-- 131: Expenses with people who aren't on the RWB app (28 Dec 2026, Bodhi)
-- 1. private.event_payees: a money id (uid) per event for (a) RWB members the team added before they're on the app and
--    (b) guests: people who aren't in RWB at all, added to one event by name (admins/coordinators: event_guest_add/_remove).
--    event_people returns it as pay_id; the app uses it exactly like a rider's id in splits, bills and payments.
-- 2. When such a member signs in to the app, their expenses move to their own account (members_payee_claim).
-- 3. paid_by no longer has to be an app account (foreign key dropped). Deleting an account still deletes the bills that
--    person paid, as before, now through private.expenses_left on auth.users (file 132 changes that rule).
-- Safe to run twice.

create table if not exists private.event_payees (
  uid uuid primary key default gen_random_uuid(),
  event_id bigint not null references public.events(id) on delete cascade,
  member_id bigint references public.members(id) on delete cascade,   -- null = a guest who isn't in RWB
  name text check (name is null or length(name) between 2 and 40),
  going boolean not null default true,                                -- guests: still on the Going list
  added_by uuid, created_at timestamptz not null default now(),
  check ((member_id is null) <> (name is null)),
  unique (event_id, member_id)
);
create index if not exists event_payees_event on private.event_payees (event_id);
create index if not exists event_payees_member on private.event_payees (member_id);
alter table private.event_payees enable row level security;
revoke all on private.event_payees from anon, authenticated;

create or replace function private.added_payee() returns trigger
language plpgsql security definer set search_path = public, private as $$
begin
  insert into private.event_payees (event_id, member_id, added_by) values (new.event_id, new.member_id, new.set_by) on conflict do nothing;
  return new;
end $$;
drop trigger if exists added_payee on public.event_added;
create trigger added_payee after insert on public.event_added for each row execute function private.added_payee();
insert into private.event_payees (event_id, member_id, added_by) select event_id, member_id, set_by from public.event_added on conflict do nothing;

create or replace function private.expense_guard() returns trigger
language plpgsql security definer set search_path = public, private as $$
declare total bigint; n int; sum_w numeric; max_w numeric; bad int; me uuid := auth.uid(); who uuid; money boolean;
begin
  if coalesce(current_setting('rwb.exp_move', true), '') = 'on' then return new; end if;
  if tg_op = 'INSERT' then
    perform pg_advisory_xact_lock(130, new.event_id::int);
    if new.ref is not null and exists (select 1 from event_expenses where ref = new.ref) then raise exception 'expense_ref_saved'; end if;
    new.created_by := me; new.created_at := now(); new.changed_at := now(); new.changed_by := null; new.deleted_at := null; new.deleted_by := null;
  else
    new.created_by := old.created_by; new.created_at := old.created_at; new.event_id := old.event_id; new.kind := old.kind; new.ref := old.ref;
    if (new.deleted_at is null) <> (old.deleted_at is null) then      -- deleting or bringing back changes nothing else
      who := case when new.deleted_at is null then null else me end;
      new := old; new.deleted_at := case when old.deleted_at is null then now() end; new.deleted_by := who; new.changed_at := now();
      return new;
    end if;
    new.deleted_at := old.deleted_at; new.deleted_by := old.deleted_by;
    if old.deleted_at is not null then raise exception 'This expense was deleted'; end if;
    money := new.amount <> old.amount or new.paid_by <> old.paid_by or new.split <> old.split or new.payers is distinct from old.payers;
    new.changed_at := case when money then now() else old.changed_at end; new.changed_by := me;
  end if;

  total := round(new.amount * 100);
  if jsonb_typeof(new.split) is distinct from 'array' or jsonb_array_length(new.split) = 0 then raise exception 'Pick at least one person to split with'; end if;
  if new.payers = 'null'::jsonb then new.payers := null; end if;
  if new.how = 'null'::jsonb then new.how := null; end if;
  select count(*), sum((s->>'w')::numeric), max((s->>'w')::numeric),
         count(*) filter (where s->>'u' is null or s->>'w' is null or (s->>'w')::numeric < 1 or (s->>'w')::numeric % 1 <> 0)
    into n, sum_w, max_w, bad from jsonb_array_elements(new.split) s;
  if n > 200 then raise exception 'Too many people in one expense'; end if;
  if bad > 0 or n <> (select count(distinct s->>'u') from jsonb_array_elements(new.split) s) then raise exception 'Please check who shares this cost'; end if;
  if sum_w <> total and (new.how is not null or max_w > 5) then raise exception 'The shares don''t add up to the amount'; end if;

  if new.payers is not null then
    if jsonb_typeof(new.payers) <> 'array' or jsonb_array_length(new.payers) not between 1 and 50 then raise exception 'Please check who paid'; end if;
    select count(*), sum((s->>'a')::numeric), count(*) filter (where s->>'u' is null or s->>'a' is null or (s->>'a')::numeric < 1 or (s->>'a')::numeric % 1 <> 0)
      into n, sum_w, bad from jsonb_array_elements(new.payers) s;
    if bad > 0 or n <> (select count(distinct s->>'u') from jsonb_array_elements(new.payers) s) then raise exception 'Please check who paid'; end if;
    if sum_w <> total then raise exception 'What each person paid doesn''t add up to the amount'; end if;
    if not new.payers @> jsonb_build_array(jsonb_build_object('u', new.paid_by::text)) then raise exception 'Please check who paid'; end if;
  end if;

  if new.kind = 'settlement' then
    if jsonb_array_length(new.split) <> 1 or new.payers is not null then raise exception 'A payment is from one person to one person'; end if;
    who := (new.split->0->>'u')::uuid;
    if who = new.paid_by then raise exception 'Pick two different people'; end if;
    if me is distinct from who and me is distinct from new.paid_by and not public.is_moderator() then
      raise exception 'Only the two people in a payment or the RWB team can record it'; end if;
    if tg_op = 'INSERT' and exists (select 1 from event_expenses x where x.event_id = new.event_id and x.kind = 'settlement' and x.deleted_at is null
        and x.paid_by = new.paid_by and x.split->0->>'u' = who::text and x.amount = new.amount and x.created_at > now() - interval '2 minutes') then
      raise exception 'This payment was already recorded a moment ago'; end if;
  end if;

  -- everyone in it must be going, or already part of this event's expenses (so someone who left the list can still settle)
  for who in select new.paid_by union select (s->>'u')::uuid from jsonb_array_elements(new.split) s
             union select (s->>'u')::uuid from jsonb_array_elements(coalesce(new.payers, '[]'::jsonb)) s loop
    if not exists (select 1 from event_rsvps where event_id = new.event_id and user_id = who) and not private.in_expenses(new.event_id, who)
       and not exists (select 1 from private.event_payees where event_id = new.event_id and uid = who) then
      raise exception 'Everyone in an expense must be on the Going list'; end if;
  end loop;
  return new;
end $$;

-- one id becomes another everywhere in the expenses
create or replace function private.expenses_swap(p_old uuid, p_new uuid) returns void
language plpgsql security definer set search_path = public, private as $$
begin
  perform set_config('rwb.exp_move', 'on', true);
  update event_expenses x set
    paid_by = case when paid_by = p_old then p_new else paid_by end,
    created_by = case when created_by = p_old then p_new else created_by end,
    split = replace(split::text, p_old::text, p_new::text)::jsonb,
    payers = replace(payers::text, p_old::text, p_new::text)::jsonb,
    how = replace(how::text, p_old::text, p_new::text)::jsonb
  where paid_by = p_old or created_by = p_old or split::text like '%' || p_old || '%' or payers::text like '%' || p_old || '%';
  perform set_config('rwb.exp_move', '', true);
exception when others then
  perform set_config('rwb.exp_move', '', true);
  raise warning 'expenses_swap % -> %: %', p_old, p_new, sqlerrm;   -- never block signing in
end $$;
create or replace function private.expenses_move() returns trigger
language plpgsql security definer set search_path = public, private as $$
begin perform private.expenses_swap(new.old_uid, new.new_uid); return new; end $$;

-- a member the team had added signs in to the app: their expenses become their own
create or replace function private.payee_claim() returns trigger
language plpgsql security definer set search_path = public, private as $$
declare p uuid;
begin
  if new.user_id is not null and old.user_id is null then
    for p in select uid from private.event_payees where member_id = new.id loop
      perform private.expenses_swap(p, new.user_id);
      if not exists (select 1 from event_expenses where paid_by = p or split::text like '%' || p || '%' or payers::text like '%' || p || '%') then
        delete from private.event_payees where uid = p; end if;
    end loop;
  end if;
  return new;
end $$;
drop trigger if exists members_payee_claim on public.members;
create trigger members_payee_claim after update of user_id on public.members for each row execute function private.payee_claim();

-- paid_by can be someone without an app account
alter table public.event_expenses drop constraint if exists event_expenses_paid_by_fkey;
create or replace function private.expenses_left() returns trigger
language plpgsql security definer set search_path = public, private as $$
begin
  delete from event_expenses where paid_by = old.id;
  return old;
exception when others then raise warning 'expenses_left %: %', old.id, sqlerrm; return old;   -- never block deleting an account
end $$;
drop trigger if exists rwb_expenses_left on auth.users;
create trigger rwb_expenses_left before delete on auth.users for each row execute function private.expenses_left();

-- the team: a guest who isn't in RWB, on one event
create or replace function public.event_guest_add(p_event bigint, p_name text) returns uuid
language plpgsql security definer set search_path = public, private as $$
declare nm text := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'); r private.event_payees; me uuid := (select auth.uid());
begin
  if not public.is_moderator() then raise exception 'Only the RWB team can do this'; end if;
  if not exists (select 1 from events where id = p_event and status = 'live') then raise exception 'That event is no longer available'; end if;
  if length(nm) not between 2 and 40 or nm ~ '[0-9@/:<>]' then raise exception 'Type just their name (2 to 40 letters)'; end if;
  perform pg_advisory_xact_lock(131, p_event::int);
  select * into r from private.event_payees where event_id = p_event and member_id is null and lower(name) = lower(nm);
  if r.uid is not null and r.going then raise exception '% is already on the list. Add a surname to tell them apart.', nm; end if;
  if r.uid is not null then update private.event_payees set going = true where uid = r.uid; return r.uid; end if;
  if (select count(*) from private.event_payees where event_id = p_event and member_id is null) >= 50 then raise exception 'That''s the most guests one event can have'; end if;
  insert into private.event_payees (event_id, name, added_by) values (p_event, nm, me) returning * into r;
  return r.uid;
end $$;
create or replace function public.event_guest_remove(p_event bigint, p_uid uuid) returns void
language plpgsql security definer set search_path = public, private as $$
begin
  if not public.is_moderator() then raise exception 'Only the RWB team can do this'; end if;
  if private.in_expenses(p_event, p_uid) then update private.event_payees set going = false where event_id = p_event and uid = p_uid and member_id is null;
  else delete from private.event_payees where event_id = p_event and uid = p_uid and member_id is null; end if;
end $$;
revoke all on function public.event_guest_add(bigint, text), public.event_guest_remove(bigint, uuid) from public, anon;
grant execute on function public.event_guest_add(bigint, text), public.event_guest_remove(bigint, uuid) to authenticated;

drop function if exists public.event_people(bigint);
create function public.event_people(p_event bigint)
returns table(user_id uuid, member_id bigint, full_name text, nickname text, avatar_url text, status text, guests integer,
              updated_at timestamptz, set_by_name text, on_app boolean, warrior_level smallint, pay_id uuid)
language plpgsql stable security definer set search_path = public, private as $$
declare mod boolean := public.is_moderator();
begin
  if not (is_member() or private.fam_ok()) then raise exception 'Members only'; end if;
  return query
    select x.user_id, x.member_id, x.full_name, x.nickname, x.avatar_url, 'going'::text, x.guests, x.updated_at,
           case when x.set_by is null then null
                when mod then coalesce((select private.disp_name(t.nickname, t.full_name) from members t where t.user_id = x.set_by limit 1), 'RWB team')
                else 'RWB team' end,
           x.on_app, x.warrior_level, x.pay_id
    from (
      select r.user_id, m.id member_id, m.full_name, m.nickname, m.avatar_url, r.guests, r.updated_at, r.set_by, true on_app, m.warrior_level, r.user_id pay_id
      from event_rsvps r join members m on m.user_id = r.user_id
      where r.event_id = p_event and r.status = 'going'
      union all
      select null::uuid, m.id, m.full_name, m.nickname, m.avatar_url, a.guests, a.updated_at, a.set_by, false, m.warrior_level, p.uid
      from event_added a join members m on m.id = a.member_id left join private.event_payees p on p.event_id = a.event_id and p.member_id = a.member_id
      where a.event_id = p_event
      union all
      select null::uuid, null::bigint, g.name, null, null, 0, g.created_at, g.added_by, false, null::smallint, g.uid
      from private.event_payees g where g.event_id = p_event and g.member_id is null and g.going
    ) x order by x.updated_at;
end $$;
revoke all on function public.event_people(bigint) from public, anon;
grant execute on function public.event_people(bigint) to authenticated;

create or replace function public.event_counts()
returns table(event_id bigint, going integer, maybe integer, guests integer, faces jsonb)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (is_member() or private.fam_ok()) then raise exception 'Members only'; end if;
  return query
    with x as (
      select r.event_id, r.guests, r.updated_at, m.full_name, m.avatar_url
      from event_rsvps r join members m on m.user_id = r.user_id where r.status = 'going'
      union all
      select a.event_id, a.guests, a.updated_at, m.full_name, m.avatar_url
      from event_added a join members m on m.id = a.member_id
      union all
      select g.event_id, 0, g.created_at, g.name, null from private.event_payees g where g.member_id is null and g.going
    )
    select x.event_id, count(*)::int, 0, coalesce(sum(x.guests), 0)::int,
           coalesce((select jsonb_agg(jsonb_build_object('full_name', f.full_name, 'avatar_url', f.avatar_url))
                     from (select y.full_name, y.avatar_url from x y where y.event_id = x.event_id order by y.updated_at limit 4) f), '[]'::jsonb)
    from x group by x.event_id;
end $$;
create or replace function private.event_heads(p_event bigint, p_skip_user uuid default null) returns integer
language sql stable security definer set search_path = public as $$
  select coalesce(sum(1 + c.guests), 0)::int from (
    select r.guests from event_rsvps r where r.event_id = p_event and r.status = 'going' and r.user_id is distinct from p_skip_user
    union all select a.guests from event_added a where a.event_id = p_event
    union all select 0 from private.event_payees g where g.event_id = p_event and g.member_id is null and g.going) c;
$$;

create or replace function public.event_expense_people(p_event bigint)
returns table(user_id uuid, full_name text, nickname text, avatar_url text)
language plpgsql stable security definer set search_path = public, private as $$
begin
  if not public.is_event_member(p_event) then return; end if;
  return query
    with u as (
      select x.paid_by uid from event_expenses x where x.event_id = p_event
      union select (s->>'u')::uuid from event_expenses x, jsonb_array_elements(x.split) s where x.event_id = p_event
      union select (s->>'u')::uuid from event_expenses x, jsonb_array_elements(coalesce(x.payers, '[]'::jsonb)) s where x.event_id = p_event)
    select m.user_id, m.full_name, m.nickname, m.avatar_url from members m join u on u.uid = m.user_id
     where not exists (select 1 from event_rsvps r where r.event_id = p_event and r.user_id = m.user_id)
    union all
    select p.uid, coalesce(m.full_name, p.name), m.nickname, m.avatar_url from private.event_payees p join u on u.uid = p.uid left join members m on m.id = p.member_id
     where p.event_id = p_event;
end $$;
revoke execute on function private.added_payee(), private.expenses_swap(uuid, uuid), private.payee_claim(), private.expenses_left(), private.expenses_move(), private.in_expenses(bigint, uuid) from public, anon, authenticated;
notify pgrst, 'reload schema';
