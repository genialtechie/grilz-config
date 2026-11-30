-- MAG-212: the per-shop builder version.
--
-- Each shop's published config carries builderVersion ('v1' = the old five-step
-- builder, 'v2' = the new Grill Creator Lab); configs written before the flag
-- read as v1. Flipping is a normal draft → preview → publish: the version on
-- the published config is what customers get, and the previous published
-- version is archived, not deleted — so switching back restores the old
-- builder on the same prices.
--
-- Both publish paths log the flip in tenant_events (who, when, from → to) and
-- the member path enforces the 30-day switch-back window: a shop that flipped
-- to v2 can flip back to v1 inside 30 days; after that, only a platform admin
-- can flip it back (the admin path is itself the override).

-- ---------- 1. tenant_events gains the flip type ----------
do $$
begin
  if exists (
    select 1 from pg_constraint
    where conname = 'tenant_events_type_check' and conrelid = 'public.tenant_events'::regclass
  ) then
    alter table public.tenant_events drop constraint tenant_events_type_check;
  end if;
end $$;
alter table public.tenant_events
  add constraint tenant_events_type_check check (type in ('trial_extended', 'builder_flipped'));

-- ---------- 2. Admin publish (browser): log the flip ----------
-- Admins are the override, so no switch-back window is enforced here.
create or replace function public.publish_config(config_id uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare
  target public.tenant_configs;
  old_version text;
  new_version text;
  had_published boolean;
begin
  select * into target from public.tenant_configs where id = config_id for update;
  if target is null then raise exception 'config not found'; end if;
  if not public.is_platform_admin() then raise exception 'not allowed'; end if;
  if target.status <> 'draft' then raise exception 'only drafts can be published'; end if;
  -- The builder version the shop is on now (configs before the flag read as v1),
  -- and the one this publish flips to.
  select config ->> 'builderVersion' into old_version
    from public.tenant_configs
    where tenant_id = target.tenant_id and status = 'published'
    order by version desc limit 1;
  -- A first publish has no published version to flip from, so nothing is
  -- logged; a new shop created on v2 can still flip back once (no flip on
  -- record). Existence of a published row decides had_published — configs
  -- written before the flag have no builderVersion key, so the key alone
  -- cannot tell a first publish from a flip off a pre-flag v1 config.
  select exists(select 1 from public.tenant_configs where tenant_id = target.tenant_id and status = 'published') into had_published;
  old_version := coalesce(old_version, 'v1');
  new_version := coalesce(target.config ->> 'builderVersion', 'v1');
  update public.tenant_configs set status = 'archived' where tenant_id = target.tenant_id and status = 'published';
  update public.tenant_configs set status = 'published', published_at = now() where id = config_id;
  update public.tenants set published_version = target.version where id = target.tenant_id;
  if had_published and new_version <> old_version then
    insert into public.tenant_events (tenant_id, type, actor, data)
      values (target.tenant_id, 'builder_flipped', auth.uid(),
        jsonb_build_object('from', old_version, 'to', new_version, 'config_version', target.version));
  end if;
  return target.version;
end $$;

-- ---------- 3. Member publish (server, service role): log the flip, enforce the window ----------
create or replace function public.publish_config_service(config_id uuid, final_config jsonb, actor uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare
  target public.tenant_configs;
  old_version text;
  new_version text;
  had_published boolean;
  last_flip timestamptz;
begin
  select * into target from public.tenant_configs where id = config_id for update;
  if target is null then raise exception 'config not found'; end if;
  if target.status <> 'draft' then raise exception 'only drafts can be published'; end if;
  select config ->> 'builderVersion' into old_version
    from public.tenant_configs
    where tenant_id = target.tenant_id and status = 'published'
    order by version desc limit 1;
  -- Existence of a published row decides had_published (see publish_config):
  -- pre-flag configs have no builderVersion key, so the key alone cannot
  -- tell a first publish from a flip off a pre-flag v1 config.
  select exists(select 1 from public.tenant_configs where tenant_id = target.tenant_id and status = 'published') into had_published;
  old_version := coalesce(old_version, 'v1');
  new_version := coalesce(final_config ->> 'builderVersion', 'v1');
  if new_version = 'v1' and old_version = 'v2' then
    -- Switching back: 30 days from the flip to v2, unless the actor is a
    -- platform admin (admins flip shops back on their behalf).
    select created_at into last_flip
      from public.tenant_events
      where tenant_id = target.tenant_id and type = 'builder_flipped' and data ->> 'to' = 'v2'
      order by created_at desc limit 1;
    if last_flip is not null and last_flip < now() - interval '30 days'
       and not exists (select 1 from public.platform_admins where user_id = actor) then
      raise exception 'switch-back window closed: the shop flipped to the new builder more than 30 days ago';
    end if;
  end if;
  update public.tenant_configs set status = 'archived' where tenant_id = target.tenant_id and status = 'published';
  update public.tenant_configs set status = 'published', published_at = now(), config = final_config, created_by = coalesce(created_by, actor) where id = config_id;
  update public.tenants set published_version = target.version, name = coalesce(final_config #>> '{brand,name}', name) where id = target.tenant_id;
  if had_published and new_version <> old_version then
    insert into public.tenant_events (tenant_id, type, actor, data)
      values (target.tenant_id, 'builder_flipped', actor,
        jsonb_build_object('from', old_version, 'to', new_version, 'config_version', target.version));
  end if;
  return target.version;
end $$;
revoke all on function public.publish_config_service(uuid, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.publish_config_service(uuid, jsonb, uuid) to service_role;
