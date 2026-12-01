-- 113-nudges.sql (Dec 2 2026, Bodhi)
-- 1. Odometer reminder: a rider whose odometer hasn't been updated (fill-up, service or "Update odometer") for 2+ days
--    gets a push (kind 'reminder', switch "Renewal, service and my reminders"): at 2 days, then every 5 days while it stays old.
-- 2. Come-back nudge: a member who hasn't opened the app for 48 hours gets a short funny push (kind 'nudge',
--    switch "Come-back nudges"). Backs off: 2, 5 and 12 days after the last open, then every 14 days.
--    The app now notes an open at most every 6 hours (app_seen_ping), so 48 hours is real.
-- One push per rider per run; the nudge wins if both are due. Runs daily at 19:07 IST. Nudges are deleted after 3 days.
-- Also fixes: 'level' was never allowed as a notification kind, so Warrior Level notes (file 109) silently failed.

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in
  ('announcement','birthday','motomart','member','admin','event','personal','sos','reminder','track','rsvp','level','nudge'));

create or replace function private.post_nudges() returns int
language plpgsql security definer set search_path = public, private as $$
declare d date := today_ist(); r record; n int := 0; k int; t text; b text; who text;
  msgs text[][] := array[
    ['🏍️ Your Ronin says hi', 'It''s been quiet, %s. Come see what the crew is up to.'],
    ['👀 We noticed, %s', 'Two days without RWB? Your seat in the group is getting cold.'],
    ['🍵 Cha + RWB = perfect combo', 'Grab a cup and catch up in the app, %s.'],
    ['🤖 Pookie misses you', 'Pookie has been practising jokes, %s. Brace yourself.'],
    ['😴 Even your kickstand is bored', 'Wake up the app, %s. One tap.'],
    ['🛞 Tyres warm, app cold?', 'Pop in and see what''s new with RWB, %s.'],
    ['🧭 Lost the way back, %s?', 'Here''s a shortcut: tap this.'],
    ['📣 Roll call, %s!', 'Warriors check in. Your turn.'],
    ['🔧 Quick health check?', 'Your Ronin''s health dial wants a peek, %s.'],
    ['🏆 Warriorboards don''t climb themselves', 'Log a ride, a fill-up, anything, %s. Let''s go.'],
    ['🌧️ Riding or hiding, %s?', 'Either way, the crew wants to hear from you.'],
    ['🫡 Warrior, report in', 'RWB HQ hasn''t seen you in a while, %s.']];
begin
  delete from notifications where kind = 'nudge' and created_at < now() - interval '3 days';
  for r in
    select m.id, m.user_id, m.nickname, m.full_name, s.seen,
           (select max(z.d) from (select sr.service_date d from service_records sr where sr.user_id = m.user_id
                                  union all select f.fill_date from fuel_logs f where f.user_id = m.user_id and f.bike_slot = 1
                                  union all select m.odo_date) z) as odo_d
    from members m
    join (select user_id, max(seen_at) seen from app_seen group by user_id) s on s.user_id = m.user_id
    where m.status = 'active' and m.user_id is not null
  loop
    who := coalesce(private.disp_name(r.nickname, r.full_name), 'Warrior');
    -- come-back nudge: thresholds 2, 5, 12 days, then every 14 days after the last open
    k := (select count(*) from notifications where kind = 'nudge' and target_user = r.user_id and created_at > r.seen);
    if r.seen < now() - make_interval(days => case k when 0 then 2 when 1 then 5 when 2 then 12 else 12 + 14 * (k - 2) end)
       and not exists (select 1 from notifications where kind = 'nudge' and target_user = r.user_id and created_at > now() - interval '40 hours') then
      t := msgs[1 + ((r.id + (d - date '2026-01-01')) % array_length(msgs, 1))][1];
      b := msgs[1 + ((r.id + (d - date '2026-01-01')) % array_length(msgs, 1))][2];
      insert into notifications (kind, title, body, url, audience, target_user)
      values ('nudge', left(replace(t, '%s', who), 120), left(replace(b, '%s', who), 300), '#home', 'user', r.user_id);
      n := n + 1;
      continue;
    end if;
    -- odometer: 2+ days old, then every 5 days
    if r.odo_d is not null and r.odo_d <= d - 2
       and not exists (select 1 from notifications where kind = 'reminder' and target_user = r.user_id and title like '🛣️ Odometer%'
                       and created_at > now() - interval '5 days' + interval '2 hours') then
      insert into notifications (kind, title, body, url, audience, target_user)
      values ('reminder', '🛣️ Odometer not updated for ' || (d - r.odo_d) || ' days',
              'Update it, ' || who || ', so your fuel left, service and part health stay right.', '#home', 'user', r.user_id);
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- the app notes an open every 6 hours instead of once a day (no SQL change needed for that; app_seen_ping already updates seen_at)

do $$ begin
  perform cron.unschedule('rwb-nudges') where exists (select 1 from cron.job where jobname = 'rwb-nudges');
  perform cron.schedule('rwb-nudges', '37 13 * * *', 'select private.post_nudges()');   -- 19:07 IST
end $$;

notify pgrst, 'reload schema';
