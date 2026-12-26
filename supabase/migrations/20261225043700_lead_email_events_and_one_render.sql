-- Safe to run twice. The server works with or without it, but deploy the server
-- first: an older one takes the new 'running' answer for paused photos.

-- 1. The "deposit paid" email's result can be saved: its two types were missing
--    from the list, so every insert was refused.
alter table public.lead_events drop constraint if exists lead_events_type_check;
alter table public.lead_events add constraint lead_events_type_check check (type in (
  'created', 'status', 'note', 'email_sent', 'email_failed', 'email_skipped',
  'confirmation_sent', 'confirmation_failed', 'photo_ready', 'photo_sent', 'deposit_paid',
  'deposit_email_sent', 'deposit_email_failed'
));

-- 2. One photo at a time per lead. Same as 20261016000002_hardening.sql, plus the
--    'running' refusal: a repeated request while the first is still working used
--    to reserve, and pay for, a second photo.
create or replace function public.reserve_generations(target uuid, wanted integer, month_limit integer, day_limit integer, lead uuid)
returns table (reservation bigint, used_before integer, refused text)
language plpgsql security definer set search_path = public as $$
declare
  month_used integer;
  day_used integer;
begin
  -- One global lock: the daily budget is shared by every shop.
  perform pg_advisory_xact_lock(hashtext('render_usage'));
  month_used := public.month_generations(target);
  -- A render runs for two minutes at most, so an older pending row is a dead one.
  if lead is not null and exists (
    select 1 from public.render_usage u
    where u.lead_id = reserve_generations.lead and u.outcome = 'pending' and u.created_at > now() - interval '3 minutes'
  ) then
    return query select null::bigint, month_used, 'running'::text;
    return;
  end if;
  day_used := public.day_generations();
  if month_used + wanted > month_limit then
    return query select null::bigint, month_used, 'allowance'::text;
    return;
  end if;
  if day_used + wanted > day_limit then
    return query select null::bigint, month_used, 'daily'::text;
    return;
  end if;
  return query
    insert into public.render_usage (tenant_id, generations, outcome, lead_id)
    values (target, wanted, 'pending', lead)
    returning id, month_used, null::text;
end $$;
revoke all on function public.reserve_generations(uuid, integer, integer, integer, uuid) from public, anon, authenticated;
grant execute on function public.reserve_generations(uuid, integer, integer, integer, uuid) to service_role;
