-- 127-new-year.sql (Dec 25 2026, Bodhi)
-- One "Happy New Year!" notification to everyone on the RWB app (members + RWB FAM) at 12:00 midnight India time, 31 Dec 2026 -> 1 Jan 2027.
-- Uses the normal announcement path (audience 'all'; the push goes out through the notifications_push trigger; tapping it opens Home, where the
-- fireworks of app/js/newyear.js play). Tried at 00:00, 00:05 and 00:10 IST in case one run fails; it can only ever be sent once, only in the
-- first 3 hours of 2027, and the job removes itself after sending. To cancel: select cron.unschedule('rwb-new-year');

create or replace function private.happy_new_year() returns int
language plpgsql security definer set search_path = public, private as $$
begin
  if now() < timestamptz '2027-01-01 00:00:00+05:30' or now() > timestamptz '2027-01-01 03:00:00+05:30' then return 0; end if;
  perform pg_advisory_xact_lock(20270101);
  if exists (select 1 from notifications where kind = 'announcement' and title = 'Happy New Year! 🎉' and created_at >= timestamptz '2027-01-01 00:00:00+05:30') then return 0; end if;
  insert into notifications (kind, title, body, url, audience)
  values ('announcement', 'Happy New Year! 🎉', 'Ride safe in 2027, Warriors. Tap for the RWB fireworks.', '#home', 'all');
  begin perform cron.unschedule('rwb-new-year'); exception when others then null; end;
  return 1;
end $$;
revoke all on function private.happy_new_year() from public, anon, authenticated;

do $$ begin
  perform cron.unschedule('rwb-new-year') where exists (select 1 from cron.job where jobname = 'rwb-new-year');
  perform cron.schedule('rwb-new-year', '30-40/5 18 31 12 *', 'select private.happy_new_year()');   -- 18:30 GMT = 00:00 IST
end $$;

notify pgrst, 'reload schema';
