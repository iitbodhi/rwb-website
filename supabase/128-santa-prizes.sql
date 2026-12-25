-- 128-santa-prizes.sql (Dec 25 2026, Bodhi): the secret Christmas surprise (knock Santa off his bike) can drop a real gift.
-- 3 x Rs 100 fuel, 5 x RWB Cap, 15 x RWB Keychain. The database decides everything: when Santa falls, who wins, how many are left.
--   santa_hit()   a snowball hit Santa on his bike -> {next:true} means the next hit topples him (about 4%, x0.4 to x2 by activity)
--   santa_open()  he fell -> null (no gift) or the win {id, prize, label, code}. Works only after santa_hit said next.
--   santa_mine()  the rider's own wins; santa_claim(id) notes that they tapped Claim
--   admin_santa() stock + winners with codes; admin_santa_given(id, yes)
-- Activity score 0-100 (private.santa_score): only counts, never what's inside. Blood group, emergency contact and documents are not used.
-- Each earlier win cuts the next chance to 15% of what it was. Admins (they run it) and the Google review account can't win.
-- Ends 27 Dec 2026 midnight IST. Settings: private.config santa_topple, santa_cut. Safe to run twice.
create table if not exists private.santa_prizes (key text primary key, label text not null, total int not null, remaining int not null check (remaining >= 0), chance numeric not null);
insert into private.santa_prizes values ('fuel','₹100 fuel',3,3,.05), ('cap','RWB Cap',5,5,.15), ('keychain','RWB Keychain',15,15,.35) on conflict (key) do nothing;
create table if not exists private.santa_state (member_id bigint primary key references public.members(id) on delete cascade, lucky boolean not null default false, last_hit timestamptz, day date, hits int not null default 0, falls int not null default 0);
create table if not exists private.santa_wins (id bigint generated always as identity primary key, member_id bigint not null references public.members(id) on delete cascade, prize text not null references private.santa_prizes(key), code text not null unique, won_at timestamptz not null default now(), claimed_at timestamptz, given_at timestamptz, given_by text);
create index if not exists santa_wins_member on private.santa_wins (member_id);
alter table private.santa_prizes enable row level security; alter table private.santa_state enable row level security; alter table private.santa_wins enable row level security;
revoke all on private.santa_prizes, private.santa_state, private.santa_wins from public, anon, authenticated;

create or replace function private.santa_score(p_member bigint) returns int
language sql stable security definer set search_path = public, private as $$
  select (case when m.avatar_url is not null then 10 else 0 end + case when m.vrn_verified then 6 else 0 end
    + case when coalesce(m.locality, '') <> '' then 4 else 0 end + case when m.dob is not null then 4 else 0 end
    + case when m.odo_date > current_date - 14 then 10 else 0 end
    + least(18, 3 * (select count(*) from track_days t where t.member_id = m.id and t.day > current_date - 60))
    + least(16, 4 * (select count(*) from fuel_logs f where f.user_id = m.user_id and f.created_at > now() - interval '60 days'))
    + least(12, 6 * (select count(*) from service_records r where r.user_id = m.user_id and r.created_at > now() - interval '180 days'))
    + least(12, (select count(*) from ride_parts p where p.user_id = m.user_id))
    + least(8, 4 * (select count(*) from event_rsvps e where e.user_id = m.user_id and e.updated_at > now() - interval '120 days')))::int
  from members m where m.id = p_member;
$$;
create or replace function private.santa_mult(p_member bigint) returns numeric language sql stable security definer set search_path = public, private as $$
  select .4 + 1.6 * coalesce(private.santa_score(p_member), 0) / 100.0;
$$;
create or replace function private.santa_me() returns members language sql stable security definer set search_path = public, private as $$
  select m.* from members m where m.user_id = (select auth.uid()) and m.status = 'active' limit 1;
$$;

create or replace function public.santa_hit() returns json
language plpgsql security definer set search_path = public, private as $$
declare me members := private.santa_me(); s private.santa_state; d date := (now() at time zone 'Asia/Kolkata')::date; base numeric; luck boolean;
begin
  if me.id is null or now() >= timestamptz '2026-12-28 00:00+05:30' then return json_build_object('next', false); end if;
  insert into private.santa_state (member_id) values (me.id) on conflict do nothing;
  select * into s from private.santa_state where member_id = me.id for update;
  if s.lucky then return json_build_object('next', true); end if;
  if s.last_hit > now() - interval '15 seconds' or (s.day = d and s.hits >= 40) then return json_build_object('next', false); end if;   -- Santa rides past every ~40 s
  base := coalesce((select value::numeric from private.config where key = 'santa_topple'), .04);
  luck := random() < base * private.santa_mult(me.id);
  update private.santa_state set lucky = luck, last_hit = now(), day = d, hits = case when day = d then hits + 1 else 1 end where member_id = me.id;
  return json_build_object('next', luck);
