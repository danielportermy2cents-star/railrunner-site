// RailRunner — Stripe webhook receiver.
//
// Point a Stripe webhook endpoint at:
//   https://cytoicxxasnpnrndsuhh.supabase.co/functions/v1/stripe-webhook
// Events to send: checkout.session.completed, invoice.paid,
// invoice.payment_failed, account.updated, payout.paid, payout.failed.
// Deploy with JWT verification OFF for this function (Stripe calls it,
// not a signed-in user); the Stripe signature is verified instead.
//
// Secrets required: STRIPE_WEBHOOK_SECRET (whsec_...), STRIPE_SECRET_KEY
// is not needed here. Without the webhook secret, returns 501.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const json = (o: unknown, s = 200) =>
  new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });

async function verifySignature(payload: string, header: string, secret: string) {
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=", 2)));
  const t = parts["t"], v1 = parts["v1"];
  if (!t || !v1) return false;
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false; // 5-min tolerance
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, enc.encode(`${t}.${payload}`));
  const hex = [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return hex === v1;
}

Deno.serve(async (req) => {
  const secret = Deno.env.get("STRIPE_WEBHOOK_SECRET");
  if (!secret) return json({ ok: false, error: "STRIPE_WEBHOOK_SECRET is not set." }, 501);

  const payload = await req.text();
  const sig = req.headers.get("stripe-signature") ?? "";
  if (!(await verifySignature(payload, sig, secret))) {
    return json({ ok: false, error: "Bad signature." }, 400);
  }
  const event = JSON.parse(payload);
  const obj = event.data?.object ?? {};
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  switch (event.type) {
    case "checkout.session.completed": {
      const subRowId = obj.metadata?.railrunner_subscription_id;
      if (subRowId) {
        await admin.from("subscriptions").update({
          status: "active",
          provider: "stripe",
          provider_customer_id: obj.customer ?? "",
          provider_subscription_id: obj.subscription ?? "",
          updated_at: new Date().toISOString(),
        }).eq("id", subRowId);
      }
      break;
    }
    case "invoice.paid":
    case "invoice.payment_failed": {
      if (obj.subscription) {
        await admin.from("subscriptions").update({
          status: event.type === "invoice.paid" ? "active" : "past_due",
          updated_at: new Date().toISOString(),
        }).eq("provider_subscription_id", obj.subscription);
      }
      break;
    }
    case "account.updated": {
      await admin.from("drivers").update({
        stripe_onboarded: !!obj.details_submitted,
        stripe_payouts_enabled: !!obj.payouts_enabled,
      }).eq("stripe_account_id", obj.id);
      break;
    }
    case "payout.paid":
    case "payout.failed": {
      const payId = obj.metadata?.railrunner_payment_id;
      if (payId) {
        await admin.from("driver_payments").update(
          event.type === "payout.paid"
            ? { payout_status: "paid_out", status: "paid", paid_at: new Date().toISOString() }
            : { payout_status: "failed" },
        ).eq("id", payId);
      }
      break;
    }
  }
  return json({ ok: true, received: event.type });
});
