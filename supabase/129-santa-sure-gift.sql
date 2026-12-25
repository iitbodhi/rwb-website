-- 129-santa-sure-gift.sql (Dec 25 2026, Bodhi): Santa is harder to topple, but every fall gives a gift.
-- All the luck is now in santa_hit(): santa_topple (2%) x 0.4-2 by activity x 0.15 per earlier win. "next" is said only while a gift is free
-- (left minus the riders already told "next"), so a gift is held for each of them. santa_open() then always gives one, picked by weight among what's
-- left (keychain most often, fuel rarest). Admins and the Google review account can't win, so Santa never falls for them. Safe to run twice.
insert into private.config (key, value) values ('santa_topple', '0.02') on conflict (key) do update set value = excluded.value;
create or replace function public.santa_hit() returns json
language plpgsql security definer set search_path = public, private as $$
declare me members := private.santa_me(); s private.santa_state; d date := (now() at time zone 'Asia/Kolkata')::date; p numeric; luck boolean;
begin
  if me.id is null or now() >= timestamptz '2026-12-28 00:00+05:30' then return json_build_object('next', false); end if;
  insert into private.santa_state (member_id) values (me.id) on conflict do nothing;
  select * into s from private.santa_state where member_id = me.id for update;
  if s.lucky then return json_build_object('next', true); end if;
  if s.last_hit > now() - interval '6 seconds' or (s.day = d and s.hits >= 150) then return json_build_object('next', false); end if;
  p := coalesce((select value::numeric from private.config where key = 'santa_topple'), .02) * private.santa_mult(me.id)
    * power(coalesce((select value::numeric from private.config where key = 'santa_cut'), .15), (select count(*) from private.santa_wins where member_id = me.id));
  luck := random() < p and me.role not in ('admin', 'superadmin') and not exists (select 1 from private.review_login where lower(username) = lower(me.email));
  if luck then
    perform pg_advisory_xact_lock(20261225);
    luck := (select sum(remaining) from private.santa_prizes) > (select count(*) from private.santa_state where lucky);
  end if;
  update private.santa_state set lucky = luck, last_hit = now(), day = d, hits = case when day = d then hits + 1 else 1 end where member_id = me.id;
  return json_build_object('next', luck);
end $$;
create or replace function public.santa_open() returns json
language plpgsql security definer set search_path = public, private as $$
declare me members := private.santa_me(); p private.santa_prizes; r numeric; c text; w private.santa_wins; abc text := 'ACDEFGHJKLMNPQRTUVWXY34679';
begin
  if me.id is null then return null; end if;
  perform pg_advisory_xact_lock(20261225);
  update private.santa_state set lucky = false, falls = falls + 1 where member_id = me.id and lucky;
  if not found then   -- the answer got lost on the way (weak signal): the same gift again
    return (select json_build_object('id', x.id, 'prize', x.prize, 'label', z.label, 'code', x.code) from private.santa_wins x join private.santa_prizes z on z.key = x.prize
      where x.member_id = me.id and x.won_at > now() - interval '10 minutes' order by x.id desc limit 1);
  end if;
  if me.role in ('admin', 'superadmin') then return null; end if;
  r := random() * (select sum(chance) from private.santa_prizes where remaining > 0);
  for p in select * from private.santa_prizes where remaining > 0 order by chance loop r := r - p.chance; exit when r < 0; end loop;
  if p.key is null then return null; end if;
  update private.santa_prizes set remaining = remaining - 1 where key = p.key;
  loop
    select 'RWB-' || string_agg(substr(abc, 1 + get_byte(b, i) % length(abc), 1), '' order by i) into c from (select extensions.gen_random_bytes(6) b) x, generate_series(0, 5) i;
    exit when not exists (select 1 from private.santa_wins where code = c);
  end loop;
  insert into private.santa_wins (member_id, prize, code) values (me.id, p.key, c) returning * into w;
  begin
    insert into notifications (kind, title, body, url, audience, target_user) values ('personal', '🎁 Santa dropped you a gift: ' || p.label || '!', 'Your code: ' || c || '. Tap to claim it in the RWB WhatsApp group.', '#my-prizes', 'user', me.user_id);
    insert into notifications (kind, title, body, url, audience) values ('admin', '🎅 ' || me.full_name || ' won ' || p.label, 'Code ' || c || '. ' || (p.remaining - 1) || ' left. See Admin → Prizes.', '#admin/prizes', 'admins');
  exception when others then raise warning 'santa note: %', sqlerrm; end;
  return json_build_object('id', w.id, 'prize', p.key, 'label', p.label, 'code', c);
end $$;
notify pgrst, 'reload schema';
