-- RailRunner platform launch features — Dec 21, 2026
-- Adds: (1) all-in quote engine, (2) tracking notifications queue,
-- (3) subscription plans, (4) load document uploads, (5) driver credential
-- expiry enforcement, (6) driver pay records.
-- Run once in Supabase Dashboard -> SQL Editor. Safe to re-run (idempotent).
-- Security rules kept: drivers never see load_rates / rate components;
-- shippers never see driver_pay / driver_payments. SS#/EIN last-4 only (unchanged).

-- ---------- loads: receiver email for tracking notifications ----------
alter table public.loads add column if not exists receiver_email text default '';

-- =====================================================================
-- 1. QUOTE ENGINE — admin-editable rate cards; shippers see ONE total
-- =====================================================================
create table if not exists public.rate_cards (
  id uuid primary key default gen_random_uuid(),
  origin_city text not null, origin_state text not null default '',
  dest_city text not null, dest_state text not null default '',
  container_size text not null,
  rail_charge_cents int not null default 0,
  insurance_cents int not null default 0,
  fuel_cents int not null default 0,
  driver_hours numeric(6,2) not null default 0,
  driver_rate_cents int not null default 3300,   -- Daniel's formula: $33.00/hour
  booking_cents int not null default 0,
  needs_rates boolean not null default true,     -- true until admin enters real rates
  active boolean not null default true,
  updated_at timestamptz not null default now()
);
create unique index if not exists rate_cards_lane_idx on public.rate_cards
  (lower(origin_city), upper(origin_state), lower(dest_city), upper(dest_state), container_size);

alter table public.rate_cards enable row level security;
drop policy if exists rate_cards_admin on public.rate_cards;
create policy rate_cards_admin on public.rate_cards for all
  using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.rate_cards to authenticated;

-- The ONLY way a shipper prices a lane: returns the single all-in total
-- (cents) or NULL when the lane has no rate card. Components never leave.
create or replace function public.get_quote(
  p_origin_city text, p_origin_state text,
  p_dest_city text, p_dest_state text, p_size text)
returns int language plpgsql stable security definer set search_path = public as $$
declare r public.rate_cards%rowtype;
begin
  select * into r from public.rate_cards
   where active
     and lower(origin_city) = lower(trim(p_origin_city))
     and upper(origin_state) = upper(trim(coalesce(p_origin_state,'')))
     and lower(dest_city) = lower(trim(p_dest_city))
     and upper(dest_state) = upper(trim(coalesce(p_dest_state,'')))
     and container_size = p_size
   limit 1;
  if not found then return null; end if;
  return r.rail_charge_cents + r.insurance_cents + r.fuel_cents
       + round(r.driver_hours * r.driver_rate_cents)::int + r.booking_cents;
end $$;
revoke all on function public.get_quote(text,text,text,text,text) from public;
grant execute on function public.get_quote(text,text,text,text,text) to anon, authenticated;

-- Lanes with no rate card land here; admin prices them and emails the rate.
create table if not exists public.quote_requests (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid references public.profiles(id) on delete set null,
  email text not null default '',
  origin_city text not null default '', origin_state text not null default '',
  dest_city text not null default '', dest_state text not null default '',
  container_size text not null default '',
  ship_date date,
  status text not null default 'new' check (status in ('new','priced','closed')),
  created_at timestamptz not null default now()
);
alter table public.quote_requests enable row level security;
drop policy if exists quote_requests_insert on public.quote_requests;
create policy quote_requests_insert on public.quote_requests for insert with check (true);
drop policy if exists quote_requests_select on public.quote_requests;
create policy quote_requests_select on public.quote_requests for select
  using (profile_id = auth.uid() or public.is_admin());
drop policy if exists quote_requests_update on public.quote_requests;
create policy quote_requests_update on public.quote_requests for update
  using (public.is_admin()) with check (public.is_admin());
grant insert on public.quote_requests to anon;
grant select, insert, update on public.quote_requests to authenticated;

-- Placeholder rate cards for the launch lane (Atlanta <-> Philadelphia).
-- needs_rates = true flags them in the backend: ADMIN MUST ENTER REAL RATES
-- (rail charge, insurance, fuel, driver hours, booking) before quoting
-- customers on these lanes. Components follow Daniel's formula.
insert into public.rate_cards
  (origin_city, origin_state, dest_city, dest_state, container_size,
   rail_charge_cents, insurance_cents, fuel_cents, driver_hours, driver_rate_cents, booking_cents, needs_rates)
