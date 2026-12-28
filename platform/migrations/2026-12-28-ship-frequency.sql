-- =====================================================================
-- SHIP FREQUENCY (Daniel, Dec 28, 2026) —
--     The quote form asks how often the shipper ships the lane:
--     every week, or a one-time shipment. A weekly shipper is a
--     recurring lead, so the answer is saved with the quote request
--     and shown in the admin quote list.
-- =====================================================================
alter table public.quote_requests
  add column if not exists ship_frequency text;

select 'ship frequency migration done' as result;
