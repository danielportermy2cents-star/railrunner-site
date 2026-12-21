// RailRunner — driver cash-out (Uber Instant Pay model).
//
// Body: { payment_id, method: "instant" | "standard" }
// The pay record must belong to the signed-in driver and be 'available'
// (released when the load was delivered). Flow (separate charges &
// transfers): Transfer the amount to the driver's Express connected
// account, then create a payout from that account to the driver's bank
// (standard, free, 2–5 business days) or debit card (instant — Stripe's
// Instant Payout fee applies, money in minutes).
// The row moves to payout_pending; the stripe-webhook flips it to
// paid_out / failed when Stripe confirms.
//
// Secrets required: STRIPE_SECRET_KEY. Without it, returns 501 and the
// money stays recorded as available — nothing is faked.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const json = (o: unknown, s = 200) =>
  new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });

async function stripe(key: string, path: string, params: Record<string, string>, account?: string) {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/x-www-form-urlencoded",
  };
  if (account) headers["Stripe-Account"] = account;
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: "POST", headers, body: new URLSearchParams(params).toString(),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j?.error?.message || `Stripe ${path} failed (${res.status})`);
  return j;
}

Deno.serve(async (req) => {
  const key = Deno.env.get("STRIPE_SECRET_KEY");
  if (!key) return json({ ok: false, error: "Stripe is not connected yet — STRIPE_SECRET_KEY is not set." }, 501);

  const { payment_id, method } = await req.json().catch(() => ({}));
  if (!payment_id || !["instant", "standard"].includes(method)) {
    return json({ ok: false, error: "payment_id and method (instant|standard) are required." }, 400);
  }

  const auth = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: { user } } = await auth.auth.getUser();
  if (!user) return json({ ok: false, error: "Sign in first." }, 401);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: driver } = await admin.from("drivers").select("*").eq("owner_id", user.id).maybeSingle();
  if (!driver) return json({ ok: false, error: "Enroll as a driver first." }, 400);
  if (!driver.stripe_account_id || !driver.stripe_payouts_enabled) {
    return json({ ok: false, error: "Finish your Stripe payout setup first (My credentials)." }, 400);
  }

  const { data: pay } = await admin.from("driver_payments").select("*").eq("id", payment_id).maybeSingle();
  if (!pay || pay.driver_id !== driver.id) return json({ ok: false, error: "Pay record not found." }, 404);
  if (pay.payout_status !== "available") {
    return json({ ok: false, error: `This pay is not available to cash out (status: ${pay.payout_status}).` }, 400);
  }
  if (!pay.amount_cents || pay.amount_cents <= 0) {
    return json({ ok: false, error: "No amount set on this pay record yet." }, 400);
  }

  try {
    const transfer = await stripe(key, "transfers", {
      amount: String(pay.amount_cents),
      currency: "usd",
      destination: driver.stripe_account_id,
      "metadata[railrunner_payment_id]": pay.id,
    });
    const payout = await stripe(key, "payouts", {
      amount: String(pay.amount_cents),
      currency: "usd",
      method,
      "metadata[railrunner_payment_id]": pay.id,
    }, driver.stripe_account_id);

    await admin.from("driver_payments").update({
      payout_status: "payout_pending",
      payout_method: method,
      stripe_transfer_id: transfer.id,
      stripe_payout_id: payout.id,
    }).eq("id", pay.id);

    return json({
      ok: true,
      message: method === "instant"
        ? "Instant Payout started — money is headed to your debit card."
        : "Standard payout started — free, lands in 2–5 business days.",
    });
  } catch (e) {
    await admin.from("driver_payments").update({
      payout_status: "failed",
      payout_method: method,
      note: String((e as Error).message).slice(0, 400),
    }).eq("id", pay.id);
    return json({ ok: false, error: (e as Error).message }, 502);
  }
});
