-- 108-store-edits.sql (Nov 29 2026)
-- MotoMart's curated Accessories live in a static file on roninwb.in (app/data/store.json), not in Supabase.
-- Admins and coordinators can now edit or delete those items in the app. Only the CHANGES are kept here
-- (a few small text rows): store_edits.data holds the changed fields, hidden = deleted.
-- Photos uploaded for accessories are NOT stored in Supabase: the guides-media function puts them on GitHub
-- (rwb-media, served by jsDelivr) and logs them in private.mm_media so they can be removed later.
-- Safe to run twice.

create table if not exists public.store_edits (
  id text primary key check (id ~ '^c[0-9]+$'),
  data jsonb not null default '{}'::jsonb,
  hidden boolean not null default false,
  updated_by uuid default auth.uid(),
  updated_at timestamptz not null default now()
);
alter table public.store_edits enable row level security;
drop policy if exists store_edits_read on public.store_edits;
create policy store_edits_read on public.store_edits for select using (true);   -- the app, roninwb.in and Pookie read it
grant select on public.store_edits to anon, authenticated;
revoke insert, update, delete on public.store_edits from anon, authenticated;

-- admins and coordinators: save the changed fields of a curated item (n name, c category, s type, p price, d details, l link, m picture), or hide it
create or replace function public.store_edit(p_id text, p_data jsonb, p_hidden boolean default false)
returns public.store_edits language plpgsql security definer set search_path = public as $$
declare d jsonb := '{}'::jsonb; r public.store_edits;
begin
  if not public.is_moderator() then raise exception 'Only admins and coordinators can change MotoMart accessories'; end if;
  if p_id !~ '^c[0-9]+$' then raise exception 'Not a curated item'; end if;
  if p_data ? 'n' then d := d || jsonb_build_object('n', left(btrim(p_data->>'n'), 120)); end if;
  if p_data ? 'c' then d := d || jsonb_build_object('c', left(btrim(p_data->>'c'), 60)); end if;
  if p_data ? 's' then d := d || jsonb_build_object('s', nullif(left(btrim(coalesce(p_data->>'s', '')), 40), '')); end if;
  if p_data ? 'p' then
    if (p_data->>'p') !~ '^[0-9]{1,7}(\.[0-9]+)?$' then raise exception 'Check the price'; end if;
    d := d || jsonb_build_object('p', round((p_data->>'p')::numeric));
  end if;
  if p_data ? 'd' then d := d || jsonb_build_object('d', nullif(left(btrim(coalesce(p_data->>'d', '')), 1000), '')); end if;
  if p_data ? 'l' then
    if (p_data->>'l') !~* '^https://' then raise exception 'The product link must start with https://'; end if;
    d := d || jsonb_build_object('l', left(p_data->>'l', 1000));
  end if;
  if p_data ? 'm' then
    if coalesce(p_data->>'m', '') <> '' and (p_data->>'m') !~* '^https://' then raise exception 'The picture link must start with https://'; end if;
    d := d || jsonb_build_object('m', nullif(left(coalesce(p_data->>'m', ''), 1000), ''));
  end if;
  if coalesce(d->>'n', 'x') = '' then raise exception 'Add the product name'; end if;
  insert into public.store_edits (id, data, hidden, updated_by, updated_at)
  values (p_id, d, coalesce(p_hidden, false), auth.uid(), now())
  on conflict (id) do update set data = case when coalesce(p_hidden, false) then store_edits.data else d end,
    hidden = coalesce(p_hidden, false), updated_by = auth.uid(), updated_at = now()
  returning * into r;
  return r;
end $$;
revoke all on function public.store_edit(text, jsonb, boolean) from public, anon;
grant execute on function public.store_edit(text, jsonb, boolean) to authenticated;

-- accessory photos saved on GitHub by guides-media (op mm_photo); only that function writes here
create table if not exists private.mm_media (
  path text primary key,
  sha text not null,
  url text not null unique,
  bytes int,
  added_by uuid,
  added_at timestamptz not null default now()
);

-- the function reaches the log through these two (service role only; the private schema isn't on the API)
create or replace function public.mm_media_add(p_path text, p_sha text, p_url text, p_bytes int, p_by uuid)
returns void language sql security definer set search_path = public as $$
  insert into private.mm_media (path, sha, url, bytes, added_by) values (p_path, p_sha, p_url, p_bytes, p_by)
  on conflict (path) do update set sha = excluded.sha, url = excluded.url;
$$;
create or replace function public.mm_media_take(p_url text)
returns table (path text, sha text) language sql security definer set search_path = public as $$
  delete from private.mm_media m where m.url = p_url returning m.path, m.sha;
$$;
revoke all on function public.mm_media_add(text, text, text, int, uuid) from public, anon, authenticated;
revoke all on function public.mm_media_take(text) from public, anon, authenticated;
grant execute on function public.mm_media_add(text, text, text, int, uuid) to service_role;
grant execute on function public.mm_media_take(text) to service_role;

notify pgrst, 'reload schema';
