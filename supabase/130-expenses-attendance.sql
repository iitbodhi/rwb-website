-- 130: Expenses like Splitwise + attendance with one Save (28 Dec 2026, Bodhi)
-- 1. event_expenses: uneven splits (`how` = what was typed; split.w = each person's exact paise), several payers (`payers`),
--    date, note, delete with undo (`deleted_at`), `changed_at` = when the money last changed (the app makes the
--    "who pays whom" plan at that moment, so payments never move other people's lines), `ref` = one per form, so a save
--    repeated on a bad network can't be entered twice.
-- 2. The server checks the sums, refuses the same payment twice, and lets people who left the Going list settle their share.
-- 3. A member's changed sign-in email no longer orphans their expenses.
-- 4. Attendance: event_attend_save (all ticks at once) and "Mark attendance" from the start of the ride, not its end.
-- Safe to run twice.

alter table public.event_expenses
  add column if not exists payers jsonb, add column if not exists how jsonb, add column if not exists spent_on date,
  add column if not exists note text, add column if not exists ref text, add column if not exists changed_at timestamptz,
  add column if not exists changed_by uuid, add column if not exists deleted_at timestamptz, add column if not exists deleted_by uuid;
alter table public.event_expenses drop constraint if exists event_expenses_note_check;
alter table public.event_expenses add constraint event_expenses_note_check check (note is null or length(note) <= 300);
alter table public.event_expenses drop constraint if exists event_expenses_how_check;
alter table public.event_expenses add constraint event_expenses_how_check check (how is null or length(how::text) <= 20000);
create unique index if not exists event_expenses_ref on public.event_expenses (ref) where ref is not null;

-- is this rider part of the event's expenses (paid, shares a cost, or in a payment)?
create or replace function private.in_expenses(p_event bigint, p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from event_expenses x where x.event_id = p_event
    and (x.paid_by = p_user or x.split @> jsonb_build_array(jsonb_build_object('u', p_user::text))
         or x.payers @> jsonb_build_array(jsonb_build_object('u', p_user::text))));
$$;
create or replace function public.is_event_member(p_event bigint) returns boolean
language sql stable security definer set search_path = public, private as $$
  select public.is_moderator() or exists (select 1 from event_rsvps where event_id = p_event and user_id = auth.uid() and status = 'going')
      or (public.is_member() and private.in_expenses(p_event, auth.uid()));
$$;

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
    if not exists (select 1 from event_rsvps where event_id = new.event_id and user_id = who) and not private.in_expenses(new.event_id, who) then
      raise exception 'Everyone in an expense must be on the Going list'; end if;
  end loop;
  return new;
end $$;

-- names of people in the expenses who are no longer on the Going list
create or replace function public.event_expense_people(p_event bigint)
returns table(user_id uuid, full_name text, nickname text, avatar_url text)
language plpgsql stable security definer set search_path = public, private as $$
begin
  if not public.is_event_member(p_event) then return; end if;
  return query
    select m.user_id, m.full_name, m.nickname, m.avatar_url from members m
    where m.user_id in (
      select x.paid_by from event_expenses x where x.event_id = p_event
      union select (s->>'u')::uuid from event_expenses x, jsonb_array_elements(x.split) s where x.event_id = p_event
      union select (s->>'u')::uuid from event_expenses x, jsonb_array_elements(coalesce(x.payers, '[]'::jsonb)) s where x.event_id = p_event)
    and not exists (select 1 from event_rsvps r where r.event_id = p_event and r.user_id = m.user_id);
end $$;
revoke all on function public.event_expense_people(bigint) from public, anon;
grant execute on function public.event_expense_people(bigint) to authenticated;

-- a changed sign-in email = a new account id: carry it through every expense (move_account can't see inside split/payers)
create or replace function private.expenses_move() returns trigger
language plpgsql security definer set search_path = public, private as $$
begin
  perform set_config('rwb.exp_move', 'on', true);
  update event_expenses x set
    paid_by = case when paid_by = new.old_uid then new.new_uid else paid_by end,
    created_by = case when created_by = new.old_uid then new.new_uid else created_by end,
    split = replace(split::text, new.old_uid::text, new.new_uid::text)::jsonb,
    payers = replace(payers::text, new.old_uid::text, new.new_uid::text)::jsonb,
    how = replace(how::text, new.old_uid::text, new.new_uid::text)::jsonb
  where paid_by = new.old_uid or created_by = new.old_uid or split::text like '%' || new.old_uid || '%' or payers::text like '%' || new.old_uid || '%';
  perform set_config('rwb.exp_move', '', true);
  return new;
exception when others then
  perform set_config('rwb.exp_move', '', true);
  raise warning 'expenses_move %: %', new.old_uid, sqlerrm;   -- never block signing in
  return new;
end $$;
drop trigger if exists expenses_move on private.account_moves;
create trigger expenses_move after insert or update on private.account_moves for each row execute function private.expenses_move();

-- attendance: every tick in one save; returns the fresh list
create or replace function public.event_attend_save(p_event bigint, p_on bigint[], p_off bigint[])
returns table(member_id bigint, full_name text, nickname text, avatar_url text, warrior_level smallint, going boolean, attended boolean)
language plpgsql security definer set search_path = public, private as $$
declare m bigint;
begin
  if not public.is_moderator() then raise exception 'Only the RWB team can do this'; end if;
  if coalesce(array_length(p_on, 1), 0) + coalesce(array_length(p_off, 1), 0) > 500 then raise exception 'Too many riders at once'; end if;
  foreach m in array coalesce(p_off, '{}') loop perform public.event_attend_set(p_event, m, false); end loop;
  foreach m in array coalesce(p_on, '{}') loop perform public.event_attend_set(p_event, m, true); end loop;
  return query select * from public.event_attendance(p_event);
end $$;
revoke all on function public.event_attend_save(bigint, bigint[], bigint[]) from public, anon;
grant execute on function public.event_attend_save(bigint, bigint[], bigint[]) to authenticated;

-- rides that have started (last 30 days) with riders going but no attendance marked yet
create or replace function public.events_need_attendance() returns setof bigint
language sql stable security definer set search_path = public as $$
  select e.id from events e
   where public.is_moderator() and e.status = 'live' and e.starts_at <= now() and e.starts_at > now() - interval '30 days'
     and not exists (select 1 from event_attendance a where a.event_id = e.id)
     and (exists (select 1 from event_rsvps r where r.event_id = e.id and r.status = 'going') or exists (select 1 from event_added a where a.event_id = e.id))
$$;
notify pgrst, 'reload schema';
