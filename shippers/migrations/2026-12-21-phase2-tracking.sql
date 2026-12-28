-- RailRunner platform phase 2 — Dec 21, 2026
-- Adds: (1) live driver location streaming from the driver's phone,
-- (2) facility coordinates for geofencing + ETA, (3) per-load messaging,
-- (4) proof of delivery fields, (5) two-way ratings, (6) driver duty/HOS
-- fields, (7) SOS completion (rescue stats + SOS notifications), and
-- (8) an HOS hard-stop in the load-assignment guard.
-- Run ONCE in Supabase Dashboard -> SQL Editor, AFTER
-- 2026-12-21-launch-features.sql. Safe to re-run (idempotent).
-- Privacy rule kept: a driver's location is visible ONLY to that driver,
-- the shipper who owns the load it is attached to, parties to an SOS on
-- that load, and admin. Never public, never to other drivers.
-- Drivers still never see load_rates; shippers still never see driver_pay.

-- =====================================================================
-- 1. FACILITY COORDINATES (geofence + ETA) and POD / ETA on loads
-- =====================================================================
alter table public.facilities add column if not exists lat double precision;
alter table public.facilities add column if not exists lng double precision;

alter table public.loads add column if not exists eta_minutes int;
alter table public.loads add column if not exists eta_at timestamptz;
alter table public.loads add column if not exists pod_receiver_name text not null default '';
alter table public.loads add column if not exists pod_signature text not null default '';
alter table public.loads add column if not exists pod_at timestamptz;
alter table public.loads add column if not exists pod_photo_path text not null default '';

-- POD photos ride the existing private load-documents bucket.
alter table public.load_documents drop constraint if exists load_documents_doc_type_check;
alter table public.load_documents add constraint load_documents_doc_type_check
  check (doc_type in ('bol','paperwork','photo','pod','other'));

-- =====================================================================
-- 2. DRIVER LOCATIONS — GPS stream from the driver's phone browser.
--    One row per position update (throttled client-side). The driver's
--    latest position is mirrored onto drivers.current_lat/current_lng
--    by trigger so dispatch screens stay cheap.
-- =====================================================================
create table if not exists public.driver_locations (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.drivers(id) on delete cascade,
  load_id uuid references public.loads(id) on delete set null,
  lat double precision not null,
  lng double precision not null,
  speed double precision,          -- metres/second, as reported by the phone
  heading double precision,        -- degrees, as reported by the phone
  accuracy double precision,       -- metres, as reported by the phone
  created_at timestamptz not null default now()
);
create index if not exists driver_locations_load_idx
  on public.driver_locations (load_id, created_at desc);
create index if not exists driver_locations_driver_idx
  on public.driver_locations (driver_id, created_at desc);
alter table public.driver_locations enable row level security;

drop policy if exists driver_locations_insert on public.driver_locations;
create policy driver_locations_insert on public.driver_locations for insert with check (
  public.is_admin()
  or driver_id in (select id from public.drivers where owner_id = auth.uid())
);
drop policy if exists driver_locations_select on public.driver_locations;
create policy driver_locations_select on public.driver_locations for select using (
  public.is_admin()
  or driver_id in (select id from public.drivers where owner_id = auth.uid())
  or load_id in (select id from public.loads where owner_id = auth.uid())
  or load_id in (select id from public.loads
                 where assigned_driver_id in (select id from public.drivers where owner_id = auth.uid()))
  or load_id in (select s.load_id from public.sos_requests s
                 where s.load_id is not null
                   and (s.driver_id in (select id from public.drivers where owner_id = auth.uid())
                     or s.claimed_by_driver_id in (select id from public.drivers where owner_id = auth.uid())))
);
drop policy if exists driver_locations_delete on public.driver_locations;
create policy driver_locations_delete on public.driver_locations for delete
  using (public.is_admin());
grant select, insert on public.driver_locations to authenticated;
grant delete on public.driver_locations to authenticated;

