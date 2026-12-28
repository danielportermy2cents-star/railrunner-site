-- Daniel, Dec 28, 2026: what happens to the first 50 free drivers when
-- regular pricing starts — they get an alert, their free period ends,
-- and their price is $10.99/month, NOT the $24.99 new-driver price.
-- The promise is written into the free plan's features (drivers see it
-- at signup), and start_regular_pricing() carries it out in one click:
-- moves every active first-50 subscription to the Early plan and queues
-- each driver the alert email. start_early_pricing() is step 2.
update public.subscription_plans
   set features = 'Founding offer — the first 50 drivers ride free · Be seen and see other drivers · SOS both ways — get rescued, and rescue other drivers · Load board access · Pay tracking in your account · When regular pricing starts, your price is $10.99/month — never $24.99 — and you get an alert before it changes'
 where audience = 'driver' and name = 'Platform — First 50';

create or replace function public.start_early_pricing()
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  update public.subscription_plans set active = false
   where audience = 'driver' and name = 'Platform — First 50';
  update public.subscription_plans set active = true
   where audience = 'driver' and name = 'Platform — Early';
end $$;
revoke all on function public.start_early_pricing() from anon;
grant execute on function public.start_early_pricing() to authenticated;

create or replace function public.start_regular_pricing()
returns int language plpgsql security definer set search_path = public as $$
declare
  v_free uuid; v_early uuid; v_std uuid; n int := 0; r record;
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  select id into v_free  from public.subscription_plans where audience='driver' and name='Platform — First 50';
  select id into v_early from public.subscription_plans where audience='driver' and name='Platform — Early';
  select id into v_std   from public.subscription_plans where audience='driver' and name='Platform';
  if v_free is null or v_early is null or v_std is null then
    raise exception 'ladder plans missing'; end if;
  for r in select s.id as sub_id, s.profile_id, p.email
             from public.subscriptions s
             join public.profiles p on p.id = s.profile_id
            where s.plan_id = v_free and s.status in ('active','trialing') loop
    update public.subscriptions set plan_id = v_early, updated_at = now() where id = r.sub_id;
    insert into public.notifications
      (recipient_profile_id, recipient_email, recipient_role, channel, subject, body, status)
    values (r.profile_id, coalesce(r.email,''), 'driver', 'email',
      'Your RailRunner free period is ending — your price is $10.99, not $24.99',
      'Because you were one of RailRunner''s first 50 drivers, your price is $10.99/month — not the $24.99 new drivers now pay. Your free period ends as regular pricing starts. Billing only ever begins once card billing is turned on, and RailRunner confirms with you before any charge. Thank you for being a founding driver.',
      'queued');
    n := n + 1;
  end loop;
  update public.subscription_plans set active = false where id in (v_free, v_early);
  update public.subscription_plans set active = true  where id = v_std;
  return n;
end $$;
revoke all on function public.start_regular_pricing() from anon;
grant execute on function public.start_regular_pricing() to authenticated;
