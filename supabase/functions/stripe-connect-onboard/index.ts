// RailRunner — Stripe Connect (Express) onboarding for drivers.
//
// Called by the platform (driver signed in). Creates the driver's Express
// connected account if needed, syncs its status, and returns a one-time
// Stripe onboarding link URL for the browser to redirect to.
//
// Secrets required: STRIPE_SECRET_KEY. Without it, returns 501 — the UI
// shows "payouts turn on once Stripe is connected" and nothing is faked.
// SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY are
// provided automatically by Supabase.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const PLATFORM = "https://railrunner.my2cents.solutions/platform/";
const json = (o: unknown, s = 200) =>
  new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });

async function stripe(key: string, path: string, params: Record<string, string>, account?: string) {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/x-www-form-urlencoded",
  };
  if (account) headers["Stripe-Account"] = account;
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: params ? "POST" : "GET",
    headers,
    body: params ? new URLSearchParams(params).toString() : undefined,
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j?.error?.message || `Stripe ${path} failed (${res.status})`);
  return j;
}

Deno.serve(async (req) => {
  const key = Deno.env.get("STRIPE_SECRET_KEY");
  if (!key) return json({ ok: false, error: "Stripe is not connected yet — STRIPE_SECRET_KEY is not set." }, 501);

  const auth = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: { user } } = await auth.auth.getUser();
  if (!user) return json({ ok: false, error: "Sign in first." }, 401);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: driver } = await admin.from("drivers").select("*").eq("owner_id", user.id).maybeSingle();
  if (!driver) return json({ ok: false, error: "Enroll as a driver first." }, 400);

  let acct = driver.stripe_account_id;
  if (!acct) {
    const created = await stripe(key, "accounts", {
      type: "express",
      country: "US",
      email: driver.email || user.email || "",
      "capabilities[transfers][requested]": "true",
      "capabilities[card_payments][requested]": "true",
      business_type: "individual",
      "metadata[railrunner_driver_id]": driver.id,
    });
    acct = created.id;
    await admin.from("drivers").update({ stripe_account_id: acct }).eq("id", driver.id);
  } else {
    // Sync status from Stripe so the platform shows the real state.
    const a = await stripe(key, `accounts/${acct}`, null as never);
    await admin.from("drivers").update({
      stripe_onboarded: !!a.details_submitted,
      stripe_payouts_enabled: !!a.payouts_enabled,
    }).eq("id", driver.id);
    if (a.details_submitted && a.payouts_enabled) {
      return json({ ok: true, url: null, message: "Stripe payouts are already on for your account." });
    }
  }

  const link = await stripe(key, "account_links", {
    account: acct,
    refresh_url: PLATFORM,
    return_url: PLATFORM,
    type: "account_onboarding",
  });
  return json({ ok: true, url: link.url });
});