-- Mirror the newest position onto the driver row (admin trucks/dispatch
-- screens already read current_lat/current_lng from there).
create or replace function public.sync_driver_current_location()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.drivers
     set current_lat = new.lat, current_lng = new.lng,
         location_updated_at = new.created_at, location_sharing = true
   where id = new.driver_id;
  return new;
end $$;
drop trigger if exists sync_driver_current_location on public.driver_locations;
create trigger sync_driver_current_location after insert on public.driver_locations
  for each row execute function public.sync_driver_current_location();

-- Optional: live push via Supabase Realtime when the publication exists.
-- The platform polls as its primary mechanism, so failure here is fine.
do $$ begin
  alter publication supabase_realtime add table public.driver_locations;
exception when duplicate_object then null;
          when undefined_object then null;
          when others then null;
end $$;

-- =====================================================================
-- 3. DRIVER DUTY + HOS CLOCK
--    hos_remaining_minutes already exists (driver sets it from the ELD);
--    hos_set_at lets every screen count it down honestly.
-- =====================================================================
alter table public.drivers add column if not exists on_duty boolean not null default false;
alter table public.drivers add column if not exists hos_set_at timestamptz;

-- HOS hard-stop joins the credential guard: a driver with zero hours
-- left on the clock cannot be assigned a load, at the database level.
create or replace function public.guard_load_assignment()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_reason text; v_hos int;
begin
  if new.assigned_driver_id is not null
     and (tg_op = 'INSERT' or new.assigned_driver_id is distinct from old.assigned_driver_id) then
    v_reason := public.driver_blocked_reason(new.assigned_driver_id);
    if v_reason <> '' then
      raise exception 'Driver cannot accept loads: %', v_reason;
    end if;
    select hos_remaining_minutes into v_hos from public.drivers where id = new.assigned_driver_id;
    if v_hos is not null and v_hos <= 0 then
      raise exception 'Driver cannot accept loads: no hours left on the clock';
    end if;
  end if;
  return new;
end $$;
-- (trigger guard_load_assignment from phase 1 already points at this function)

-- =====================================================================
-- 4. PER-LOAD MESSAGING — shipper <-> driver <-> admin, that load only.
--    sender_name is stored on the row because profiles are private:
--    a shipper cannot read a driver's profile row (and vice versa).
-- =====================================================================
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  load_id uuid not null references public.loads(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  sender_role text not null default '' check (sender_role in ('shipper','driver','admin')),
  sender_name text not null default '',
  body text not null,
  created_at timestamptz not null default now()
);
create index if not exists messages_load_idx on public.messages (load_id, created_at);
alter table public.messages enable row level security;

drop policy if exists messages_select on public.messages;
create policy messages_select on public.messages for select using (
  public.is_admin()
  or load_id in (select id from public.loads where owner_id = auth.uid()
        or assigned_driver_id in (select id from public.drivers where owner_id = auth.uid()))
);
drop policy if exists messages_insert on public.messages;
create policy messages_insert on public.messages for insert with check (
  sender_id = auth.uid() and (
    public.is_admin()
    or load_id in (select id from public.loads where owner_id = auth.uid()
          or assigned_driver_id in (select id from public.drivers where owner_id = auth.uid())))
);
grant select, insert on public.messages to authenticated;

do $$ begin
  alter publication supabase_realtime add table public.messages;
exception when duplicate_object then null;
          when undefined_object then null;
          when others then null;
end $$;

-- =====================================================================
-- 5. RATINGS — after delivery, shipper rates driver, driver rates
--    shipper. One rating per side per load. Averages live on the
--    driver / shipper rows and on the public-safe views.
-- =====================================================================
create table if not exists public.ratings (
  id uuid primary key default gen_random_uuid(),
  load_id uuid not null references public.loads(id) on delete cascade,
  rater_id uuid not null references public.profiles(id) on delete cascade,
  rater_role text not null check (rater_role in ('shipper','driver')),
  driver_id uuid references public.drivers(id) on delete set null,
  shipper_id uuid references public.shippers(id) on delete set null,
  stars int not null check (stars between 1 and 5),
  comment text not null default '',
  created_at timestamptz not null default now(),
  unique (load_id, rater_role)
);
alter table public.ratings enable row level security;

