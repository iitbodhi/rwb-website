-- 126: Google Play reviewer sign-in (25 Dec 2026; safe to run twice).
-- Build 76 was rejected ("We can't get past two-step verification"): the review account is a Gmail, so Google asked its own
-- tester to approve on a phone. This gives that ONE account a username + password inside the RWB App, through the
-- review-login Edge Function. Email sign-in stays off in Supabase, so nobody else can make or use a password.
-- OFF until Bodhi sets a password in the SQL Editor:   select private.review_password('the password');
-- Off again:                                           select private.review_password(null);
-- Only a bcrypt hash is kept. This repo is public: never write the password in it.
create table if not exists private.review_login (
  id int primary key default 1 check (id = 1),
  username text not null,
  hash text,
  set_at timestamptz,
  bad int not null default 0,
  bad_from timestamptz
);
insert into private.review_login (id, username) values (1, 'rwb.playreview@gmail.com') on conflict (id) do nothing;
alter table private.review_login enable row level security;
revoke all on private.review_login from public, anon, authenticated;

create or replace function private.review_password(p text) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if p is null then
    update private.review_login set hash = null, set_at = now(), bad = 0, bad_from = null where id = 1;
    return 'Reviewer sign-in is OFF';
  end if;
  if length(p) < 12 or length(p) > 60 or p !~ '^[A-Za-z0-9]+$' then
    raise exception 'Use 12 to 60 letters and numbers, no spaces or symbols';
  end if;
  update private.review_login set hash = extensions.crypt(p, extensions.gen_salt('bf', 10)), set_at = now(), bad = 0, bad_from = null where id = 1;
  return 'Reviewer sign-in is ON';
end $$;
revoke all on function private.review_password(text) from public, anon, authenticated;

-- Right username + password → the account's email; else null. 20 wrong tries within 15 minutes pause it for the rest of them.
-- Only a plain member can ever be opened this way (never an admin or coordinator).
create or replace function public.review_login_check(p_user text, p_pass text) returns text
language plpgsql security definer set search_path = '' as $$
declare r private.review_login;
begin
  select * into r from private.review_login where id = 1 for update;
  if r.hash is null then return null; end if;
  if r.bad_from is null or r.bad_from < now() - interval '15 minutes' then
    update private.review_login set bad = 0, bad_from = now() where id = 1; r.bad := 0;
  end if;
  if r.bad >= 20 then return null; end if;
  if lower(trim(coalesce(p_user, ''))) <> r.username or extensions.crypt(left(trim(coalesce(p_pass, '')), 60), r.hash) <> r.hash then
    update private.review_login set bad = bad + 1 where id = 1;
    return null;
  end if;
  if not exists (select 1 from public.members m join auth.users u on u.id = m.user_id
                 where lower(u.email) = r.username and m.role = 'member' and m.status = 'active') then return null; end if;
  update private.review_login set bad = 0, bad_from = null where id = 1;
  return r.username;
end $$;
revoke all on function public.review_login_check(text, text) from public, anon, authenticated;
grant execute on function public.review_login_check(text, text) to service_role;

notify pgrst, 'reload schema';
