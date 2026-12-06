// Dojo Tracker: subscription checkout and billing portal (Supabase Edge Function named "billing")
//
// Called by the app (web only, never inside the Android app) when a dojo owner taps
// "Subscribe" or "Manage billing". Leave "Verify JWT" ON for this function.
//
// Secrets (Supabase > Edge Functions > Secrets):
//   STRIPE_SECRET_KEY   your platform's Stripe key (sk_live_... / sk_test_...)
//   STRIPE_PRICE_ID     the monthly price of your subscription product (price_...)
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided automatically.

import Stripe from "npm:stripe@17.7.0";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY") ?? "", { httpClient: Stripe.createFetchHttpClient() });
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

// Only send people back to http(s) pages (the app's own address).
const safeReturn = (u: unknown) => {
  try { const x = new URL(String(u)); return x.protocol === "https:" || x.hostname === "localhost" ? x.toString() : null; } catch { return null; }
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Use POST" }, 405);
  try {
    // Who is asking? (the signed-in user's token comes from the app)
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: { user }, error: userErr } = await admin.auth.getUser(token);
    if (userErr || !user) return reply({ error: "Please sign in again" }, 401);

    const { data: staff, error: dbErr } = await admin.from("staff").select("school_id, schools(id, name, stripe_customer, comped)").eq("user_id", user.id).maybeSingle();
    if (dbErr) { console.error("Database error", dbErr); return reply({ error: "Database error: " + dbErr.message }, 500); }
    // deno-lint-ignore no-explicit-any
    const school = (staff as any)?.schools;
    if (!school) return reply({ error: "No dojo found for this account" }, 404);
    if (school.comped) return reply({ error: "This dojo doesn't need a subscription" }, 400);

    const body = await req.json().catch(() => ({}));
    const back = safeReturn(body.return_url);
    if (!back) return reply({ error: "Bad return address" }, 400);

    if (body.action === "checkout") {
      const session = await stripe.checkout.sessions.create({
        mode: "subscription",
        line_items: [{ price: Deno.env.get("STRIPE_PRICE_ID")!, quantity: 1 }],
        client_reference_id: school.id,
        ...(school.stripe_customer ? { customer: school.stripe_customer } : { customer_email: user.email }),
        subscription_data: { metadata: { school_id: school.id } },
        allow_promotion_codes: true,
        success_url: back.split("#")[0] + "#/settings/subscribed",
        cancel_url: back,
      });
      return reply({ url: session.url });
    }

    if (body.action === "portal") {
      if (!school.stripe_customer) return reply({ error: "No billing account yet. Subscribe first." }, 400);
      const portal = await stripe.billingPortal.sessions.create({ customer: school.stripe_customer, return_url: back });
      return reply({ url: portal.url });
    }

    return reply({ error: "Unknown action" }, 400);
  } catch (e) {
    console.error(e);
    return reply({ error: "Something went wrong. Please try again." }, 500);
  }
});
