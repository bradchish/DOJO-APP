// KyuConnect: subscription webhook (Supabase Edge Function named "billing-webhook")
//
// Stripe calls this when a dojo subscribes, renews, fails a payment or cancels, and it
// updates that dojo's subscription status (which unlocks or locks changes in the app).
// Turn "Verify JWT" OFF for this function: Stripe signs its requests instead.
//
// Secrets: STRIPE_SECRET_KEY, STRIPE_BILLING_WEBHOOK_SECRET (whsec_... of this webhook),
//   and the plan prices STRIPE_PRICE_STARTER / _CLUB / _ACADEMY (to record which plan a dojo is on).
// Stripe events to send: checkout.session.completed, customer.subscription.created,
//   customer.subscription.updated, customer.subscription.deleted

import Stripe from "npm:stripe@17.7.0";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY") ?? "", { httpClient: Stripe.createFetchHttpClient() });
const crypto = Stripe.createSubtleCryptoProvider();
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

const idOf = (x: unknown): string | null => typeof x === "string" ? x : (x && typeof x === "object" && "id" in x ? String((x as { id: string }).id) : null);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Which plan a Stripe price belongs to (same secrets as the "billing" function).
const PLAN_OF: Record<string, string> = {};
for (const [plan, key] of [["academy", "STRIPE_PRICE_ID"], ["starter", "STRIPE_PRICE_STARTER"], ["club", "STRIPE_PRICE_CLUB"], ["academy", "STRIPE_PRICE_ACADEMY"]]) {
  const id = Deno.env.get(key); if (id) PLAN_OF[id] = plan;
}

// Stripe's subscription status -> the app's.
const statusOf = (s: string) =>
  ["active", "trialing"].includes(s) ? "active"
  : ["past_due", "unpaid"].includes(s) ? "past_due"
  : ["canceled", "incomplete_expired", "paused"].includes(s) ? "cancelled"
  : null; // "incomplete": first payment still processing, leave as is

async function update(match: { school_id?: string | null; customer?: string | null; subscription?: string }, fields: Record<string, unknown>) {
  let q = db.from("schools").update(fields);
  if (match.subscription) q = q.eq("stripe_subscription", match.subscription); // only the dojo's current subscription
  if (match.school_id && UUID.test(match.school_id)) q = q.eq("id", match.school_id);
  else if (match.customer) q = q.eq("stripe_customer", match.customer);
  else { console.warn("Can't tell which dojo this is for", match); return; }
  const { error } = await q;
  if (error) throw error;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Billing webhook", { status: 200 });
  const body = await req.text();
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(body, req.headers.get("stripe-signature") ?? "",
      Deno.env.get("STRIPE_BILLING_WEBHOOK_SECRET") ?? "", undefined, crypto);
  } catch (e) {
    console.error("Bad signature", e);
    return new Response("Bad signature", { status: 400 });
  }
  try {
    // deno-lint-ignore no-explicit-any
    const o = event.data.object as any;
    switch (event.type) {
      case "checkout.session.completed":
        if (o.mode === "subscription")
          await update({ school_id: o.client_reference_id }, { stripe_customer: idOf(o.customer), stripe_subscription: idOf(o.subscription), subscription_status: "active",
            ...(["starter", "club", "academy"].includes(o.metadata?.plan) ? { plan: o.metadata.plan } : {}) });
        break;
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        const deleted = event.type === "customer.subscription.deleted";
        const status = deleted ? "cancelled" : statusOf(o.status);
        const end = o.current_period_end ?? o.items?.data?.[0]?.current_period_end;
        const fields: Record<string, unknown> = deleted ? {} : { stripe_customer: idOf(o.customer), stripe_subscription: o.id };
        if (status) fields.subscription_status = status;
        if (end) fields.current_period_end = new Date(end * 1000).toISOString();
        const plan = PLAN_OF[o.items?.data?.[0]?.price?.id];
        if (plan && !deleted) fields.plan = plan;
        // A cancelled old subscription must not lock out a dojo that has since subscribed again.
        await update({ school_id: o.metadata?.school_id, customer: idOf(o.customer), subscription: deleted ? o.id : undefined }, fields);
        break;
      }
    }
    return new Response(JSON.stringify({ received: true }), { headers: { "Content-Type": "application/json" } });
  } catch (e) {
    console.error("Webhook failed", event.type, e);
    return new Response("Error, Stripe will retry", { status: 500 });
  }
});