values
  ('Atlanta','GA','Philadelphia','PA','20''',          38500, 3400, 5100,  9.0, 3300, 3900, true),
  ('Atlanta','GA','Philadelphia','PA','40''',          46200, 3900, 5900, 10.0, 3300, 4500, true),
  ('Atlanta','GA','Philadelphia','PA','40'' High Cube',46200, 3900, 5900, 10.0, 3300, 4500, true),
  ('Atlanta','GA','Philadelphia','PA','45''',          49800, 4200, 6300, 10.5, 3300, 4800, true),
  ('Atlanta','GA','Philadelphia','PA','45'' High Cube',49800, 4200, 6300, 10.5, 3300, 4800, true),
  ('Atlanta','GA','Philadelphia','PA','53''',          54500, 4600, 6900, 11.0, 3300, 5200, true),
  ('Philadelphia','PA','Atlanta','GA','20''',          38500, 3400, 5100,  9.0, 3300, 3900, true),
  ('Philadelphia','PA','Atlanta','GA','40''',          46200, 3900, 5900, 10.0, 3300, 4500, true),
  ('Philadelphia','PA','Atlanta','GA','40'' High Cube',46200, 3900, 5900, 10.0, 3300, 4500, true),
  ('Philadelphia','PA','Atlanta','GA','45''',          49800, 4200, 6300, 10.5, 3300, 4800, true),
  ('Philadelphia','PA','Atlanta','GA','45'' High Cube',49800, 4200, 6300, 10.5, 3300, 4800, true),
  ('Philadelphia','PA','Atlanta','GA','53''',          54500, 4600, 6900, 11.0, 3300, 5200, true)
on conflict do nothing;

-- =====================================================================
-- 2. NOTIFICATIONS — a queued record for every tracking status change.
--    The send-notifications edge function drains this queue by email.
-- =====================================================================
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  load_id uuid references public.loads(id) on delete cascade,
  recipient_profile_id uuid references public.profiles(id) on delete set null,
  recipient_email text not null default '',
  recipient_role text not null default 'shipper'
    check (recipient_role in ('shipper','receiver','driver','admin')),
  channel text not null default 'email',
  subject text not null default '',
  body text not null default '',
  status text not null default 'queued' check (status in ('queued','sent','failed')),
  provider_id text default '',
  error text default '',
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
alter table public.notifications enable row level security;
drop policy if exists notifications_select on public.notifications;
create policy notifications_select on public.notifications for select
  using (recipient_profile_id = auth.uid() or public.is_admin());
drop policy if exists notifications_update on public.notifications;
create policy notifications_update on public.notifications for update
  using (public.is_admin()) with check (public.is_admin());
grant select, update on public.notifications to authenticated;

create or replace function public.step_label(p_status text)
returns text language sql immutable as $$
  select case p_status
    when 'open' then 'Open — waiting for driver'
    when 'assigned' then 'Driver assigned'
    when 'driver_on_way' then 'Driver is on the way'
    when 'arriving_yard' then 'Arriving at rail yard'
    when 'arrived_yard' then 'Arrived at yard'
    when 'on_train' then 'On train'
    when 'traveling' then 'Traveling to next rail yard'
    when 'arrived_destination_yard' then 'Arrived at destination yard'
    when 'off_train' then 'Off train — ready for final mile'
    when 'picked_up' then 'Picked up'
    when 'in_route' then 'In route'
    when 'thirty_min_away' then '30 minutes away'
    when 'delivered' then 'Delivered'
    when 'cancelled' then 'Cancelled'
    else p_status end;
$$;

create or replace function public.queue_load_notifications()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_subject text; v_body text;
  v_shipper_email text; v_driver_profile uuid; v_driver_email text; a record;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then
    return new;
  end if;
  v_subject := 'RailRunner ' || coalesce(new.load_number,'load') || ': ' || public.step_label(new.status);
  v_body := 'Load ' || coalesce(new.load_number,'') || ' (' || coalesce(new.tracking_number,'') || ')'
         || E'\n' || coalesce(new.pickup_text,'') || ' -> ' || coalesce(new.delivery_text,'')
         || E'\nStatus: ' || public.step_label(new.status)
         || E'\n\nRailRunner — Moving freight smarter.';
  select email into v_shipper_email from public.profiles where id = new.owner_id;
  if v_shipper_email is not null and v_shipper_email <> '' then
    insert into public.notifications (load_id, recipient_profile_id, recipient_email, recipient_role, subject, body)
    values (new.id, new.owner_id, v_shipper_email, 'shipper', v_subject, v_body);
  end if;
  if coalesce(new.receiver_email,'') <> '' then
    insert into public.notifications (load_id, recipient_profile_id, recipient_email, recipient_role, subject, body)
    values (new.id, null, new.receiver_email, 'receiver', v_subject, v_body);
  end if;
  if new.assigned_driver_id is not null then
    select owner_id into v_driver_profile from public.drivers where id = new.assigned_driver_id;
    select email into v_driver_email from public.profiles where id = v_driver_profile;
    if v_driver_email is not null and v_driver_email <> '' then
      insert into public.notifications (load_id, recipient_profile_id, recipient_email, recipient_role, subject, body)
      values (new.id, v_driver_profile, v_driver_email, 'driver', v_subject, v_body);
    end if;
  end if;
  for a in select id, email from public.profiles where role = 'admin' and coalesce(email,'') <> '' loop
    insert into public.notifications (load_id, recipient_profile_id, recipient_email, recipient_role, subject, body)
    values (new.id, a.id, a.email, 'admin', v_subject, v_body);
  end loop;
  return new;
