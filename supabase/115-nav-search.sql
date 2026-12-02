-- 115-nav-search.sql — "Ride to…" place search (Android Auto Part 1, Dec 2026)
--
-- Riders search places in the RWB app (phone Track screen and the bike/car screen). The phone talks to Google
-- (Places API (New) Autocomplete + one Place Details "location" call when a place is picked) straight from Android,
-- NOT through Supabase, so there is no Supabase egress. Google bills searches, so every search SESSION (one search
-- box opened → typed → maybe picked) first asks here. One pass = up to 12 typing requests + 1 pick (the phone counts).
-- Google's India free amounts (checked 2 Dec 2026, developers.google.com/maps/billing-and-pricing/pricing-india):
--   Autocomplete Requests 70,000/month free (requests in a session that ends with a pick are free: Session Usage),
--   Place Details Essentials 70,000/month free, Text Search Essentials (IDs Only) unlimited free.
-- Caps (so RWB is never billed): 4,000 passes a month RWB-wide (≤ 48,000 requests + 4,000 picks), 20 per rider per day.
--   private.config nav_search_month / nav_search_rider change them; nav_search = 'off' turns search off at once
--   (riders then get "Search in Google Maps").
-- Safe to run twice.

create table if not exists private.nav_search_log (
  day     date not null,
  user_id uuid not null,
  n       int  not null default 0,
  primary key (day, user_id)
);
alter table private.nav_search_log enable row level security;

create or replace function private.nav_search_take(u uuid) returns jsonb
language plpgsql security definer set search_path = public, private as $$
declare d date := (now() at time zone 'Asia/Kolkata')::date; mine int; month_n int;
        cap_m int := coalesce((select nullif(value, '')::int from private.config where key = 'nav_search_month'), 4000);
        cap_r int := coalesce((select nullif(value, '')::int from private.config where key = 'nav_search_rider'), 20);
begin
  if u is null then return jsonb_build_object('ok', false, 'why', 'signin'); end if;
  if coalesce((select value from private.config where key = 'nav_search'), 'on') = 'off' then return jsonb_build_object('ok', false, 'why', 'off'); end if;
  select coalesce(sum(n), 0) into month_n from private.nav_search_log where day >= date_trunc('month', d)::date;
  select n into mine from private.nav_search_log where day = d and user_id = u;
  if month_n >= cap_m then return jsonb_build_object('ok', false, 'why', 'month'); end if;
  if coalesce(mine, 0) >= cap_r then return jsonb_build_object('ok', false, 'why', 'rider'); end if;
  insert into private.nav_search_log (day, user_id, n) values (d, u, 1)
  on conflict (day, user_id) do update set n = private.nav_search_log.n + 1;
  delete from private.nav_search_log where day < d - 70;
  return jsonb_build_object('ok', true, 'max', 12);
end $$;
revoke all on function private.nav_search_take(uuid) from public, anon, authenticated;

-- the phone app (signed-in member or RWB FAM)
create or replace function public.nav_search_pass() returns jsonb
language plpgsql security definer set search_path = public, private as $$
declare u uuid := (select auth.uid());
begin
  if u is null then return jsonb_build_object('ok', false, 'why', 'signin'); end if;
  if not exists (select 1 from members where user_id = u and status = 'active') and not private.fam_ok() then
    return jsonb_build_object('ok', false, 'why', 'signin');
  end if;
  return private.nav_search_take(u);
end $$;
revoke all on function public.nav_search_pass() from public, anon;
grant execute on function public.nav_search_pass() to authenticated;

-- the car screen (car key from file 114)
create or replace function public.track_car_search(p_key text) returns jsonb
language plpgsql security definer set search_path = public, private as $$
declare ck private.car_keys;
begin
  if length(coalesce(p_key, '')) < 40 then return jsonb_build_object('error', 'signin'); end if;
  select * into ck from private.car_keys where hash = private.car_hash(p_key);
  if ck.hash is null then return jsonb_build_object('error', 'signin'); end if;
  return private.nav_search_take(ck.user_id);
end $$;
grant execute on function public.track_car_search(text) to anon, authenticated;

notify pgrst, 'reload schema';
