-- 122-car-share-note.sql (Dec 5 2026, Bodhi): sharing started from the bike screen while riding somewhere carries a
-- note ("Riding to <place>") so riders on Track see where you're heading, like the phone's Share sheet.
-- track_car op 'start' takes args.note (max 80 chars). Everything else is as in 119. Safe to run twice.

create or replace function public.track_car(p_key text, p_op text, p_args jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, private as $$
declare ck private.car_keys; m members; v jsonb; fam boolean; u timestamptz; tok text; a jsonb := coalesce(p_args, '{}'::jsonb);
        rider bigint; my_ev bigint;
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
                            coalesce((a->>'hours')::int, 4), nullif(a->>'event', '')::bigint,
                            nullif(left(btrim(coalesce(a->>'note', '')), 80), ''));
    tok := public.track_token();
    return jsonb_build_object('until', floor(extract(epoch from u) * 1000), 'key', tok);
  elsif p_op = 'stop' then
    if not fam then perform public.track_stop(); end if;
    return jsonb_build_object('ok', true);
  elsif p_op = 'nav' then
    -- n = how many places Google routes to in this trip (stops + the end): Google bills each one (file 117)
    declare d date := (now() at time zone 'Asia/Kolkata')::date; mine int; month_n int;
            k int := least(greatest(coalesce(nullif(a->>'n', '')::int, 1), 1), 10);
            cap_m int := coalesce((select nullif(value, '')::int from private.config where key = 'car_nav_month'), 6000);
            cap_r int := coalesce((select nullif(value, '')::int from private.config where key = 'car_nav_rider'), 25);
    begin
      if coalesce((select value from private.config where key = 'car_nav'), 'on') = 'off' then return jsonb_build_object('ok', false, 'why', 'off'); end if;
      select coalesce(sum(n), 0) into month_n from private.car_nav_log where day >= date_trunc('month', d)::date;
      select coalesce(n, 0) into mine from private.car_nav_log where day = d and user_id = ck.user_id;
      if month_n + k > cap_m then return jsonb_build_object('ok', false, 'why', 'month'); end if;
      if coalesce(mine, 0) + k > cap_r then return jsonb_build_object('ok', false, 'why', 'rider'); end if;
      insert into private.car_nav_log (day, user_id, n) values (d, ck.user_id, k)
      on conflict (day, user_id) do update set n = private.car_nav_log.n + k;
      delete from private.car_nav_log where day < d - 70;
      return jsonb_build_object('ok', true, 'left', cap_m - month_n - k);
    end;
  elsif p_op = 'team' then
    /* the RWB team's numbers for the Call buttons (coordinators first), same list as RWB FAM's "Call RWB Coordinator" */
    return jsonb_build_object('team', coalesce((select jsonb_agg(jsonb_build_array(t.first_name, t.role, t.phone)) from public.fam_team() t), '[]'::jsonb));
  elsif p_op = 'sos' then
    /* SOS from the navigation screen or the bike screen: the same alert as the app's SOS button */
    if fam then return jsonb_build_object('error', 'members'); end if;
    return jsonb_build_object('id', public.track_sos((a->>'lat')::float8, (a->>'lng')::float8, nullif(a->>'acc', '')::real));
  elsif p_op <> 'view' then
    return jsonb_build_object('error', 'op');
  end if;

  v := public.track_view();
  -- the RWB ride plan for the car's Start card (file 117): the live event I'm sharing on, else one I'm Going to
  -- (RWB FAM: the event their rider is sharing on)
  rider := case when fam then (select f.member_id from fam_members f where f.user_id = ck.user_id) else m.id end;
  select l.event_id into my_ev from track_live l where l.member_id = rider and l.until > now();
  return jsonb_build_object(
    'ride', (select jsonb_build_object('id', e.id, 'title', e.title, 'plan', e.ride_plan) from events e
             where e.ride_plan is not null and e.status = 'live'
               and now() between e.starts_at - interval '3 hours' and coalesce(e.ends_at, e.starts_at + interval '12 hours') + interval '3 hours'
               and (e.id = my_ev or (not fam and exists (select 1 from event_rsvps r where r.event_id = e.id and r.user_id = ck.user_id and r.status = 'going')))
             order by coalesce(e.id = my_ev, false) desc, e.starts_at limit 1),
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
