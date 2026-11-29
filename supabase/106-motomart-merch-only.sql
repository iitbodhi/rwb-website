-- 106 · roninwb.in's home page shows only RWB Merch, so it asks for merch only.
-- Since Nov 29 2026 MotoMart holds ~320 team-picked accessories, and public_motomart() (all accessories + merch)
-- grew to ~160 KB. The home page was downloading all of it for every visitor just to show a few merch items.
-- public_motomart_kind('merch') returns the same shape with only that kind. public_motomart() is unchanged
-- (accessories.html and Pookie still use it). Safe to run more than once.

create or replace function public.public_motomart_kind(p_kind text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(jsonb_build_object(
        'id', l.id, 'kind', l.kind, 'name', l.product_name, 'category', l.category, 'price', l.price,
        'description', l.details, 'link', case when l.coming_soon then null else l.link end,
        'image_url', l.image_url, 'photo', l.photos[1], 'status', l.status, 'soon', l.coming_soon)
        order by (l.status = 'sold'), l.price)
      from listings l
      where l.kind = p_kind and p_kind in ('new','merch') and l.status in ('live','sold')), '[]'::jsonb),
    'used_count', (select count(*) from listings where kind = 'used' and status = 'live'));
$$;
revoke execute on function public.public_motomart_kind(text) from public;
grant execute on function public.public_motomart_kind(text) to anon, authenticated;

notify pgrst, 'reload schema';
