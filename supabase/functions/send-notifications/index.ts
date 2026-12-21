// RailRunner — send queued tracking notification emails.
//
// Reads rows with status='queued' from public.notifications (created by the
// queue_load_notifications trigger on every load status change), sends each
// one through Resend, and marks it sent/failed.
//
// Required secrets (Supabase Dashboard -> Edge Functions -> Secrets):
//   RESEND_API_KEY   — from resend.com (the sending domain
//                      my2cents.solutions must be verified in Resend, or set
//                      MAIL_FROM to an address on a verified domain)
//   MAIL_FROM        — optional, default "RailRunner <railrunner@my2cents.solutions>"
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically.
//
// Deploy:  supabase functions deploy send-notifications
// Run it on a schedule (e.g. every minute) with pg_cron + pg_net, or call it
// from any external scheduler:
//   POST https://cytoicxxasnpnrndsuhh.supabase.co/functions/v1/send-notifications
//   Header: Authorization: Bearer <service role key or anon key + verify_jwt=false>
//
// Until RESEND_API_KEY is set, this function returns an error and the queue
// simply keeps growing — nothing is faked or marked sent.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

Deno.serve(async (_req) => {
  const resendKey = Deno.env.get("RESEND_API_KEY");
  if (!resendKey) {
    return new Response(
      JSON.stringify({ ok: false, error: "RESEND_API_KEY is not set — email sending is not connected yet." }),
      { status: 501, headers: { "Content-Type": "application/json" } },
    );
  }
  const from = Deno.env.get("MAIL_FROM") ?? "RailRunner <railrunner@my2cents.solutions>";
  const sb = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  const { data: rows, error } = await sb
    .from("notifications")
    .select("*")
    .eq("status", "queued")
    .order("created_at", { ascending: true })
    .limit(50);
  if (error) {
    return new Response(JSON.stringify({ ok: false, error: error.message }),
      { status: 500, headers: { "Content-Type": "application/json" } });
  }

  let sent = 0, failed = 0;
  for (const n of rows ?? []) {
    if (!n.recipient_email) {
      await sb.from("notifications").update({ status: "failed", error: "No recipient email" }).eq("id", n.id);
      failed++;
      continue;
    }
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [n.recipient_email], subject: n.subject, text: n.body }),
    });
    if (res.ok) {
      const j = await res.json().catch(() => ({}));
      await sb.from("notifications").update({
        status: "sent", sent_at: new Date().toISOString(), provider_id: j.id ?? "",
      }).eq("id", n.id);
      sent++;
    } else {
      const t = await res.text().catch(() => "");
      await sb.from("notifications").update({ status: "failed", error: t.slice(0, 500) }).eq("id", n.id);
      failed++;
    }
  }
  return new Response(JSON.stringify({ ok: true, sent, failed, remaining: (rows ?? []).length - sent - failed }),
    { headers: { "Content-Type": "application/json" } });
});
