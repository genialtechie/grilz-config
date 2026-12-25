-- Owner invites follow the current offer, the uptime check watches the live
-- domain, and two indexes the daily AI budget check needs. Safe to run twice.

-- ---------- Owner invites ----------
-- Same accept as before (20261125000001_mag220_trial_admin.sql), except:
--   - the trial is 14 days, like self-signup and claim links (TRIAL_DAYS in
--     src/lib/trial.ts; trials already running keep what they were promised);
--   - it starts only when a shop gets its first owner: a partner joining a shop
--     that already has one, or a demo or test shop, changes nothing;
--   - when someone was invited twice, the newest invite decides their role.
create or replace function public.accept_member_invites() returns integer
language plpgsql security definer set search_path = public as $$
declare
  me auth.users;
  unconfirmed boolean;
  invite public.member_invites;
  owned boolean;
  added integer := 0;
begin
  select * into me from auth.users where id = auth.uid();
  if me is null or me.email_confirmed_at is null then return 0; end if;
  unconfirmed := coalesce((me.raw_app_meta_data ->> 'email_unconfirmed')::boolean, false);
  for invite in
    select * from public.member_invites
    where email = lower(me.email) and accepted_at is null and revoked_at is null and created_at > now() - interval '7 days'
      and (not unconfirmed or invited_by = me.id)
    order by created_at desc
    for update
  loop
    owned := exists (select 1 from public.members where tenant_id = invite.tenant_id and role = 'owner');
    insert into public.members (tenant_id, user_id, role) values (invite.tenant_id, me.id, invite.role)
    on conflict (tenant_id, user_id) do nothing;
    -- FOUND: this invite is the one that added them. A shop already on a trial
    -- or a paid plan keeps what it has; staff joins don't start a trial.
    if found and invite.role = 'owner' and not owned then
      update public.tenants
      set plan = 'trial',
          trial_started_at = now(),
          trial_ends_at = now() + interval '14 days'
      where id = invite.tenant_id
        and kind = 'shop'
        and plan = 'founding'
        and billing_status in ('none', 'canceled');
    end if;
    update public.member_invites set accepted_at = now() where id = invite.id;
    added := added + 1;
  end loop;
  return added;
end $$;
revoke all on function public.accept_member_invites() from public, anon;
grant execute on function public.accept_member_invites() to authenticated;

-- ---------- Uptime check ----------
-- The site moved to vvslab.io; the old host still answers /api/, so a DNS or
-- certificate failure on the live domain would have gone unnoticed. A URL set
-- by hand stays. (Alerts are still sent from the old domain, which is the mail domain.)
alter table public.uptime_settings alter column url set default 'https://vvslab.io/api/health';
update public.uptime_settings set url = 'https://vvslab.io/api/health' where url = 'https://vvslab.magpollo.com/api/health';

-- ---------- Indexes ----------
-- The daily budget check filters on created_at alone while holding a global
-- lock, and deleting a lead looks up its usage rows.
create index if not exists render_usage_created_idx on public.render_usage (created_at);
create index if not exists render_usage_lead_idx on public.render_usage (lead_id) where lead_id is not null;
-- Already covered by the index behind unique (tenant_id, version).
drop index if exists public.tenant_configs_tenant_idx;