drop policy if exists ratings_select on public.ratings;
create policy ratings_select on public.ratings for select using (
  public.is_admin()
  or load_id in (select id from public.loads where owner_id = auth.uid()
        or assigned_driver_id in (select id from public.drivers where owner_id = auth.uid()))
);
drop policy if exists ratings_insert on public.ratings;
create policy ratings_insert on public.ratings for insert with check (
  rater_id = auth.uid() and exists (
    select 1 from public.loads l
     where l.id = ratings.load_id and l.status = 'delivered'
       and (
         (ratings.rater_role = 'shipper' and l.owner_id = auth.uid()
            and ratings.driver_id = l.assigned_driver_id
            and ratings.shipper_id = l.shipper_id)
         or
         (ratings.rater_role = 'driver'
            and ratings.driver_id in (select id from public.drivers where owner_id = auth.uid())
            and ratings.driver_id = l.assigned_driver_id
            and ratings.shipper_id = l.shipper_id)
       ))
);
grant select, insert on public.ratings to authenticated;

alter table public.drivers add column if not exists rating_avg numeric(3,2);
alter table public.drivers add column if not exists rating_count int not null default 0;
alter table public.shippers add column if not exists rating_avg numeric(3,2);
alter table public.shippers add column if not exists rating_count int not null default 0;

create or replace function public.sync_rating_averages()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.driver_id is not null and new.rater_role = 'shipper' then
    update public.drivers d
       set rating_avg = (select round(avg(stars)::numeric, 2) from public.ratings
                          where driver_id = new.driver_id and rater_role = 'shipper'),
           rating_count = (select count(*) from public.ratings
                            where driver_id = new.driver_id and rater_role = 'shipper')
     where d.id = new.driver_id;
  end if;
  if new.shipper_id is not null and new.rater_role = 'driver' then
    update public.shippers s
       set rating_avg = (select round(avg(stars)::numeric, 2) from public.ratings
                          where shipper_id = new.shipper_id and rater_role = 'driver'),
           rating_count = (select count(*) from public.ratings
                            where shipper_id = new.shipper_id and rater_role = 'driver')
     where s.id = new.shipper_id;
  end if;
  return new;
end $$;
drop trigger if exists sync_rating_averages on public.ratings;
create trigger sync_rating_averages after insert on public.ratings
  for each row execute function public.sync_rating_averages();

-- Public-safe slices gain rating averages (still NO credentials, NO location).
create or replace view public.driver_public as
  select id, legal_name, status, sos_certified, home_city, home_state,
         years_experience, rating_avg, rating_count, on_duty
  from public.drivers;
revoke all on public.driver_public from anon;
grant select on public.driver_public to authenticated;

create or replace view public.shipper_public as
  select id, company_name, city, state, rating_avg, rating_count
  from public.shippers;
revoke all on public.shipper_public from anon;
grant select on public.shipper_public to authenticated;

-- =====================================================================
-- 6. SOS COMPLETION — when a rescue transfer finalizes, count it:
--    rescues_done for the rescue driver, times_rescued for the driver
--    who was down. (Pay for the rescued load already follows the load:
--    the load is reassigned to the rescue driver, and the phase-1 pay
--    record is created for whoever is assigned at delivery.)
-- =====================================================================
create or replace function public.sos_transfer_stats()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'transferred' and old.status is distinct from 'transferred' then
    if new.claimed_by_driver_id is not null then
      update public.drivers
         set rescues_done = coalesce(rescues_done, 0) + 1
       where id = new.claimed_by_driver_id;
    end if;
    update public.drivers
       set times_rescued = coalesce(times_rescued, 0) + 1
     where id = new.driver_id;
  end if;
  return new;
end $$;
drop trigger if exists sos_transfer_stats on public.sos_requests;
create trigger sos_transfer_stats after update of status on public.sos_requests
  for each row execute function public.sos_transfer_stats();

