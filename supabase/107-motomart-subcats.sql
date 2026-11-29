-- 107-motomart-subcats.sql (Nov 29 2026)
-- MotoMart sub-categories: Riding jackets → Mesh / Touring / Waterproof …, Helmets → Full face / Modular …,
-- Tyres → Front / Rear …  The list itself lives in the app (SUBCATS in app.js); this only stores the pick.
-- Posts without one are placed by the app from their name. Safe to run twice.

alter table public.listings add column if not exists subcat text;

do $$ begin
  alter table public.listings add constraint listings_subcat_len check (subcat is null or length(subcat) <= 40);
exception when duplicate_object then null; end $$;

notify pgrst, 'reload schema';
