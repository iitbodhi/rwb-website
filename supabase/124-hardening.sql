-- 124-hardening.sql (9 Dec 2026): security tidy-up from the Supabase security advisor + Android Auto review safety.
-- Safe to run twice.
--
-- 1. Functions that only work for a signed-in member/team member: visitors who aren't signed in (role anon) can no
--    longer call them at all (they already refused inside; now they don't even start). Functions the website, the
--    sheet robot, the bike screen (car keys) and the gallery script use without a sign-in are left alone.
do $$
declare f text;
begin
  foreach f in array array[
    'public.admin_set_level(bigint, integer)', 'public.event_attend_set(bigint, bigint, boolean)',
    'public.event_people(bigint)', 'public.member_directory()', 'public.my_level()', 'public.level_contact()',
    'public.is_fam_viewer()', 'public.event_attendance(bigint)', 'public.events_need_attendance()'
  ] loop
    if to_regprocedure(f) is not null then
      execute format('revoke execute on function %s from anon, public', f);
      execute format('grant execute on function %s to authenticated', f);
    end if;
  end loop;
end $$;

-- 2. Fixed search_path on the four small helper functions the advisor flagged.
do $$
declare r record;
begin
  for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'private' and p.proname in ('members_touch', 'vrn_key', 'is_ronin', 'level_steps') loop
    execute format('alter function %s set search_path = public, private, pg_temp', r.f);
  end loop;
end $$;

-- 3. Android Auto review (build 63 was rejected when Google's tester hit a daily limit): each rider's daily search
--    and route-choice limits match the navigation limit (100). The RWB-wide monthly caps stay below Google's free
--    amounts, so this can't cost money.
insert into private.config (key, value) values ('nav_search_rider', '100'), ('nav_route_rider', '100')
on conflict (key) do update set value = excluded.value;

notify pgrst, 'reload schema';