-- SOS notifications join the phase-1 email queue: the load's shipper and
-- every admin hear about a new SOS, a claim, and a completed transfer.
create or replace function public.queue_sos_notifications()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_event text; v_subject text; v_body text;
  v_shipper_id uuid; v_shipper_email text; a record;
begin
  if tg_op = 'INSERT' then
    v_event := 'SOS sent';
  elsif new.status = 'claimed' and old.status is distinct from 'claimed' then
    v_event := 'Rescue driver claimed the SOS';
  elsif new.status = 'hooked' and old.status is distinct from 'hooked' then
    v_event := 'Rescue driver hooked — transfer signing started';
  elsif new.status = 'transferred' and old.status is distinct from 'transferred' then
    v_event := 'SOS transfer complete — load is moving again';
  else
    return new;
  end if;
  v_subject := 'RailRunner SOS: ' || v_event;
  v_body := v_event || '.'
         || E'\nReason: ' || replace(coalesce(new.reason,''),'_',' ')
         || E'\nLocation: ' || coalesce(new.location_text,'GPS sent')
         || E'\n\nRailRunner — Moving freight smarter.';
  if new.load_id is not null then
    select owner_id into v_shipper_id from public.loads where id = new.load_id;
    select email into v_shipper_email from public.profiles where id = v_shipper_id;
    if v_shipper_email is not null and v_shipper_email <> '' then
      insert into public.notifications (load_id, recipient_profile_id, recipient_email, recipient_role, subject, body)
      values (new.load_id, v_shipper_id, v_shipper_email, 'shipper', v_subject, v_body);
    end if;
  end if;
  for a in select id, email from public.profiles where role = 'admin' and coalesce(email,'') <> '' loop
    insert into public.notifications (load_id, recipient_profile_id, recipient_email, recipient_role, subject, body)
    values (new.load_id, a.id, a.email, 'admin', v_subject, v_body);
  end loop;
  return new;
end $$;
drop trigger if exists queue_sos_notifications on public.sos_requests;
create trigger queue_sos_notifications
  after insert or update of status on public.sos_requests
  for each row execute function public.queue_sos_notifications();

-- =====================================================================
-- 7. DRIVER APPLICATION / ONBOARDING — step-by-step application with
--    document uploads and a recorded agreement acceptance. Admin
--    reviews the queue: approve (status 'verified') or decline.
--    Only approved drivers (verified / sos_certified) can see open
--    loads, take loads, or send/claim SOS. SOS certification stays a
--    separate admin-granted flag on top of approval.
-- =====================================================================
alter table public.drivers add column if not exists agreement_signature text not null default '';
alter table public.drivers add column if not exists agreement_accepted_at timestamptz;
alter table public.drivers add column if not exists agreement_version text not null default '';
alter table public.drivers add column if not exists application_submitted_at timestamptz;
alter table public.drivers add column if not exists review_note text not null default '';
alter table public.drivers add column if not exists reviewed_at timestamptz;
alter table public.drivers add column if not exists reviewed_by uuid references public.profiles(id) on delete set null;
alter table public.drivers drop constraint if exists drivers_status_check;
alter table public.drivers add constraint drivers_status_check
  check (status in ('enrolled','verified','sos_certified','paused','declined'));

-- Trailer info rides the truck record.
alter table public.trucks add column if not exists trailer_type text not null default '';
alter table public.trucks add column if not exists trailer_number text not null default '';
alter table public.trucks add column if not exists trailer_plate text not null default '';

-- Review fields are admin-only: extend the existing driver guard so a
-- driver cannot rewrite their own review outcome (status and Stripe
-- protections from phase 1 are kept intact).
create or replace function public.guard_driver_status()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_admin() then return new; end if;
  if tg_op = 'INSERT' then
    new.status := 'enrolled'; new.sos_certified := false;
    new.chain_inspected_at := null; new.w9_complete := false;
    new.stripe_account_id := ''; new.stripe_onboarded := false; new.stripe_payouts_enabled := false;
    new.reviewed_at := null; new.reviewed_by := null; new.review_note := '';
  else
    new.status := old.status; new.sos_certified := old.sos_certified;
    new.chain_inspected_at := old.chain_inspected_at; new.w9_complete := old.w9_complete;
    new.stripe_account_id := old.stripe_account_id;
    new.stripe_onboarded := old.stripe_onboarded;
    new.stripe_payouts_enabled := old.stripe_payouts_enabled;
    new.reviewed_at := old.reviewed_at; new.reviewed_by := old.reviewed_by;
    new.review_note := old.review_note;
  end if;
  new.updated_at := now();
  return new;
