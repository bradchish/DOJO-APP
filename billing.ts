// KyuConnect: subscription checkout, plan changes and billing portal (Supabase Edge Function named "billing")
//
// Called by the app (web only, never inside the Android app) when a dojo owner picks a plan,
// switches plans, or taps "Manage billing". Leave "Verify JWT" ON for this function.
//
// Secrets (Supabase > Edge Functions > Secrets):
//   STRIPE_SECRET_KEY      your platform's Stripe key (sk_live_... / sk_test_...)
//   STRIPE_PRICE_STARTER   monthly price of the Starter plan (price_...)
//   STRIPE_PRICE_CLUB      monthly price of the Club plan
//   STRIPE_PRICE_ACADEMY   monthly price of the Academy plan
//   (STRIPE_PRICE_ID, the old single price, still works and counts as Academy: no limit)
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
// Plan -> Stripe price, and the student limit of each (null = no limit). Keep in step with upgrade.sql and app.js.
const PRICES: Record<string, string | undefined> = {
  starter: Deno.env.get("STRIPE_PRICE_STARTER"), club: Deno.env.get("STRIPE_PRICE_CLUB"), academy: Deno.env.get("STRIPE_PRICE_ACADEMY") || Deno.env.get("STRIPE_PRICE_ID"),
};
const LIMITS: Record<string, number | null> = { starter: 50, club: 150, academy: null };
const NAMES: Record<string, string> = { starter: "Starter", club: "Club", academy: "Academy" };
// What each plan should cost a month, in cents (keep in step with PLANS in app.js). Checked against Stripe so a wrong price ID can't charge the wrong amount.
const CENTS: Record<string, number> = { starter: 2900, club: 4900, academy: 7900 };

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

    const { data: staff, error: dbErr } = await admin.from("staff").select("school_id, role, schools(id, name, stripe_customer, stripe_subscription, subscription_status, plan, comped)").eq("user_id", user.id).maybeSingle();
    if (dbErr) { console.error("Database error", dbErr); return reply({ error: "Database error: " + dbErr.message }, 500); }
    // deno-lint-ignore no-explicit-any
    const school = (staff as any)?.schools;
    if (!school) return reply({ error: "No dojo found for this account" }, 404);
    if (school.comped) return reply({ error: "This dojo doesn't need a subscription" }, 400);
    // deno-lint-ignore no-explicit-any
    if ((staff as any).role && (staff as any).role !== "owner") return reply({ error: "Only the dojo owner can manage the subscription" }, 403);

    const body = await req.json().catch(() => ({}));
    const back = safeReturn(body.return_url);
    if (!back) return reply({ error: "Bad return address" }, 400);

    // Is the chosen plan big enough for the dojo's active students?
    const plan = String(body.plan || "");
    const fits = async () => {
      if (!(plan in PRICES) || !PRICES[plan]) return "That plan isn't available yet. Please contact support.";
      if (Object.entries(PRICES).some(([k, v]) => k !== plan && v && v === PRICES[plan]))
        return `Two plans share the same Stripe price, so ${NAMES[plan]} can't be charged correctly yet. Please contact support.`;
      const price = await stripe.prices.retrieve(PRICES[plan]!);
      if (price.unit_amount !== CENTS[plan] || price.recurring?.interval !== "month")
        return `The Stripe price for ${NAMES[plan]} is $${((price.unit_amount || 0) / 100).toFixed(2)}${price.recurring ? " a " + price.recurring.interval : ""}, but ${NAMES[plan]} should be $${(CENTS[plan] / 100).toFixed(2)} a month. Please contact support.`;
      const { data: used, error } = await admin.rpc("kc_student_count", { p_school: school.id });
      if (error) throw error;
      const limit = LIMITS[plan];
      return limit !== null && used > limit
        ? `You have ${used} active students and ${NAMES[plan]} covers ${limit}. Choose a bigger plan, or archive students who have left first.` : null;
    };

    if (body.action === "change") {
      const problem = await fits(); if (problem) return reply({ error: problem }, 400);
      if (!school.stripe_subscription || !["active", "past_due"].includes(school.subscription_status))
        return reply({ error: "No active subscription to change. Choose a plan to subscribe." }, 400);
      const sub = await stripe.subscriptions.retrieve(school.stripe_subscription);
      const item = sub.items.data[0];
      if (item.price.id !== PRICES[plan])
        await stripe.subscriptions.update(sub.id, { items: [{ id: item.id, price: PRICES[plan] }], proration_behavior: "create_prorations", metadata: { school_id: school.id, plan } });
      await admin.from("schools").update({ plan }).eq("id", school.id);
      return reply({ ok: true, plan });
    }

    if (body.action === "checkout") {
      const problem = await fits(); if (problem) return reply({ error: problem }, 400);
      const session = await stripe.checkout.sessions.create({
        mode: "subscription",
        line_items: [{ price: PRICES[plan]!, quantity: 1 }],
        client_reference_id: school.id,
        metadata: { school_id: school.id, plan },
        ...(school.stripe_customer ? { customer: school.stripe_customer } : { customer_email: user.email }),
        subscription_data: { metadata: { school_id: school.id, plan } },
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
