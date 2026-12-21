// RailRunner — Stripe Checkout for subscription plans.
//
// Body: { plan_id, subscription_id }
// Creates a subscription-mode Checkout Session for the plan's Stripe
// price (subscription_plans.stripe_price_id, pasted by the admin from
// the Stripe Dashboard) and returns the hosted checkout URL. The
// stripe-webhook confirms payment and activates the subscription —
// this function never marks anything paid by itself.
//
// Secrets required: STRIPE_SECRET_KEY. Without it (or without a price
// ID on the plan), returns 501 and the plan choice stays saved as
// pending_payment in the platform.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const PLATFORM = "https://railrunner.my2cents.solutions/platform/";
const json = (o: unknown, s = 200) =>
  new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  const key = Deno.env.get("STRIPE_SECRET_KEY");
  if (!key) return json({ ok: false, error: "Stripe is not connected yet — STRIPE_SECRET_KEY is not set." }, 501);

  const { plan_id, subscription_id } = await req.json().catch(() => ({}));
  if (!plan_id) return json({ ok: false, error: "plan_id is required." }, 400);

  const auth = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: { user } } = await auth.auth.getUser();
  if (!user) return json({ ok: false, error: "Sign in first." }, 401);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: plan } = await admin.from("subscription_plans").select("*").eq("id", plan_id).maybeSingle();
  if (!plan) return json({ ok: false, error: "Plan not found." }, 404);
  if (!plan.stripe_price_id) {
    return json({ ok: false, error: "This plan has no Stripe price yet — RailRunner sets it before billing opens." }, 501);
  }

  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      mode: "subscription",
      "line_items[0][price]": plan.stripe_price_id,
      "line_items[0][quantity]": "1",
      success_url: PLATFORM + "?billing=success",
      cancel_url: PLATFORM + "?billing=cancelled",
      client_reference_id: user.id,
      customer_email: user.email ?? "",
      "metadata[railrunner_subscription_id]": subscription_id ?? "",
      "subscription_data[metadata][railrunner_subscription_id]": subscription_id ?? "",
    }).toString(),
  });
  const session = await res.json().catch(() => ({}));
  if (!res.ok) return json({ ok: false, error: session?.error?.message || "Stripe checkout failed." }, 502);

  if (subscription_id) {
    // Temporarily store the Checkout Session id; the webhook swaps in
    // the real subscription id when payment completes.
    await admin.from("subscriptions").update({
      provider: "stripe", provider_subscription_id: session.id,
    }).eq("id", subscription_id).eq("profile_id", user.id);
  }
  return json({ ok: true, url: session.url });
});
