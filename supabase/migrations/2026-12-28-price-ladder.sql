-- Daniel, Dec 28, 2026: the driver price ladder.
--   Drivers 1-50:   FREE (plan "Platform — First 50", active now)
--   Drivers 51-150: $10.99/mo (plan "Platform — Early", inactive, ready)
--   Drivers 151+:   $24.99/mo (plan "Platform", inactive, ready)
-- Steps flip manually from the backend plans table as each step fills.
update public.subscription_plans
   set name = 'Platform — Early', active = false, sort = 2,
       features = 'Early driver price — locked at $10.99 for as long as you stay on the platform · Be seen and see other drivers · SOS both ways — get rescued, and rescue other drivers · Load board access · Pay tracking in your account'
 where audience = 'driver' and name = 'Platform — Founding';
insert into public.subscription_plans (audience, name, size_tier, price_cents, features, sort, active)
values ('driver','Platform — First 50','',0,
        'Founding offer — the first 50 drivers ride free · Be seen and see other drivers · SOS both ways — get rescued, and rescue other drivers · Load board access · Pay tracking in your account',
        1, true)
on conflict (audience, name) do update
  set price_cents = excluded.price_cents, features = excluded.features,
      sort = excluded.sort, active = true;
update public.subscription_plans set sort = 3
 where audience = 'driver' and name = 'Platform';
