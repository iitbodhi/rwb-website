-- 132: Someone deletes their account: the bills they paid or shared STAY, so nobody else's dues move (28 Dec 2026, Bodhi)
-- Their name is kept with those bills only until every ride they shared costs on is settled; then it's removed for good and
-- the amounts stay as "Former member". Goes live together with the new wording in delete-account.html and privacy.html.
-- Safe to run twice.

create table if not exists private.left_names (uid uuid primary key, name text not null, left_at timestamptz not null default now());
alter table private.left_names enable row level security;
revoke all on private.left_names from anon, authenticated;

-- is everyone in this event even? (same paise as app/js/split.js: leftover paise go to the first people, one each)
create or replace function private.event_settled(p_event bigint) returns boolean
language sql stable security definer set search_path = public as $$
  with x as (select id, paid_by, payers, split, round(amount * 100)::numeric amt, (select sum((s->>'w')::numeric) from jsonb_array_elements(split) s) tw
               from event_expenses where event_id = p_event and deleted_at is null),
  sh as (select x.id, x.amt, s.v->>'u' u, s.n, floor(x.amt * (s.v->>'w')::numeric / x.tw) p from x, jsonb_array_elements(x.split) with ordinality s(v, n)),
  sh2 as (select u, -(p + case when n <= amt - sum(p) over (partition by id) then 1 else 0 end) v from sh),
  pd as (select paid_by::text u, amt v from x where payers is null union all select s->>'u', (s->>'a')::numeric from x, jsonb_array_elements(payers) s where payers is not null)
  select not exists (select 1 from (select u, v from sh2 union all select u, v from pd) t group by u having sum(v) <> 0);
$$;
create or replace function private.left_open(p_uid uuid) returns boolean
language sql stable security definer set search_path = public, private as $$
  select exists (select 1 from (select distinct event_id from event_expenses where deleted_at is null and
    (paid_by = p_uid or split::text like '%' || p_uid || '%' or payers::text like '%' || p_uid || '%')) e where not private.event_settled(e.event_id));
$$;

create or replace function private.expenses_left() returns trigger
language plpgsql security definer set search_path = public, private as $$
begin
  if private.left_open(old.id) then
    insert into private.left_names (uid, name) select old.id, full_name from members where user_id = old.id and full_name is not null limit 1 on conflict do nothing;
  end if;
  return old;
exception when others then raise warning 'expenses_left %: %', old.id, sqlerrm; return old;
end $$;
drop trigger if exists rwb_expenses_left on auth.users;
create trigger rwb_expenses_left before delete on auth.users for each row execute function private.expenses_left();

-- after every change in the expenses: forget the names of people whose rides are all settled
create or replace function private.left_forget() returns trigger
language plpgsql security definer set search_path = public, private as $$
begin
  if exists (select 1 from private.left_names) then delete from private.left_names l where not private.left_open(l.uid); end if;
  return null;
exception when others then raise warning 'left_forget: %', sqlerrm; return null;
end $$;
drop trigger if exists left_forget on public.event_expenses;
create trigger left_forget after insert or update or delete on public.event_expenses for each statement execute function private.left_forget();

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
     where p.event_id = p_event
    union all
    select l.uid, l.name, null, null from private.left_names l join u on u.uid = l.uid;
end $$;
revoke execute on function private.event_settled(bigint), private.left_open(uuid), private.expenses_left(), private.left_forget() from public, anon, authenticated;
notify pgrst, 'reload schema';
