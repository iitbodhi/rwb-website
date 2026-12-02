-- 114-track-car.sql — RWB Track on Android Auto (Dec 2026)
--
-- The car screen is native Android code: it can't use the WebView's sign-in. So the app (signed in) asks once for a
-- "car key" (track_car_key) and hands it to the Android side. The car then calls ONE function, track_car(key, op, args),
-- which looks the key up, acts as that rider (or RWB FAM member) for this call only, and reuses the normal Track rules:
--   view  → a compact list of riders sharing now (the same people track_view shows them, FAM rules included)
--   start → start sharing (like the Share button) and return the sharing key for the background service
--   stop  → stop sharing
--   nav   → asks before every turn-by-turn trip (or re-route to a moving rider) is started with Google's Navigation
--           SDK (Google bills per trip: 7,000 free a month in India). Hard caps, so RWB is never billed:
--           RWB-wide per month (private.config car_nav_month, default 6000), per rider per day (car_nav_rider, 25).
--           private.config car_nav = 'off' turns car navigation off at once (the car then opens Google Maps).
-- Keys: only a hash is stored, max 3 per Google account (oldest removed), removed on sign-out (track_car_drop),
-- unused keys removed after 60 days. Egress: the car view is ~100 bytes per rider (track_view is ~450).
-- Safe to run twice.

create table if not exists private.car_keys (
  hash      text primary key,
  user_id   uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  used_at   timestamptz not null default now()
);
create index if not exists car_keys_user on private.car_keys(user_id);
alter table private.car_keys enable row level security;

create table if not exists private.car_nav_log (
  day     date not null,
  user_id uuid not null,
  n       int  not null default 0,
  primary key (day, user_id)
);
alter table private.car_nav_log enable row level security;

create or replace function private.car_hash(p_key text) returns text
language sql immutable set search_path = public, extensions as $$
  select encode(extensions.digest(coalesce(p_key, ''), 'sha256'), 'hex')
$$;

-- signed-in member or approved RWB FAM: a new car key for this phone
create or replace function public.track_car_key() returns text
language plpgsql security definer set search_path = public, private as $$
declare u uuid := (select auth.uid()); k text;
begin
  if u is null then raise exception 'Sign in first'; end if;
  if not exists (select 1 from members where user_id = u and status = 'active') and not private.fam_ok() then raise exception 'Members only'; end if;
  k := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into private.car_keys (hash, user_id) values (private.car_hash(k), u);
  delete from private.car_keys where user_id = u and hash not in (select hash from private.car_keys where user_id = u order by created_at desc limit 3);
  delete from private.car_keys where used_at < now() - interval '60 days';
  return k;
end $$;
revoke all on function public.track_car_key() from public, anon;
grant execute on function public.track_car_key() to authenticated;

-- sign-out on the phone: forget this key
create or replace function public.track_car_drop(p_key text) returns void
language sql security definer set search_path = public, private as $$
  delete from private.car_keys where hash = private.car_hash(p_key);
$$;
grant execute on function public.track_car_drop(text) to anon, authenticated;