end $$;

create or replace function public.santa_open() returns json
language plpgsql security definer set search_path = public, private as $$
declare me members := private.santa_me(); p record; k numeric; r numeric := random(); acc numeric := 0; c text; w private.santa_wins; abc text := 'ACDEFGHJKLMNPQRTUVWXY34679';
begin
  if me.id is null or now() >= timestamptz '2026-12-28 00:15+05:30' then return null; end if;
  update private.santa_state set lucky = false, falls = falls + 1 where member_id = me.id and lucky;
  if not found then return null; end if;
  if me.role in ('admin', 'superadmin') or lower(me.email) in (select lower(username) from private.review_login) then return null; end if;
  k := private.santa_mult(me.id) * power(coalesce((select value::numeric from private.config where key = 'santa_cut'), .15), (select count(*) from private.santa_wins where member_id = me.id));
  k := least(k, .9 / (select sum(chance) from private.santa_prizes));
  for p in select * from private.santa_prizes order by chance loop
    acc := acc + p.chance * k;
    if r < acc then
      update private.santa_prizes set remaining = remaining - 1 where key = p.key and remaining > 0;
      if not found then return null; end if;   -- that gift is finished
      loop
        select 'RWB-' || string_agg(substr(abc, 1 + get_byte(b, i) % length(abc), 1), '' order by i) into c from (select extensions.gen_random_bytes(6) b) x, generate_series(0, 5) i;
        exit when not exists (select 1 from private.santa_wins where code = c);
      end loop;
      insert into private.santa_wins (member_id, prize, code) values (me.id, p.key, c) returning * into w;
      begin
        insert into notifications (kind, title, body, url, audience, target_user) values ('personal', '🎁 Santa dropped you a gift: ' || p.label || '!', 'Your code: ' || c || '. Tap to claim it in the RWB WhatsApp group.', '#my-prizes', 'user', me.user_id);
        insert into notifications (kind, title, body, url, audience) values ('admin', '🎅 ' || me.full_name || ' won ' || p.label, 'Code ' || c || '. ' || (select remaining from private.santa_prizes where key = p.key) || ' left. See Admin → Prizes.', '#admin/prizes', 'admins');
      exception when others then raise warning 'santa note: %', sqlerrm; end;
      return json_build_object('id', w.id, 'prize', p.key, 'label', p.label, 'code', c);
    end if;
  end loop;
  return null;
end $$;

create or replace function public.santa_mine() returns json language sql stable security definer set search_path = public, private as $$
  select coalesce(json_agg(json_build_object('id', w.id, 'prize', w.prize, 'label', p.label, 'code', w.code, 'won_at', w.won_at, 'given', w.given_at is not null) order by w.id desc), '[]')
  from private.santa_wins w join private.santa_prizes p on p.key = w.prize where w.member_id = (private.santa_me()).id;
$$;
create or replace function public.santa_claim(p_id bigint) returns void language sql security definer set search_path = public, private as $$
  update private.santa_wins set claimed_at = coalesce(claimed_at, now()) where id = p_id and member_id = (private.santa_me()).id;
$$;
create or replace function public.admin_santa() returns json language plpgsql stable security definer set search_path = public, private as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  return json_build_object('stock', (select json_agg(json_build_object('label', label, 'total', total, 'left', remaining) order by chance) from private.santa_prizes),
    'wins', (select coalesce(json_agg(json_build_object('id', w.id, 'member_id', m.id, 'name', m.full_name, 'phone', m.phone, 'label', p.label, 'code', w.code, 'won_at', w.won_at, 'claimed_at', w.claimed_at, 'given_at', w.given_at, 'given_by', w.given_by) order by w.id desc), '[]')
      from private.santa_wins w join members m on m.id = w.member_id join private.santa_prizes p on p.key = w.prize));
end $$;
create or replace function public.admin_santa_given(p_id bigint, p_yes boolean) returns void language plpgsql security definer set search_path = public, private as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  update private.santa_wins set given_at = case when p_yes then now() end, given_by = case when p_yes then (private.santa_me()).full_name end where id = p_id;
end $$;

revoke all on function private.santa_score(bigint), private.santa_mult(bigint), private.santa_me() from public, anon, authenticated;
revoke all on function public.santa_hit(), public.santa_open(), public.santa_mine(), public.santa_claim(bigint), public.admin_santa(), public.admin_santa_given(bigint, boolean) from public, anon;
grant execute on function public.santa_hit(), public.santa_open(), public.santa_mine(), public.santa_claim(bigint), public.admin_santa(), public.admin_santa_given(bigint, boolean) to authenticated;
notify pgrst, 'reload schema';
