# RailRunner Edge Functions

Deploy all: `supabase functions deploy send-notifications stripe-connect-onboard stripe-payout stripe-checkout`
Deploy the webhook separately with JWT verification off:
`supabase functions deploy stripe-webhook --no-verify-jwt`

**Never commit a Stripe secret key to this repo.** Keys live in
Supabase Dashboard → Edge Functions → Secrets, and the publishable key
lives in `platform/config.js` (publishable keys are safe in the browser;
secret keys are not).

## send-notifications

Drains the `public.notifications` email queue (rows are created automatically
by a database trigger on every load tracking status change) and sends them
through Resend.

**To turn email sending on:**

1. Create a Resend account (resend.com) and verify the sending domain
   (`my2cents.solutions`), or use an address on an already-verified domain.
2. In the Supabase Dashboard → Edge Functions → Secrets, add:
   - `RESEND_API_KEY` — the Resend API key
   - `MAIL_FROM` (optional) — default `RailRunner <railrunner@my2cents.solutions>`
3. Deploy: `supabase functions deploy send-notifications`
4. Schedule it every minute, e.g. with pg_cron + pg_net in the SQL Editor:

```sql
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('send-notifications', '* * * * *', $$
  select net.http_post(
    url := 'https://cytoicxxasnpnrndsuhh.supabase.co/functions/v1/send-notifications',
    headers := '{"Content-Type":"application/json","Authorization":"Bearer <SERVICE_ROLE_KEY>"}'::jsonb,
    body := '{}'::jsonb)
$$);
```

Until step 2 is done, notifications are still recorded in the queue (visible
in the platform backend under "Notification queue") — they are just not
emailed yet. Nothing is ever marked "sent" without a real provider response.

## Stripe functions (Connect driver pay + subscription billing)

Daniel opens the Stripe account himself. Setup, in order:

1. **Stripe account**: create/activate at dashboard.stripe.com.
2. **Connect**: Dashboard → Settings → Connect → enable Connect, choose
   **Express** accounts, set platform name/logo/colors, accept the
   Connect platform terms. Drivers onboard through Stripe-hosted pages.
3. **Keys**:
   - Publishable key (`pk_live_...` / `pk_test_...`) → paste into
     `platform/config.js` as `stripePublishableKey` (safe in the browser).
   - Secret key (`sk_live_...` / `sk_test_...`) → Supabase Dashboard →
     Edge Functions → Secrets → `STRIPE_SECRET_KEY`. **Never in the repo.**
4. **Products & prices**: in the Stripe Dashboard create a Product + monthly
   Price for each plan (driver Basic $39/mo, Priority $79/mo; shipper plans
   once priced). Paste each `price_...` ID into the plan in the platform
   backend (Plan & billing → Subscription plans → Stripe price ID).
5. **Webhook**: Dashboard → Developers → Webhooks → add endpoint
   `https://cytoicxxasnpnrndsuhh.supabase.co/functions/v1/stripe-webhook`
   with events: `checkout.session.completed`, `invoice.paid`,
   `invoice.payment_failed`, `account.updated`, `payout.paid`,
   `payout.failed`. Copy its signing secret (`whsec_...`) into the
   `STRIPE_WEBHOOK_SECRET` Edge Function secret.
6. **Deploy** the four Stripe functions (above). Until the secret key is
   set, every Stripe function returns "Stripe is not connected yet" and
   the platform keeps recording pay and plan choices without charging or
   paying anyone — nothing is faked.

How driver pay flows once live: load delivered → pay record is released
(`available`) → driver taps **Instant Payout** (Stripe fee applies, debit
card, minutes) or **Standard payout** (free, 2–5 business days) in
My pay → `stripe-payout` transfers to the driver's Express account and
pays out → webhook confirms `paid_out`.