-- the car's only door
create or replace function public.track_car(p_key text, p_op text, p_args jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, private as $$
declare ck private.car_keys; m members; v jsonb; fam boolean; u timestamptz; tok text; a jsonb := coalesce(p_args, '{}'::jsonb);
begin
  if length(coalesce(p_key, '')) < 40 then return jsonb_build_object('error', 'signin'); end if;
  select * into ck from private.car_keys where hash = private.car_hash(p_key);
  if ck.hash is null then return jsonb_build_object('error', 'signin'); end if;
  if ck.used_at < now() - interval '1 hour' then update private.car_keys set used_at = now() where hash = ck.hash; end if;
  -- act as the key's owner for this call only (auth.uid() reads these)
  perform set_config('request.jwt.claim.sub', ck.user_id::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', ck.user_id, 'role', 'authenticated')::text, true);
  select * into m from members where user_id = ck.user_id and status = 'active';
  fam := m.id is null;
  if fam and not private.fam_ok() then return jsonb_build_object('error', 'signin'); end if;

  if p_op = 'start' then
    if fam then return jsonb_build_object('error', 'members'); end if;
    u := public.track_start((a->>'lat')::float8, (a->>'lng')::float8, (a->>'acc')::real,
                            coalesce((a->>'hours')::int, 4), nullif(a->>'event', '')::bigint, null);
    tok := public.track_token();
    return jsonb_build_object('until', floor(extract(epoch from u) * 1000), 'key', tok);
  elsif p_op = 'stop' then
    if not fam then perform public.track_stop(); end if;
    return jsonb_build_object('ok', true);
  elsif p_op = 'nav' then
    declare d date := (now() at time zone 'Asia/Kolkata')::date; mine int; month_n int;
            cap_m int := coalesce((select nullif(value, '')::int from private.config where key = 'car_nav_month'), 6000);
            cap_r int := coalesce((select nullif(value, '')::int from private.config where key = 'car_nav_rider'), 25);
    begin
      if coalesce((select value from private.config where key = 'car_nav'), 'on') = 'off' then return jsonb_build_object('ok', false, 'why', 'off'); end if;
      select coalesce(sum(n), 0) into month_n from private.car_nav_log where day >= date_trunc('month', d)::date;
      select coalesce(n, 0) into mine from private.car_nav_log where day = d and user_id = ck.user_id;
      if month_n >= cap_m then return jsonb_build_object('ok', false, 'why', 'month'); end if;
      if coalesce(mine, 0) >= cap_r then return jsonb_build_object('ok', false, 'why', 'rider'); end if;
      insert into private.car_nav_log (day, user_id, n) values (d, ck.user_id, 1)
      on conflict (day, user_id) do update set n = private.car_nav_log.n + 1;
      delete from private.car_nav_log where day < d - 70;
      return jsonb_build_object('ok', true, 'left', cap_m - month_n - 1);
    end;
  elsif p_op <> 'view' then
    return jsonb_build_object('error', 'op');
  end if;

  v := public.track_view();
  return jsonb_build_object(
    'now', floor(extract(epoch from now())),
    'fam', fam,
    'me', case when fam then null else private.first_name(m.full_name) end,
    'nav', coalesce((select value from private.config where key = 'car_nav'), 'on') <> 'off',
    -- [id, first name, lat, lng, km/h now (null for FAM), seconds since moving, event title, me, mine (FAM's rider), ride km, phone (team only)]
    'r', coalesce((select jsonb_agg(jsonb_build_array(
            (x->>'id')::bigint, private.first_name(x->>'name'),
            round((x->>'lat')::numeric, 5), round((x->>'lng')::numeric, 5),
            case when fam then null else round(coalesce((x->>'spd')::numeric, 0) * 3.6) end,
            greatest(0, floor(extract(epoch from now() - coalesce((x->>'moved_at')::timestamptz, (x->>'at')::timestamptz)))),
            x->>'event', coalesce((x->>'me')::boolean, false), coalesce((x->>'mine')::boolean, false),
            (x->>'ride_km')::numeric, x->>'phone'))
          from jsonb_array_elements(v->'riders') x), '[]'::jsonb),
    'my', (select jsonb_build_object('until', floor(extract(epoch from l.until) * 1000)) from track_live l where l.member_id = m.id and l.until > now()),
    'sos', coalesce((select jsonb_agg(jsonb_build_array((s->>'id')::bigint, private.first_name(s->>'name'),
            round((s->>'lat')::numeric, 5), round((s->>'lng')::numeric, 5), floor(extract(epoch from (s->>'at')::timestamptz)), coalesce((s->>'me')::boolean, false), s->>'phone'))
          from jsonb_array_elements(v->'sos') s), '[]'::jsonb));
exception when others then
  return jsonb_build_object('error', 'fail', 'msg', left(sqlerrm, 120));
end $$;
grant execute on function public.track_car(text, text, jsonb) to anon, authenticated;

notify pgrst, 'reload schema';