end $$;

-- Application documents: CDL, insurance card, TWIC, medical card.
insert into storage.buckets (id, name, public)
values ('driver-documents','driver-documents', false)
on conflict (id) do nothing;

create table if not exists public.driver_documents (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.drivers(id) on delete cascade,
  uploader_id uuid references public.profiles(id) on delete set null,
  doc_type text not null default 'other'
    check (doc_type in ('cdl','insurance_card','twic','medical_card','other')),
  file_name text not null default '',
  file_path text not null,
  created_at timestamptz not null default now()
);
alter table public.driver_documents enable row level security;
drop policy if exists driver_documents_select on public.driver_documents;
create policy driver_documents_select on public.driver_documents for select using (
  public.is_admin()
  or driver_id in (select id from public.drivers where owner_id = auth.uid())
);
drop policy if exists driver_documents_insert on public.driver_documents;
create policy driver_documents_insert on public.driver_documents for insert with check (
  uploader_id = auth.uid() and (
    public.is_admin()
    or driver_id in (select id from public.drivers where owner_id = auth.uid()))
);
drop policy if exists driver_documents_delete on public.driver_documents;
create policy driver_documents_delete on public.driver_documents for delete
  using (uploader_id = auth.uid() or public.is_admin());
grant select, insert, delete on public.driver_documents to authenticated;

drop policy if exists driver_docs_read on storage.objects;
create policy driver_docs_read on storage.objects for select to authenticated using (
  bucket_id = 'driver-documents' and (
    public.is_admin()
    or ((storage.foldername(name))[1])::uuid in (select id from public.drivers where owner_id = auth.uid()))
);
drop policy if exists driver_docs_write on storage.objects;
create policy driver_docs_write on storage.objects for insert to authenticated with check (
  bucket_id = 'driver-documents' and (
    public.is_admin()
    or ((storage.foldername(name))[1])::uuid in (select id from public.drivers where owner_id = auth.uid()))
);
drop policy if exists driver_docs_delete on storage.objects;
create policy driver_docs_delete on storage.objects for delete to authenticated using (
  bucket_id = 'driver-documents' and (
    public.is_admin()
    or ((storage.foldername(name))[1])::uuid in (select id from public.drivers where owner_id = auth.uid()))
);

-- Approval gate at the database level: an unapproved driver cannot be
-- assigned a load, whatever the client does.
create or replace function public.guard_load_assignment()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_reason text; v_hos int; v_status text;
begin
  if new.assigned_driver_id is not null
     and (tg_op = 'INSERT' or new.assigned_driver_id is distinct from old.assigned_driver_id) then
    v_reason := public.driver_blocked_reason(new.assigned_driver_id);
    if v_reason <> '' then
      raise exception 'Driver cannot accept loads: %', v_reason;
    end if;
    select hos_remaining_minutes, status into v_hos, v_status
      from public.drivers where id = new.assigned_driver_id;
    if v_status is not null and v_status not in ('verified','sos_certified') then
      raise exception 'Driver cannot accept loads: application not approved yet';
    end if;
    if v_hos is not null and v_hos <= 0 then
      raise exception 'Driver cannot accept loads: no hours left on the clock';
    end if;
  end if;
  return new;
end $$;

