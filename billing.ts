// KyuConnect: subscription checkout, plan changes and billing portal (Supabase Edge Function named "billing")
//
// Called by the app (web only, never inside the Android app) when a dojo owner picks a plan,
// switches plans, or taps "Manage billing". Leave "Verify JWT" ON for this function.
//
// Secrets (Supabase > Edge Functions > Secrets):
//   STRIPE_SECRET_KEY      your platform's Stripe key (sk_live_... / sk_test_...)
// Plans, limits and Stripe price IDs live in the database: Table Editor › subscription_plans.
//   (The older secrets STRIPE_PRICE_STARTER / _CLUB / _ACADEMY still work for monthly prices if a plan's stripe_month is empty.)
// Discount codes (e.g. FOUNDER) are made in Stripe › Product catalogue › Coupons. Codes only work on yearly plans.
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
type Plan = { id: string; name: string; students: number | null; locations: number | null; price_month: string | null; price_year: string | null;
  stripe_month: string | null; stripe_year: string | null; active: boolean };
const ENV_MONTH: Record<string, string | undefined> = {
  starter: Deno.env.get("STRIPE_PRICE_STARTER"), club: Deno.env.get("STRIPE_PRICE_CLUB"), academy: Deno.env.get("STRIPE_PRICE_ACADEMY") || Deno.env.get("STRIPE_PRICE_ID"),
};
const priceOf = (p: Plan, interval: string) => (interval === "year" ? p.stripe_year : p.stripe_month || ENV_MONTH[p.id]) || null;
// "$49" -> 4900, "$490.00" -> 49000
const centsOf = (t: string | null) => { const m = String(t ?? "").replace(/,/g, "").match(/\d+(\.\d{1,2})?/); return m ? Math.round(Number(m[0]) * 100) : null; };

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

    const { data: plans, error: pErr } = await admin.from("subscription_plans").select("*").order("sort");
    if (pErr) throw pErr;
    const plan = String(body.plan || ""), interval = body.interval === "year" ? "year" : "month";
    const P = (plans as Plan[]).find(x => x.id === plan);
    const priceId = P ? priceOf(P, interval) : null;
    const per = interval === "year" ? "a year" : "a month";
    // Is the chosen plan set up properly, and big enough for the dojo?
    const fits = async () => {
      if (!P || !priceId) return interval === "year" ? "Yearly billing isn't available for that plan yet. Please choose monthly, or contact support." : "That plan isn't available yet. Please contact support.";
      const others = (plans as Plan[]).flatMap(x => (["month", "year"] as const).map(i => ({ k: x.id + i, id: priceOf(x, i) }))).filter(x => x.id && x.k !== plan + interval);
      if (others.some(x => x.id === priceId)) return `Two plans share the same Stripe price, so ${P.name} can't be charged correctly yet. Please contact support.`;
      const price = await stripe.prices.retrieve(priceId);
      const want = centsOf(interval === "year" ? P.price_year : P.price_month);
      if (price.recurring?.interval !== interval || price.currency !== "aud" || (want !== null && price.unit_amount !== want))
        return `The Stripe price for ${P.name} is $${((price.unit_amount || 0) / 100).toFixed(2)} ${String(price.currency).toUpperCase()}${price.recurring ? " a " + price.recurring.interval : ""}, but it should be ${interval === "year" ? P.price_year : P.price_month} AUD ${per}. Please contact support.`;
      const [{ data: used, error }, { count: locs }] = await Promise.all([
        admin.rpc("kc_student_count", { p_school: school.id }),
        admin.from("locations").select("id", { count: "exact", head: true }).eq("school_id", school.id).eq("active", true)]);
      if (error) throw error;
      if (P.students !== null && used > P.students)
        return `You have ${used} active students and ${P.name} covers ${P.students}. Choose a bigger plan, or archive students who have left first.`;
      if (P.locations !== null && (locs ?? 0) > P.locations)
        return `You have ${locs} locations and ${P.name} covers ${P.locations}. Choose a bigger plan, or remove a location in Settings › Locations first.`;
      return null;
    };

    if (body.action === "change") {
      const problem = await fits(); if (problem) return reply({ error: problem }, 400);
      if (!school.stripe_subscription || !["active", "past_due"].includes(school.subscription_status))
        return reply({ error: "No active subscription to change. Choose a plan to subscribe." }, 400);
      if (!P!.active && school.plan !== plan) return reply({ error: "That plan isn't offered any more." }, 400);
      const sub = await stripe.subscriptions.retrieve(school.stripe_subscription);
      const item = sub.items.data[0];
      // deno-lint-ignore no-explicit-any
      const discounted = ((sub as any).discounts?.length ?? 0) > 0 || !!(sub as any).discount;
      // A founding-member discount is for yearly plans only: moving to monthly ends it for good.
      if (discounted && interval === "month" && !body.drop_discount)
        return reply({ error: "Your founding member price only applies to yearly plans.", needs_confirm: "drop_discount" }, 409);
      if (item.price.id !== priceId)
        await stripe.subscriptions.update(sub.id, { items: [{ id: item.id, price: priceId! }], proration_behavior: "create_prorations",
          ...(discounted && interval === "month" ? { discounts: [] } : {}), metadata: { school_id: school.id, plan, interval } });
      await admin.from("schools").update({ plan, billing_interval: interval, ...(discounted && interval === "month" ? { price_locked: false } : {}) }).eq("id", school.id);
      return reply({ ok: true, plan, interval });
    }

    if (body.action === "checkout") {
      const problem = await fits(); if (problem) return reply({ error: problem }, 400);
      if (!P!.active) return reply({ error: "That plan isn't offered any more." }, 400);
      // Discount codes (like FOUNDER) only on yearly plans. A code typed in the app is checked here;
      // otherwise yearly checkouts show Stripe's own "Add promotion code" box.
      const code = String(body.code || "").trim();
      let discounts: { promotion_code: string }[] | undefined;
      if (code) {
        if (interval !== "year") return reply({ error: "Discount codes only work on yearly plans. Switch to yearly to use it." }, 400);
        const found = await stripe.promotionCodes.list({ code, active: true, limit: 1 });
        const pc = found.data[0];
        if (!pc) return reply({ error: `The code ${code.toUpperCase()} isn't valid, or has been used up.` }, 400);
        discounts = [{ promotion_code: pc.id }];
      }
      const session = await stripe.checkout.sessions.create({
        mode: "subscription",
        line_items: [{ price: priceId!, quantity: 1 }],
        client_reference_id: school.id,
        metadata: { school_id: school.id, plan, interval },
        ...(school.stripe_customer ? { customer: school.stripe_customer } : { customer_email: user.email }),
        subscription_data: { metadata: { school_id: school.id, plan, interval } },
        ...(discounts ? { discounts } : interval === "year" ? { allow_promotion_codes: true } : {}),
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
