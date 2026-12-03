-- 120-track-event-calls.sql (3 Dec 2026, Bodhi): riders on the same RWB event can call each other from Track
-- (phone app rider sheet, "Start ride on phone" Riders panel, bike screen rider card), like the RWB team can.
-- Before: track_view gave phone numbers to the team only. Now a member also gets the number of every rider sharing
-- on an event the member is riding (sharing on it) or Going to while it's on (3 h before start to 3 h after end).
-- RWB FAM still get no numbers here (they have their own rider's number on FAM Home). Safe to run twice.

create or replace function private.my_ride_events(p_member bigint)
returns bigint[] language sql stable security definer set search_path = public, private as $$
  select coalesce(array_agg(distinct e), '{}') from (
    select t.ev as e from private.track_rows() t where t.member_id = p_member and t.ev is not null
    union
    select ev.id from events ev join members x on x.id = p_member
    where ev.status = 'live'
      and now() between ev.starts_at - interval '3 hours' and coalesce(ev.ends_at, ev.starts_at + interval '12 hours') + interval '3 hours'
      and exists (select 1 from event_rsvps r where r.event_id = ev.id and r.user_id = x.user_id and r.status = 'going')
  ) s
$$;
revoke all on function private.my_ride_events(bigint) from public, anon, authenticated;

create or replace function public.track_view()
returns jsonb language plpgsql security definer set search_path = public, private as $function$
declare m members; f fam_members; staff boolean := false; rev bigint; evs bigint[] := '{}';
begin
  delete from track_live where until <= now();
  select * into m from members where user_id = (select auth.uid()) and status = 'active';
  if m.id is null then
    select * into f from fam_members where user_id = (select auth.uid());
    if f.id is null or not private.fam_ok() then raise exception 'Members only'; end if;
    select t.ev into rev from private.track_rows() t where t.member_id = f.member_id;
    return jsonb_build_object(
      'riders', coalesce((select jsonb_agg((t.info - '_phone') || jsonb_build_object('me', false, 'mine', t.member_id = f.member_id, 'phone', null)
          order by (t.member_id = f.member_id) desc, t.info->>'name')
        from private.track_rows() t where t.member_id = f.member_id or (rev is not null and t.ev = rev)), '[]'::jsonb),
      'sos', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'member_id', s.member_id, 'name', x.full_name, 'nick', x.nickname, 'avatar', x.avatar_url,
          'lat', s.lat, 'lng', s.lng, 'acc', s.acc, 'at', s.at, 'me', false, 'phone', null))
        from track_sos s join members x on x.id = s.member_id where s.member_id = f.member_id and s.resolved_at is null and s.at > now() - interval '24 hours'), '[]'::jsonb),
      'staff', false, 'fam', true, 'rider', f.member_id, 'now', now());
  end if;
  staff := m.role in ('coordinator', 'admin', 'superadmin');
  if not staff then evs := private.my_ride_events(m.id); end if;
  return jsonb_build_object(
    'riders', coalesce((select jsonb_agg((t.info - '_phone') || jsonb_build_object('me', t.member_id = m.id,
          'phone', case when staff or (t.ev is not null and t.ev = any(evs)) then t.info->>'_phone' end)
        order by t.info->>'name')
      from private.track_rows() t), '[]'::jsonb),
    'sos', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'member_id', s.member_id, 'name', x.full_name, 'nick', x.nickname, 'avatar', x.avatar_url,
        'lat', s.lat, 'lng', s.lng, 'acc', s.acc, 'at', s.at, 'me', s.member_id = m.id,
        'phone', case when staff or (cardinality(evs) > 0 and private.my_ride_events(s.member_id) && evs) then x.phone end) order by s.at desc)
      from track_sos s join members x on x.id = s.member_id where s.resolved_at is null and s.at > now() - interval '24 hours'), '[]'::jsonb),
    'staff', staff, 'now', now());
end $function$;