end $$;
drop trigger if exists queue_load_notifications on public.loads;
create trigger queue_load_notifications
  after insert or update of status on public.loads
  for each row execute function public.queue_load_notifications();

-- =====================================================================
-- 3. SUBSCRIPTIONS — plans + member subscriptions.
--    Driver prices are Daniel's. Shipper prices stay NULL (admin sets
--    them by company size) — never invent a shipper price.
-- =====================================================================
create table if not exists public.subscription_plans (
  id uuid primary key default gen_random_uuid(),
  audience text not null check (audience in ('shipper','driver')),
  name text not null,
  size_tier text not null default '',
  price_cents int,                       -- NULL = admin has not set the price
  period text not null default 'month',
  features text not null default '',
  active boolean not null default true,
  sort int not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.subscription_plans enable row level security;
drop policy if exists plans_select on public.subscription_plans;
create policy plans_select on public.subscription_plans for select
  using (active or public.is_admin());
drop policy if exists plans_write on public.subscription_plans;
create policy plans_write on public.subscription_plans for all
  using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.subscription_plans to authenticated;
create unique index if not exists subscription_plans_name_idx on public.subscription_plans (audience, name);

insert into public.subscription_plans (audience, name, size_tier, price_cents, features, sort) values
  ('driver','Basic','',3900,'Load board access · SOS rescue coverage · Pay tracking in your account',1),
  ('driver','Priority','',7900,'Everything in Basic · Priority load access · Priority SOS dispatch · SOS certification path',2),
  ('shipper','Small company','small',NULL,'One all-in price on every load · Live tracking for you and your receiver · SOS rescue on every load',1),
  ('shipper','Mid-size company','mid',NULL,'Everything in Small · Multiple locations and docks saved · Priority booking',2),
  ('shipper','Large company','large',NULL,'Everything in Mid-size · Volume lanes priced first · Dedicated support',3)
on conflict do nothing;

create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  plan_id uuid not null references public.subscription_plans(id) on delete restrict,
  status text not null default 'pending_payment'
    check (status in ('pending_payment','active','trialing','past_due','cancelled')),
  provider text not null default '',
  provider_customer_id text not null default '',
  provider_subscription_id text not null default '',
  current_period_end timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.subscriptions enable row level security;
drop policy if exists subscriptions_select on public.subscriptions;
create policy subscriptions_select on public.subscriptions for select
  using (profile_id = auth.uid() or public.is_admin());
drop policy if exists subscriptions_insert on public.subscriptions;
create policy subscriptions_insert on public.subscriptions for insert
  with check (profile_id = auth.uid() or public.is_admin());
drop policy if exists subscriptions_update on public.subscriptions;
create policy subscriptions_update on public.subscriptions for update
  using (profile_id = auth.uid() or public.is_admin())
  with check (profile_id = auth.uid() or public.is_admin());
grant select, insert, update on public.subscriptions to authenticated;

-- =====================================================================
-- 4. LOAD DOCUMENTS — BOL / paperwork uploads (private storage bucket)
-- =====================================================================
insert into storage.buckets (id, name, public)
values ('load-documents','load-documents', false)
on conflict (id) do nothing;

create table if not exists public.load_documents (
  id uuid primary key default gen_random_uuid(),
  load_id uuid not null references public.loads(id) on delete cascade,
  uploader_id uuid references public.profiles(id) on delete set null,
  file_name text not null default '',
  file_path text not null,
  doc_type text not null default 'paperwork'
    check (doc_type in ('bol','paperwork','photo','other')),
  size_bytes bigint,
  created_at timestamptz not null default now()
);
alter table public.load_documents enable row level security;
drop policy if exists load_documents_select on public.load_documents;
create policy load_documents_select on public.load_documents for select using (
  public.is_admin()
  or load_id in (select id from public.loads where owner_id = auth.uid()
        or assigned_driver_id in (select id from public.drivers where owner_id = auth.uid()))
);
drop policy if exists load_documents_insert on public.load_documents;
create policy load_documents_insert on public.load_documents for insert with check (
  uploader_id = auth.uid() and (
    public.is_admin()
    or load_id in (select id from public.loads where owner_id = auth.uid()
          or assigned_driver_id in (select id from public.drivers where owner_id = auth.uid())))
);
drop policy if exists load_documents_delete on public.load_documents;
create policy load_documents_delete on public.load_documents for delete
  using (uploader_id = auth.uid() or public.is_admin());
grant select, insert, delete on public.load_documents to authenticated;

-- Storage objects: files live under <load_id>/... in the private bucket.
drop policy if exists load_docs_read on storage.objects;
create policy load_docs_read on storage.objects for select to authenticated using (
  bucket_id = 'load-documents' and exists (
    select 1 from public.loads l
     where l.id = ((storage.foldername(name))[1])::uuid
       and (l.owner_id = auth.uid() or public.is_admin()
            or l.assigned_driver_id in (select id from public.drivers where owner_id = auth.uid())))
);
drop policy if exists load_docs_write on storage.objects;
create policy load_docs_write on storage.objects for insert to authenticated with check (
  bucket_id = 'load-documents' and exists (
    select 1 from public.loads l
     where l.id = ((storage.foldername(name))[1])::uuid
       and (l.owner_id = auth.uid() or public.is_admin()
            or l.assigned_driver_id in (select id from public.drivers where owner_id = auth.uid())))
);
drop policy if exists load_docs_delete on storage.objects;
create policy load_docs_delete on storage.objects for delete to authenticated using (
  bucket_id = 'load-documents' and exists (
    select 1 from public.loads l
     where l.id = ((storage.foldername(name))[1])::uuid
       and (l.owner_id = auth.uid() or public.is_admin()
            or l.assigned_driver_id in (select id from public.drivers where owner_id = auth.uid())))
);

-- =====================================================================
-- 5. CREDENTIAL EXPIRY ENFORCEMENT
--    Expired license / TWIC / insurance = cannot accept loads or SOS.
-- =====================================================================
create or replace function public.driver_blocked_reason(p_driver_id uuid)
returns text language plpgsql stable security definer set search_path = public as $$
declare d public.drivers%rowtype;
begin
  select * into d from public.drivers where id = p_driver_id;
  if not found then return 'Driver record not found'; end if;
  if d.license_exp is not null and d.license_exp < current_date then
    return 'Driver license expired ' || to_char(d.license_exp,'YYYY-MM-DD'); end if;
  if d.insurance_exp is not null and d.insurance_exp < current_date then
    return 'Insurance expired ' || to_char(d.insurance_exp,'YYYY-MM-DD'); end if;
  if d.twic_exp is not null and d.twic_exp < current_date then
    return 'TWIC expired ' || to_char(d.twic_exp,'YYYY-MM-DD'); end if;
  return '';
end $$;
grant execute on function public.driver_blocked_reason(uuid) to authenticated;

create or replace function public.guard_load_assignment()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_reason text;
begin
  if new.assigned_driver_id is not null
     and (tg_op = 'INSERT' or new.assigned_driver_id is distinct from old.assigned_driver_id) then
    v_reason := public.driver_blocked_reason(new.assigned_driver_id);
    if v_reason <> '' then
      raise exception 'Driver cannot accept loads: %', v_reason;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists guard_load_assignment on public.loads;
create trigger guard_load_assignment before insert or update on public.loads
  for each row execute function public.guard_load_assignment();

create or replace function public.guard_sos_claim()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_reason text;
begin
  if new.claimed_by_driver_id is not null
     and new.claimed_by_driver_id is distinct from old.claimed_by_driver_id then
    v_reason := public.driver_blocked_reason(new.claimed_by_driver_id);
    if v_reason <> '' then
      raise exception 'Driver cannot accept an SOS rescue: %', v_reason;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists guard_sos_claim on public.sos_requests;
create trigger guard_sos_claim before update on public.sos_requests
  for each row execute function public.guard_sos_claim();

-- =====================================================================
-- 6. DRIVER PAY RECORDS — created automatically when a load delivers.
--    Amount copies from driver_pay (admin-set). Shippers never see this.
-- =====================================================================
create table if not exists public.driver_payments (
  id uuid primary key default gen_random_uuid(),
  load_id uuid not null unique references public.loads(id) on delete cascade,
  driver_id uuid references public.drivers(id) on delete set null,
  amount_cents int,
  status text not null default 'pending' check (status in ('pending','paid')),
  note text not null default '',
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
alter table public.driver_payments enable row level security;
drop policy if exists driver_payments_select on public.driver_payments;
create policy driver_payments_select on public.driver_payments for select using (
  public.is_admin()
  or driver_id in (select id from public.drivers where owner_id = auth.uid())
);
drop policy if exists driver_payments_update on public.driver_payments;
create policy driver_payments_update on public.driver_payments for update
  using (public.is_admin()) with check (public.is_admin());
grant select, update on public.driver_payments to authenticated;

create or replace function public.create_driver_payment()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_amount int;
begin
  if new.status = 'delivered' and old.status is distinct from 'delivered'
     and new.assigned_driver_id is not null then
    select amount_cents into v_amount from public.driver_pay where load_id = new.id;
    insert into public.driver_payments (load_id, driver_id, amount_cents, status)
    values (new.id, new.assigned_driver_id, v_amount, 'pending')
    on conflict (load_id) do nothing;
  end if;
  return new;
end $$;
drop trigger if exists create_driver_payment on public.loads;
create trigger create_driver_payment after update of status on public.loads
  for each row execute function public.create_driver_payment();


-- =====================================================================
-- 7. STRIPE WIRING — Connect (Express) for driver pay, Stripe billing
--    for subscriptions. NO keys live in this repo or this file.
--    STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET go in Supabase Edge
--    Function secrets only. The publishable key goes in
--    platform/config.js. See supabase/functions/README.md.
-- =====================================================================
alter table public.drivers add column if not exists stripe_account_id text not null default '';
alter table public.drivers add column if not exists stripe_onboarded boolean not null default false;
alter table public.drivers add column if not exists stripe_payouts_enabled boolean not null default false;

-- Drivers cannot set their own Stripe fields (or verify/SOS-certify
-- themselves); only the backend service role or an admin can.
create or replace function public.guard_driver_status()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_admin() then return new; end if;
  if tg_op = 'INSERT' then
    new.status := 'enrolled'; new.sos_certified := false;
    new.chain_inspected_at := null; new.w9_complete := false;
    new.stripe_account_id := ''; new.stripe_onboarded := false; new.stripe_payouts_enabled := false;
  else
    new.status := old.status; new.sos_certified := old.sos_certified;
    new.chain_inspected_at := old.chain_inspected_at; new.w9_complete := old.w9_complete;
    new.stripe_account_id := old.stripe_account_id;
    new.stripe_onboarded := old.stripe_onboarded;
    new.stripe_payouts_enabled := old.stripe_payouts_enabled;
  end if;
  new.updated_at := now();
  return new;
end $$;

-- Pay records: payout lifecycle on top of pending -> paid.
--   awaiting_release -> available (released on delivery confirmation)
--   -> payout_pending (driver cashed out) -> paid_out / failed
alter table public.driver_payments add column if not exists payout_status text not null default 'awaiting_release';
alter table public.driver_payments add column if not exists payout_method text not null default '';
alter table public.driver_payments add column if not exists stripe_transfer_id text not null default '';
alter table public.driver_payments add column if not exists stripe_payout_id text not null default '';
alter table public.driver_payments add column if not exists released_at timestamptz;
alter table public.driver_payments drop constraint if exists driver_payments_payout_status_check;
alter table public.driver_payments add constraint driver_payments_payout_status_check
  check (payout_status in ('awaiting_release','available','payout_pending','paid_out','failed'));
alter table public.driver_payments drop constraint if exists driver_payments_payout_method_check;
alter table public.driver_payments add constraint driver_payments_payout_method_check
  check (payout_method in ('','standard','instant'));

-- Release on delivery confirmation: a delivered load's pay record is
-- created already released, so the driver can cash out anytime.
create or replace function public.create_driver_payment()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_amount int;
begin
  if new.status = 'delivered' and old.status is distinct from 'delivered'
     and new.assigned_driver_id is not null then
    select amount_cents into v_amount from public.driver_pay where load_id = new.id;
    insert into public.driver_payments
      (load_id, driver_id, amount_cents, status, payout_status, released_at)
    values (new.id, new.assigned_driver_id, v_amount, 'pending', 'available', now())
    on conflict (load_id) do nothing;
  end if;
  return new;
end $$;

-- Stripe catalog pointers for subscription plans (admin pastes the
-- price_... ID from the Stripe Dashboard; blank = checkout not live yet).
alter table public.subscription_plans add column if not exists stripe_product_id text not null default '';
alter table public.subscription_plans add column if not exists stripe_price_id text not null default '';

select 'launch features migration done' as result;
