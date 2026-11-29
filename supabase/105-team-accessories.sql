-- 105 · MotoMart: accessories need no approval, and the team has no posting limits.
-- Safe to run more than once.
--
-- In plain words:
-- 1. New accessories (kind 'new') posted by admins OR coordinators go live at once. No approval.
--    Coordinators can also edit, hide or delete their own accessory posts without another person checking.
-- 2. Admins and coordinators have no limits: no "8 active posts", no "5 a day".
-- 3. Unchanged: members' Pre-owned posts still need approval and keep their limits (8 active, 5 a day),
--    and coordinators' RWB Merch still waits for an admin or another coordinator.

create or replace function public.listings_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  adm boolean := is_admin();
  modr boolean := is_moderator();
  judge boolean;   -- may approve / reject / change anything on this post
begin
  if tg_op = 'INSERT' then
    new.user_id := me; new.created_at := now(); new.updated_at := now(); new.reject_reason := null;
    new.kind := coalesce(new.kind, 'used');
    if new.kind in ('new','merch') and not modr then raise exception 'Only admins and coordinators can list accessories and merch'; end if;
    if not modr then   -- limits are for members only; admins and coordinators can post as many as they need
      if (select count(*) from listings where user_id = me and status in ('pending','live')) >= 8 then
        raise exception 'You already have 8 posts on MotoMart. Mark one sold or delete one first.';
      end if;
      if (select count(*) from listings where user_id = me and created_at > now() - interval '1 day') >= 5 then
        raise exception 'That''s 5 posts today. Please post the rest tomorrow.';
      end if;
    end if;
    if adm or (modr and new.kind = 'new') then   -- admins: live at once; coordinators' accessories too (file 105)
      new.status := case when new.status = 'sold' and new.kind = 'merch' then 'sold' else 'live' end;
      new.published_at := now();
    else          -- members and coordinators: an admin or another coordinator approves it
      new.status := 'pending'; new.published_at := null;
    end if;
    new.sold_at := case when new.status = 'sold' then now() end;
    return new;
  end if;

  judge := adm or (modr and (old.user_id is distinct from me or old.kind = 'new'));   -- accessories need no approval, so coordinators manage their own
  new.user_id := old.user_id; new.created_at := old.created_at; new.updated_at := now();
  new.kind := old.kind;                                   -- a post can't switch between used / new / merch
  if old.kind in ('new','merch') and not modr then raise exception 'Only admins and coordinators can change this'; end if;
  if new.kind = 'new' and new.status = 'sold' then raise exception 'Accessories can''t be marked sold. Edit or delete the listing instead.'; end if;
  if not judge then
    new.published_at := old.published_at;
    if old.status = 'rejected' or (old.status = 'pending' and new.status = 'pending') then
      new.status := 'pending'; new.reject_reason := null;
    elsif new.status is distinct from old.status
          and not (old.status in ('live','sold') and new.status in ('live','sold')) then
      raise exception 'This post is waiting for approval by an admin or another coordinator';
    else
      new.reject_reason := old.reject_reason;
    end if;
  end if;
  if new.status = 'live' and old.published_at is null then new.published_at := now(); end if;
  if new.status <> 'rejected' then new.reject_reason := null; end if;
  if new.status = 'sold' then new.sold_at := coalesce(case when old.status = 'sold' then old.sold_at end, now()); else new.sold_at := null; end if;
  return new;
end $$;
drop trigger if exists listings_guard on public.listings;
create trigger listings_guard before insert or update on public.listings
  for each row execute function public.listings_guard();

notify pgrst, 'reload schema';
