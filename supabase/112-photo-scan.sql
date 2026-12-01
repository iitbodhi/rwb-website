-- 112-photo-scan.sql (Dec 1 2026, Bodhi): "Scan" in Add fuel, Add service and Update odometer.
-- The rwb-scan Edge Function sends the photo to Google Gemini (the same free key Pookie uses as backup), gets the
-- numbers back and the app fills the form. The photo is never stored anywhere. This file only keeps a tiny count so
-- one rider (or a stuck phone) can't use up the free Gemini quota that Pookie also needs:
-- 30 scans per rider per day, 250 for all of RWB per day. Rows older than 2 days are deleted. Safe to run twice.

create table if not exists private.scan_log (user_id uuid not null, at timestamptz not null default now());
create index if not exists scan_log_at on private.scan_log (at);
create index if not exists scan_log_user on private.scan_log (user_id, at);

create or replace function public.scan_ok() returns int
language plpgsql security definer set search_path = public, private as $$
declare me uuid := (select auth.uid()); n int; total int;
begin
  if me is null or not is_member() then raise exception 'Members only'; end if;
  delete from private.scan_log where at < now() - interval '2 days';
  select count(*) filter (where user_id = me), count(*) into n, total from private.scan_log where at > now() - interval '1 day';
  if n >= 30 then raise exception 'You''ve scanned 30 photos today. Please type the details, or scan again tomorrow.'; end if;
  if total >= 250 then raise exception 'Photo reading is busy today. Please type the details.'; end if;
  insert into private.scan_log (user_id) values (me);
  return 29 - n;
end $$;
revoke execute on function public.scan_ok() from public, anon;
grant execute on function public.scan_ok() to authenticated;

-- self-test for Claude: a one-time key (30 min) lets rwb-scan read a sample photo from this repo (tools/scan-samples)
create table if not exists private.scan_tests (key text primary key, until timestamptz not null);
create or replace function public.scan_test_ok(p_key text) returns boolean
language sql security definer set search_path = public, private as $$
  select exists (select 1 from private.scan_tests where key = p_key and until > now());
$$;
revoke execute on function public.scan_test_ok(text) from public, anon, authenticated;
grant execute on function public.scan_test_ok(text) to service_role;

notify pgrst, 'reload schema';