-- My recent rides (Bodhi, 3 Dec 2026: "my rides aren't in the playback"): your OWN rides now show from 0.2 km (others
-- still from 1 km), and your own line plays back whole: the 300 m start/end privacy trim is only for other people
-- (a short ride near home was cut to almost nothing, e.g. ride 57: 1.8 km, all within ~800 m of home).
create or replace function public.track_rides_today()
returns jsonb language plpgsql stable security definer set search_path = public, private as $function$
declare m members; fm bigint; evs bigint[];
begin
  select * into m from members where user_id = (select auth.uid()) and status = 'active';
  if m.id is null then
    if not private.fam_ok() then return '[]'::jsonb; end if;
    select f.member_id into fm from fam_members f where f.user_id = (select auth.uid()) and f.approved limit 1;
    select coalesce(array_agg(distinct e.id), '{}') into evs
      from track_rides r cross join lateral private.track_ride_event(r.id) e
      where r.member_id = fm and r.last_at > now() - interval '48 hours' and e.id is not null;
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'member_id', r.member_id, 'name', x.full_name, 'nick', x.nickname, 'avatar', x.avatar_url,
      'started_at', r.started_at, 'ended_at', r.last_at, 'km', round(r.km::numeric, 1), 'move_s', round(r.move_s),
      'top_spd', case when m.id is null then null else r.top_spd end,
      'event_id', e.id, 'event', e.title, 'me', m.id is not null and r.member_id = m.id) order by r.last_at desc)
    from track_rides r
    join members x on x.id = r.member_id and x.status = 'active'
    left join lateral private.track_ride_event(r.id) e on true
    where r.last_at > now() - interval '48 hours'
      and (r.km >= 1 or (m.id is not null and r.member_id = m.id and r.km >= 0.2))
      and not exists (select 1 from track_live l where l.ride_id = r.id and l.until > now())
      and (m.id is not null or r.member_id = fm or e.id = any(evs))), '[]'::jsonb);
end $function$;

create or replace function public.track_ride_lines(p_ride bigint default null, p_event bigint default null)
returns jsonb language plpgsql stable security definer set search_path = public, private as $function$
declare m members; fm bigint; evs bigint[];
begin
  select * into m from members where user_id = (select auth.uid()) and status = 'active';
  if m.id is null then
    if not private.fam_ok() then raise exception 'Members only'; end if;
    select f.member_id into fm from fam_members f where f.user_id = (select auth.uid()) and f.approved limit 1;
    select coalesce(array_agg(distinct e.id), '{}') into evs
      from track_rides r cross join lateral private.track_ride_event(r.id) e
      where r.member_id = fm and r.last_at > now() - interval '48 hours' and e.id is not null;
  end if;
  return coalesce((select jsonb_agg(z.o order by z.started_at) from (
    select r.started_at, jsonb_build_object('id', r.id, 'member_id', r.member_id, 'name', x.full_name, 'nick', x.nickname, 'avatar', x.avatar_url,
      'started_at', r.started_at, 'ended_at', r.last_at, 'km', round(r.km::numeric, 1), 'move_s', round(r.move_s),
      'top_spd', case when m.id is null then null else r.top_spd end,
      'event_id', e.id, 'event', e.title, 'me', m.id is not null and r.member_id = m.id,
      't0', floor(extract(epoch from r.started_at)),
      'pts', coalesce((
        select jsonb_agg(jsonb_build_array(round(q.lat::numeric, 5), round(q.lng::numeric, 5), floor(extract(epoch from q.t - r.started_at)), round(coalesce(q.spd, 0) * 3.6)) order by q.t)
        from (
          select k.*, row_number() over (order by k.t) n, count(*) over () c from (
            select p.* from track_points p,
              lateral (select a.lat, a.lng from track_points a where a.ride_id = r.id order by a.t limit 1) s,
              lateral (select b.lat, b.lng from track_points b where b.ride_id = r.id order by b.t desc limit 1) f
            where p.ride_id = r.id
              and ((m.id is not null and r.member_id = m.id)
                   or (private.dist_m(s.lat, s.lng, p.lat, p.lng) > 300 and private.dist_m(f.lat, f.lng, p.lat, p.lng) > 300))) k) q
        where q.c <= 900 or q.n % ceil(q.c / 900.0)::int = 0 or q.n = q.c), '[]'::jsonb)) o
    from track_rides r
    join members x on x.id = r.member_id and x.status = 'active'
    left join lateral private.track_ride_event(r.id) e on true
    where r.last_at > now() - interval '48 hours'
      and (r.km >= 1 or (m.id is not null and r.member_id = m.id and r.km >= 0.2))
      and not exists (select 1 from track_live l where l.ride_id = r.id and l.until > now())
      and (r.id = p_ride or (p_event is not null and e.id = p_event))
      and (m.id is not null or r.member_id = fm or e.id = any(evs))) z), '[]'::jsonb);
end $function$;

notify pgrst, 'reload schema';
