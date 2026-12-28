-- Daniel, Dec 28, 2026: one flat price for everyone on the driver side —
-- $10.99/month to stay on the platform, be seen and see other drivers,
-- SOS both ways. Retires the $39 Basic / $79 Priority tiers (rows kept,
-- just inactive, so existing subscription history still resolves).
-- Shipper plans are untouched: still priced by company size, Daniel's
-- numbers to come.
update public.subscription_plans set active = false
 where audience = 'driver' and name in ('Basic','Priority');
insert into public.subscription_plans (audience, name, size_tier, price_cents, features, sort, active)
values ('driver','Platform','',1099,
        'Stay on the platform · Be seen and see other drivers · SOS both ways — get rescued, and rescue other drivers · Load board access · Pay tracking in your account',
        1, true)
on conflict (audience, name) do update
  set price_cents = excluded.price_cents, features = excluded.features,
      sort = excluded.sort, active = true;
