-- Driver tracking safety (Daniel, Dec 28, 2026):
-- 1) battery_pct on drivers — the driver's app reports phone battery with
--    its position so dispatch can see a dying phone before it goes dark.
-- 2) released_at on drivers — set when a release request is approved.
-- 3) driver_release_requests — a driver asks to be released from
--    RailRunner; the admin approves or denies. (An app can never block
--    its own deletion; the gate lives on the driver's account.)
alter table public.drivers add column if not exists battery_pct int;
alter table public.drivers add column if not exists released_at timestamptz;

create table if not exists public.driver_release_requests (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.drivers(id) on delete cascade,
  owner_id uuid not null,
  reason text not null default '',
  status text not null default 'pending' check (status in ('pending','approved','denied')),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
alter table public.driver_release_requests enable row level security;
drop policy if exists "driver submits own release request" on public.driver_release_requests;
create policy "driver submits own release request"
  on public.driver_release_requests for insert to authenticated
  with check (owner_id = auth.uid());
drop policy if exists "driver or admin reads release requests" on public.driver_release_requests;
create policy "driver or admin reads release requests"
  on public.driver_release_requests for select to authenticated
  using (owner_id = auth.uid() or public.is_admin());
drop policy if exists "admin updates release requests" on public.driver_release_requests;
create policy "admin updates release requests"
  on public.driver_release_requests for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
grant insert, select on public.driver_release_requests to authenticated;
grant update on public.driver_release_requests to authenticated;
