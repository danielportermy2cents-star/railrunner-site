-- Shipper applications (Daniel, Dec 28, 2026): Join offers three options —
-- waiting list (existing Google Form page), a short application, and a
-- complete industry-standard application. Short + complete land here.
create table if not exists public.shipper_applications (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'short' check (kind in ('short','full')),
  status text not null default 'new' check (status in ('new','reviewed','approved','closed')),
  company_name text not null default '',
  contact_name text not null default '',
  email text not null default '',
  phone text not null default '',
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.shipper_applications enable row level security;
drop policy if exists shipper_applications_insert on public.shipper_applications;
create policy shipper_applications_insert on public.shipper_applications for insert with check (true);
drop policy if exists shipper_applications_select on public.shipper_applications;
create policy shipper_applications_select on public.shipper_applications for select
  using (public.is_admin());
drop policy if exists shipper_applications_update on public.shipper_applications;
create policy shipper_applications_update on public.shipper_applications for update
  using (public.is_admin()) with check (public.is_admin());
grant insert on public.shipper_applications to anon;
grant select, insert, update on public.shipper_applications to authenticated;
