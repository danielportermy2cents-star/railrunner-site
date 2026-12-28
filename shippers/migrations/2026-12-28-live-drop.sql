-- Live or drop on the quote form (Daniel, Dec 28, 2026): the shipper picks
-- "Live — driver waits" or "Drop — pick up when ready"; saved with every quote.
alter table public.quote_requests add column if not exists pickup_type text;
