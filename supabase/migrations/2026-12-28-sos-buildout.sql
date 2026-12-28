-- SOS build-out (Daniel, Dec 28, 2026):
-- 1) conditions on sos_requests — the down driver's own write-in: what's
--    around him, what's wrong ("near a bridge", "on the shoulder",
--    "flat tire"), so the rescue driver knows before he rolls.
-- 2) sos_on on drivers — the driver's SOS availability switch. Only
--    certified drivers with SOS turned ON show up as nearby rescuers.
-- 3) sos_applications — a driver applies to become an SOS driver
--    (carrier, DOT, MC, insurance, work history, chains). Admin approves
--    -> drivers.sos_certified = true. Free to apply now; the cert fee
--    starts when the platform launches.
-- 4) sos_nearby() — the Uber-style view: certified, on-duty, SOS-on
--    drivers with a fresh position. Names + position only, no
--    credentials, no contact info.
alter table public.sos_requests add column if not exists conditions text not null default '';
alter table public.drivers add column if not exists sos_on boolean not null default false;

create table if not exists public.sos_applications (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.drivers(id) on delete cascade,
  owner_id uuid not null,
  carrier_name text not null default '',
  dot_number text not null default '',
  mc_number text not null default '',
  insurance_company text not null default '',
  insurance_policy text not null default '',
  work_history text not null default '',
  equipment text not null default '',
  has_chains boolean not null default false,
  signature text not null default '',
  status text not null default 'pending' check (status in ('pending','approved','denied')),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
alter table public.sos_applications enable row level security;
drop policy if exists "driver submits own sos application" on public.sos_applications;
create policy "driver submits own sos application"
  on public.sos_applications for insert to authenticated
  with check (owner_id = auth.uid());
drop policy if exists "driver or admin reads sos applications" on public.sos_applications;
create policy "driver or admin reads sos applications"
  on public.sos_applications for select to authenticated
  using (owner_id = auth.uid() or public.is_admin());
drop policy if exists "admin updates sos applications" on public.sos_applications;
create policy "admin updates sos applications"
  on public.sos_applications for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
grant insert, select on public.sos_applications to authenticated;
grant update on public.sos_applications to authenticated;

create or replace function public.sos_nearby()
returns table (driver_id uuid, legal_name text, lat double precision, lng double precision,
               location_updated_at timestamptz, rescues_done int)
language sql security definer set search_path = public as $$
  select id, legal_name, current_lat, current_lng, location_updated_at, coalesce(rescues_done,0)
  from public.drivers
  where sos_certified and sos_on and on_duty
    and current_lat is not null
    and location_updated_at > now() - interval '2 hours';
$$;
revoke all on function public.sos_nearby() from anon;
grant execute on function public.sos_nearby() to authenticated;
