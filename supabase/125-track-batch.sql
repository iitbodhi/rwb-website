-- 125-track-batch.sql (Dec 22 2026)
-- Battery: the phone sent every position on its own (every 5 s), which kept its radio and processor awake for the whole
-- ride (Samsung wanted to put RWB in deep sleep). From Android build 77 the phone sends its positions together:
-- track_ping_batch(key, [[seconds ago, lat, lng, acc, spd, hdg], ...]). Each point is worked through with its OWN time, so
-- km, average speed, ride lines and the auto odometer come out the same as before.
-- The answer tells the phone how often to send: 'ok' = somebody has the riders map open (every 10 s), 'idle' = nobody
-- is looking (every 30 s). private.track_watch remembers when the map was last read (track_pos / track_view; at most one
-- write every 20 s). Older builds keep using track_ping_key: nothing changes for them. Safe to run twice.

create table if not exists private.track_watch (id int primary key default 1 check (id = 1), at timestamptz not null default now());
insert into private.track_watch (id) values (1) on conflict do nothing;
alter table private.track_watch enable row level security;
revoke all on private.track_watch from public, anon, authenticated;

create or replace function private.track_seen() returns void language sql security definer set search_path = public, private as $$
  update private.track_watch set at = now() where id = 1 and at < now() - interval '20 seconds';
$$;
revoke execute on function private.track_seen() from public, anon, authenticated;

-- the same as file 104's track_ping_m, with the point's own time (p_at). The old 6-argument function calls it with now().
create or replace function private.track_ping_at(p_member bigint, p_lat double precision, p_lng double precision, p_acc real, p_spd real, p_hdg real, p_at timestamptz)
returns text language plpgsql security definer set search_path = public, private as $$
declare l track_live; d double precision; dt double precision; mv double precision; ok boolean := false; seg real;
        t0 timestamptz := least(coalesce(p_at, now()), now());
        sp real := case when p_spd >= 0 and p_spd <= 55 and coalesce(p_acc, 999) <= 40 then p_spd end;
begin
  select * into l from track_live where member_id = p_member;
  if l.member_id is null or l.until <= now() then delete from track_live where member_id = p_member; return 'stopped'; end if;
  if not private.track_ok(p_lat, p_lng) then return 'ok'; end if;
  if t0 - l.at < interval '3 seconds' then return 'ok'; end if;            -- too frequent, or older than what we have
  d := private.dist_m(l.lat, l.lng, p_lat, p_lng);
  dt := extract(epoch from t0 - l.moved_at);
  if d >= 25 and coalesce(p_acc, 999) <= 40 then
    ok := dt > 0 and dt <= 900 and d / dt <= 55;   -- believable: under 200 km/h, and not after a long gap
    mv := least(dt, greatest(45, d / 2));          -- moving time for this stretch (file 104)
    seg := case when ok and sp is null then least(d / greatest(mv, 1), 55)::real end;
    if ok then
      insert into track_stats (member_id, km) values (p_member, round((d / 1000)::numeric, 2))
      on conflict (member_id) do update set km = track_stats.km + round((d / 1000)::numeric, 2), updated_at = now();
    end if;
    update track_live set lat = p_lat, lng = p_lng, acc = p_acc, spd = p_spd, hdg = p_hdg, at = t0, moved_at = t0,
      top_spd = greatest(top_spd, coalesce(sp, 0), coalesce(seg, 0)),
      ride_km = ride_km + case when ok then (d / 1000)::real else 0 end,
      move_s = move_s + case when ok then mv::real else 0 end
    where member_id = p_member;
    if l.ride_id is not null then
      begin
        insert into track_points (ride_id, lat, lng, spd, t) values (l.ride_id, p_lat, p_lng, sp, t0);
        update track_rides set last_at = greatest(last_at, t0),
          km = km + case when ok then (d / 1000)::real else 0 end,
          move_s = move_s + case when ok then mv::real else 0 end,
          top_spd = greatest(top_spd, coalesce(sp, 0), coalesce(seg, 0))
        where id = l.ride_id;
      exception when others then null;   -- ride lines never block sharing
      end;
    end if;
  elsif d >= 25 or coalesce(p_acc, 999) < coalesce(l.acc, 999) then
    update track_live set lat = p_lat, lng = p_lng, acc = p_acc, spd = p_spd, hdg = p_hdg, at = t0, moved_at = t0,
      top_spd = greatest(top_spd, coalesce(sp, 0)) where member_id = p_member;
  else
    update track_live set spd = p_spd, hdg = coalesce(p_hdg, hdg), at = t0, top_spd = greatest(top_spd, coalesce(sp, 0)) where member_id = p_member;   -- still here
  end if;
  return 'ok';
end $$;
revoke execute on function private.track_ping_at(bigint, double precision, double precision, real, real, real, timestamptz) from public, anon, authenticated;

create or replace function private.track_ping_m(p_member bigint, p_lat double precision, p_lng double precision, p_acc real, p_spd real, p_hdg real)
returns text language sql security definer set search_path = public, private as $$
  select private.track_ping_at(p_member, p_lat, p_lng, p_acc, p_spd, p_hdg, now());
$$;
revoke execute on function private.track_ping_m(bigint, double precision, double precision, real, real, real) from public, anon, authenticated;

create or replace function public.track_ping_batch(p_key text, p_pts jsonb) returns text
language plpgsql security definer set search_path = public, private as $$
declare mid bigint; x jsonb; r text; n int := 0;
begin
  if length(coalesce(p_key, '')) < 40 then return 'stopped'; end if;
  if jsonb_typeof(p_pts) <> 'array' or jsonb_array_length(p_pts) > 260 then return 'ok'; end if;
  select l.member_id into mid from track_live l join members m on m.id = l.member_id
  where l.ping_token = p_key and l.until > now() and m.status = 'active';
  if mid is null then return 'stopped'; end if;
  for x in select e from jsonb_array_elements(p_pts) with ordinality t(e, o) order by (e->>0)::numeric desc, o loop   -- oldest first
    r := private.track_ping_at(mid, (x->>1)::float8, (x->>2)::float8, (x->>3)::real, (x->>4)::real, (x->>5)::real,
                               now() - make_interval(secs => least(greatest(coalesce((x->>0)::numeric, 0), 0), 7200)::float8));
    if r = 'stopped' then return r; end if;
  end loop;
  -- the phone just spoke to us: "last seen" is now, even when the last fix is a few seconds old
  update track_live set at = now() where member_id = mid and at < now() and at > now() - interval '2 minutes';
  return case when (select at from private.track_watch where id = 1) > now() - interval '75 seconds' then 'ok' else 'idle' end;
end $$;
revoke execute on function public.track_ping_batch(text, jsonb) from public;
grant execute on function public.track_ping_batch(text, jsonb) to anon, authenticated;

-- reading the riders map marks it as watched (added to the functions as they are now, nothing else in them changes)
do $$ declare f text; src text; begin
  foreach f in array array['public.track_pos()', 'public.track_view()'] loop
    src := pg_get_functiondef(f::regprocedure);
    if position('track_seen' in src) = 0 then
      execute regexp_replace(src, E'\nbegin\r?\n', E'\nbegin\n  perform private.track_seen();\n');
    end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