-- Open loads are visible only to approved drivers; a driver always
-- keeps sight of loads already assigned to them (e.g. while paused).
drop policy if exists loads_select on public.loads;
create policy loads_select on public.loads for select using (
  owner_id = auth.uid() or public.is_admin()
  or (public.my_role() = 'driver' and (
        assigned_driver_id in (select id from public.drivers where owner_id = auth.uid())
        or (status = 'open' and exists (
              select 1 from public.drivers d
               where d.owner_id = auth.uid() and d.status in ('verified','sos_certified')))
  ))
);
drop policy if exists loads_update on public.loads;
create policy loads_update on public.loads for update using (
  owner_id = auth.uid() or public.is_admin()
  or (public.my_role() = 'driver' and (
        assigned_driver_id in (select id from public.drivers where owner_id = auth.uid())
        or (status = 'open' and exists (
              select 1 from public.drivers d
               where d.owner_id = auth.uid() and d.status in ('verified','sos_certified')))
  ))
) with check (
  owner_id = auth.uid() or public.is_admin()
  or (public.my_role() = 'driver' and
      assigned_driver_id in (select id from public.drivers where owner_id = auth.uid()))
);

-- SOS can only be sent by an approved driver.
drop policy if exists sos_insert on public.sos_requests;
create policy sos_insert on public.sos_requests for insert with check (
  public.is_admin()
  or driver_id in (select id from public.drivers
                   where owner_id = auth.uid() and status in ('verified','sos_certified'))
);

-- =====================================================================
-- 9. LOAD CHECK-IN SCANS — at pickup / yard check-in the driver scans
--    the container number, chassis number, seal tag and BOL barcode
--    with the phone camera (inside the installed driver app). Every
--    scan is checked against the booked number and logged here.
--    A scan NEVER overwrites the booked numbers on the load; a
--    mismatch is logged only after the driver explicitly confirms it.
--    Visible to: the load's shipper, the assigned driver, SOS parties
--    on that load, and admin — same circle as the load documents.
-- =====================================================================
create table if not exists public.load_scans (
  id uuid primary key default gen_random_uuid(),
  load_id uuid not null references public.loads(id) on delete cascade,
  driver_id uuid references public.drivers(id) on delete set null,
  scan_type text not null check (scan_type in ('container','chassis','seal','bol')),
  scanned_value text,
  booked_value text,
  result text not null check (result in ('match','mismatch','recorded','photo')),
  photo_path text,
  created_at timestamptz not null default now()
);
create index if not exists load_scans_load_idx
  on public.load_scans (load_id, created_at desc);
alter table public.load_scans enable row level security;

drop policy if exists load_scans_insert on public.load_scans;
create policy load_scans_insert on public.load_scans for insert with check (
  public.is_admin()
  or load_id in (select id from public.loads
                 where assigned_driver_id in (select id from public.drivers where owner_id = auth.uid()))
);
drop policy if exists load_scans_select on public.load_scans;
create policy load_scans_select on public.load_scans for select using (
  public.is_admin()
  or load_id in (select id from public.loads where owner_id = auth.uid())
  or load_id in (select id from public.loads
                 where assigned_driver_id in (select id from public.drivers where owner_id = auth.uid()))
  or load_id in (select s.load_id from public.sos_requests s
                 where s.load_id is not null
                   and (s.driver_id in (select id from public.drivers where owner_id = auth.uid())
                     or s.claimed_by_driver_id in (select id from public.drivers where owner_id = auth.uid())))
);
grant select, insert on public.load_scans to authenticated;

-- =====================================================================
-- 10. FULL ADDRESSES ON QUOTE REQUESTS (Daniel, Dec 21, 2026) —
--     pickup and delivery info is the full address (street, city,
--     state, ZIP), not just city/state. The rate lookup still keys
--     off city/state; the full address is stored on the request.
--     Facilities already carry address/city/state/zip (base schema)
--     and loads snapshot the full address into pickup_text /
--     delivery_text, so no new columns are needed there.
-- =====================================================================
alter table public.quote_requests
  add column if not exists origin_address text not null default '',
  add column if not exists origin_zip     text not null default '',
  add column if not exists dest_address   text not null default '',
  add column if not exists dest_zip       text not null default '';

select 'phase2 tracking migration done' as result;
