-- 133: Attendance and expenses talk to each other (28 Dec 2026, Bodhi)
-- 1. event_people says who came (`attended`: true / false once attendance is marked; null = not marked yet, a guest, or RWB FAM
--    looking), so Add expense lists only the riders who came.
-- 2. Someone marked present who wasn't on the Going list is put on it (no notification), so they can share the costs too.
-- Safe to run twice.

drop function if exists public.event_people(bigint);
create function public.event_people(p_event bigint)
returns table(user_id uuid, member_id bigint, full_name text, nickname text, avatar_url text, status text, guests integer,
              updated_at timestamptz, set_by_name text, on_app boolean, warrior_level smallint, pay_id uuid, attended boolean)
language plpgsql stable security definer set search_path = public, private as $$
declare mod boolean := public.is_moderator(); marked boolean;
begin
  if not (is_member() or private.fam_ok()) then raise exception 'Members only'; end if;
  marked := is_member() and exists (select 1 from event_attendance a where a.event_id = p_event);
  return query
    select x.user_id, x.member_id, x.full_name, x.nickname, x.avatar_url, 'going'::text, x.guests, x.updated_at,
           case when x.set_by is null then null
                when mod then coalesce((select private.disp_name(t.nickname, t.full_name) from members t where t.user_id = x.set_by limit 1), 'RWB team')
                else 'RWB team' end,
           x.on_app, x.warrior_level, x.pay_id,
           case when marked and x.member_id is not null then exists (select 1 from event_attendance a where a.event_id = p_event and a.member_id = x.member_id) end
    from (
      select r.user_id, m.id member_id, m.full_name, m.nickname, m.avatar_url, r.guests, r.updated_at, r.set_by, true on_app, m.warrior_level, r.user_id pay_id
      from event_rsvps r join members m on m.user_id = r.user_id
      where r.event_id = p_event and r.status = 'going'
      union all
      select null::uuid, m.id, m.full_name, m.nickname, m.avatar_url, a.guests, a.updated_at, a.set_by, false, m.warrior_level, p.uid
      from event_added a join members m on m.id = a.member_id left join private.event_payees p on p.event_id = a.event_id and p.member_id = a.member_id
      where a.event_id = p_event
      union all
      select null::uuid, null::bigint, g.name, null, null, 0, g.created_at, g.added_by, false, null::smallint, g.uid
      from private.event_payees g where g.event_id = p_event and g.member_id is null and g.going
    ) x order by x.updated_at;
end $$;
revoke all on function public.event_people(bigint) from public, anon;
grant execute on function public.event_people(bigint) to authenticated;

create or replace function public.event_attend_save(p_event bigint, p_on bigint[], p_off bigint[])
returns table(member_id bigint, full_name text, nickname text, avatar_url text, warrior_level smallint, going boolean, attended boolean)
language plpgsql security definer set search_path = public, private as $$
declare mid bigint; uid uuid; me uuid := (select auth.uid());
begin
  if not public.is_moderator() then raise exception 'Only the RWB team can do this'; end if;
  if coalesce(array_length(p_on, 1), 0) + coalesce(array_length(p_off, 1), 0) > 500 then raise exception 'Too many riders at once'; end if;
  foreach mid in array coalesce(p_off, '{}') loop perform public.event_attend_set(p_event, mid, false); end loop;
  perform set_config('rwb.rsvp_quiet', 'on', true);
  foreach mid in array coalesce(p_on, '{}') loop
    perform public.event_attend_set(p_event, mid, true);
    select m.user_id into uid from members m where m.id = mid;
    if uid is not null then insert into event_rsvps (event_id, user_id, status, guests, set_by) values (p_event, uid, 'going', 0, me) on conflict do nothing;
    else insert into event_added (event_id, member_id, status, guests, set_by) values (p_event, mid, 'going', 0, me) on conflict do nothing; end if;
  end loop;
  perform set_config('rwb.rsvp_quiet', '', true);
  return query select * from public.event_attendance(p_event);
end $$;
revoke all on function public.event_attend_save(bigint, bigint[], bigint[]) from public, anon;
grant execute on function public.event_attend_save(bigint, bigint[], bigint[]) to authenticated;
notify pgrst, 'reload schema';
