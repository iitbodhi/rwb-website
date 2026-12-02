-- 116-nav-routes.sql — "Pick a route" (Android Auto Part 2, Dec 2026)
--
-- Before riding to a place, the rider sees 2–3 motorcycle routes (time, km, main road) and picks one, on the phone
-- (Ride to card) or on the bike screen (Start card). The phone asks Google's Routes API (computeRoutes, TWO_WHEELER,
-- TRAFFIC_AWARE, alternatives) straight from Android with the app's key: NOT through Supabase, so no Supabase egress.
-- Google bills each call as "Compute Routes Enterprise" (two-wheeler routing). India free amount, checked 2 Dec 2026
-- (developers.google.com/maps/billing-and-pricing/pricing-india): 7,000 a month (Essentials 70,000, Pro 35,000).
-- So every call first asks here. Caps (so RWB is never billed): 4,000 a month RWB-wide, 15 per rider per day.
--   private.config nav_route_month / nav_route_rider change them; nav_route = 'off' turns route choice off at once
--   (riders then just tap Start and Google picks the route, as before).
-- Safe to run twice.

create table if not exists private.nav_route_log (
  day     date not null,
  user_id uuid not null,
  n       int  not null default 0,
  primary key (day, user_id)
);
alter table private.nav_route_log enable row level security;

create or replace function private.nav_route_take(u uuid) returns jsonb
language plpgsql security definer set search_path = public, private as $$
declare d date := (now() at time zone 'Asia/Kolkata')::date; mine int; month_n int;
        cap_m int := coalesce((select nullif(value, '')::int from private.config where key = 'nav_route_month'), 4000);
        cap_r int := coalesce((select nullif(value, '')::int from private.config where key = 'nav_route_rider'), 15);
begin
  if u is null then return jsonb_build_object('ok', false, 'why', 'signin'); end if;
  if coalesce((select value from private.config where key = 'nav_route'), 'on') = 'off' then return jsonb_build_object('ok', false, 'why', 'off'); end if;
  select coalesce(sum(n), 0) into month_n from private.nav_route_log where day >= date_trunc('month', d)::date;
  select n into mine from private.nav_route_log where day = d and user_id = u;
  if month_n >= cap_m then return jsonb_build_object('ok', false, 'why', 'month'); end if;
  if coalesce(mine, 0) >= cap_r then return jsonb_build_object('ok', false, 'why', 'rider'); end if;
  insert into private.nav_route_log (day, user_id, n) values (d, u, 1)
  on conflict (day, user_id) do update set n = private.nav_route_log.n + 1;
  delete from private.nav_route_log where day < d - 70;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function private.nav_route_take(uuid) from public, anon, authenticated;

-- the phone app (signed-in member or RWB FAM)
create or replace function public.nav_route_pass() returns jsonb
language plpgsql security definer set search_path = public, private as $$
declare u uuid := (select auth.uid());
begin
  if u is null then return jsonb_build_object('ok', false, 'why', 'signin'); end if;
  if not exists (select 1 from members where user_id = u and status = 'active') and not private.fam_ok() then
    return jsonb_build_object('ok', false, 'why', 'signin');
  end if;
  return private.nav_route_take(u);
end $$;
revoke all on function public.nav_route_pass() from public, anon;
grant execute on function public.nav_route_pass() to authenticated;

-- the car screen (car key from file 114)
create or replace function public.track_car_route(p_key text) returns jsonb
language plpgsql security definer set search_path = public, private as $$
declare ck private.car_keys;
begin
  if length(coalesce(p_key, '')) < 40 then return jsonb_build_object('error', 'signin'); end if;
  select * into ck from private.car_keys where hash = private.car_hash(p_key);
  if ck.hash is null then return jsonb_build_object('error', 'signin'); end if;
  return private.nav_route_take(ck.user_id);
end $$;
grant execute on function public.track_car_route(text) to anon, authenticated;

notify pgrst, 'reload schema';
