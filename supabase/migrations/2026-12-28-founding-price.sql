-- Daniel, Dec 28, 2026: $10.99 is the FOUNDING driver price, locked for
-- founding drivers. After the founding window, new drivers join at
-- $24.99/month. The $24.99 row is created INACTIVE now so launch day is
-- one flip: set the founding row inactive, set this row active.
update public.subscription_plans
   set name = 'Platform — Founding',
       features = 'Founding driver price — locked at $10.99 for as long as you stay on the platform · Be seen and see other drivers · SOS both ways — get rescued, and rescue other drivers · Load board access · Pay tracking in your account'
 where audience = 'driver' and name = 'Platform';
insert into public.subscription_plans (audience, name, size_tier, price_cents, features, sort, active)
values ('driver','Platform','',2499,
        'Stay on the platform · Be seen and see other drivers · SOS both ways — get rescued, and rescue other drivers · Load board access · Pay tracking in your account',
        2, false)
on conflict (audience, name) do update
  set price_cents = excluded.price_cents, features = excluded.features,
      sort = excluded.sort, active = false;
