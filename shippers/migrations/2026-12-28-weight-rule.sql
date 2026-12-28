-- =====================================================================
-- WEIGHT RULE (Daniel, Dec 28, 2026) —
--     The quote and booking flows ask the shipper for the freight
--     weight. If the shipper does not know the weight, they still go
--     forward — a missing weight never blocks a quote or a booking.
--     Unknown weight is priced at the max freight weight, 45,000 lbs,
--     until the shipper gives the real weight; then the price can go
--     down when they ask for the deduction. RailRunner still makes
--     the mode decision (rail or all truck) either way.
--     weight_assumed flags every quote/load priced at the max so the
--     real weight can be collected and the deduction applied later.
-- =====================================================================
alter table public.quote_requests
  add column if not exists weight_lbs     integer,
  add column if not exists weight_assumed boolean not null default false;

alter table public.loads
  add column if not exists weight_assumed boolean not null default false;

select 'weight rule migration done' as result;
