-- Driver applications (Daniel, Dec 28, 2026): short + complete (industry
-- standard) driver applications from the platform's driver Join screen.
-- Same shape and rules as shipper_applications: anyone may submit; only the
-- admin (danielporter@my2cents.solutions) can read or update them.
create table if not exists public.driver_applications (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('short','full')),
  status text not null default 'new' check (status in ('new','reviewed','approved','closed')),
  full_name text not null default '',
  email text not null default '',
  phone text not null default '',
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.driver_applications enable row level security;
drop policy if exists "anyone can submit a driver application" on public.driver_applications;
create policy "anyone can submit a driver application"
  on public.driver_applications for insert to anon, authenticated with check (true);
drop policy if exists "admin reads driver applications" on public.driver_applications;
create policy "admin reads driver applications"
  on public.driver_applications for select to authenticated
  using ((auth.jwt() ->> 'email') = 'danielporter@my2cents.solutions');
drop policy if exists "admin updates driver applications" on public.driver_applications;
create policy "admin updates driver applications"
  on public.driver_applications for update to authenticated
  using ((auth.jwt() ->> 'email') = 'danielporter@my2cents.solutions')
  with check ((auth.jwt() ->> 'email') = 'danielporter@my2cents.solutions');
