// Dojo Tracker: Stripe webhook (Supabase Edge Function named "stripe-webhook")
//
// What it does:
//  - When someone finishes a Stripe payment link from the app, links their Stripe
//    customer to the family/student and turns "Autopay on".
//  - Every time Stripe takes a payment, records a PAID invoice in Payments.
//  - If a payment fails, records an UNPAID invoice and flags autopay as failed.
//  - If the subscription is cancelled, switches autopay off.
//
// Secrets needed (Supabase > Edge Functions > Secrets):
//   STRIPE_SECRET_KEY       sk_live_... (or sk_test_... while testing)
//   STRIPE_WEBHOOK_SECRET   whsec_...  (from the Stripe webhook you create)
//   TIMEZONE (optional)     defaults to Australia/Sydney
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically.

import Stripe from "npm:stripe@17.7.0";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY") ?? "", { httpClient: Stripe.createFetchHttpClient() });
const crypto = Stripe.createSubtleCryptoProvider();
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const TZ = Deno.env.get("TIMEZONE") || "Australia/Sydney";

type Payer = { table: "families" | "students"; id: string; school_id: string };

const idOf = (x: unknown): string | null => typeof x === "string" ? x : (x && typeof x === "object" && "id" in x ? String((x as { id: string }).id) : null);
const dateOf = (secs: number) => new Date(secs * 1000).toLocaleDateString("en-CA", { timeZone: TZ }); // YYYY-MM-DD

// "f_<uuid>" = family, "s_<uuid>" = student (set by the app on the payment link).
async function payerByRef(ref: string | null | undefined): Promise<Payer | null> {
  const m = /^(f|s)_([0-9a-f-]{36})$/i.exec(ref ?? "");
  if (!m) return null;
  const table = m[1].toLowerCase() === "f" ? "families" : "students";
  const { data, error } = await db.from(table).select("id, school_id").eq("id", m[2]).maybeSingle();
  if (error) throw error;
  return data ? { table, ...data } : null;
}

async function payerByCustomer(customer: string): Promise<Payer | null> {
  for (const table of ["families", "students"] as const) {
    const { data, error } = await db.from(table).select("id, school_id").eq("stripe_customer", customer).limit(1).maybeSingle();
    if (error) throw error;
    if (data) return { table, ...data };
  }
  return null;
}

async function setAutopay(p: Payer, fields: Record<string, unknown>) {
  const { error } = await db.from(p.table).update(fields).eq("id", p.id);
  if (error) throw error;
}

// Finds the payer for a Stripe customer. Stripe doesn't promise event order, so if the
// payment arrives before "checkout completed", look the checkout up by subscription.
async function resolvePayer(customer: string, subscription: string | null): Promise<Payer | null> {
  const known = await payerByCustomer(customer);
  if (known || !subscription) return known;
  const sessions = await stripe.checkout.sessions.list({ subscription, limit: 1 });
  const p = await payerByRef(sessions.data[0]?.client_reference_id);
  if (p) await setAutopay(p, { stripe_customer: customer, stripe_subscription: subscription, autopay: "active" });
  return p;
}

// deno-lint-ignore no-explicit-any
const subscriptionOf = (inv: any): string | null =>
  idOf(inv.subscription) ?? idOf(inv.parent?.subscription_details?.subscription) ?? null;

// deno-lint-ignore no-explicit-any
async function recordInvoice(inv: any, paid: boolean) {
  const customer = idOf(inv.customer);
  if (!customer) return;
  const amount = (paid ? inv.amount_paid : inv.amount_due) / 100;
  if (!amount) return; // nothing charged (e.g. a free trial period)
  const p = await resolvePayer(customer, subscriptionOf(inv));
  if (!p) { console.warn("No family/student linked to Stripe customer", customer); return; }
  const issued = dateOf(inv.created);
  const month = new Date(inv.created * 1000).toLocaleDateString("en-AU", { month: "long", year: "numeric", timeZone: TZ });
  const row = {
    school_id: p.school_id,
    student_id: p.table === "students" ? p.id : null,
    family_id: p.table === "families" ? p.id : null,
    description: `Autopay – ${month}`,
    amount,
    issued_on: issued,
    due_on: issued,
    stripe_invoice_id: inv.id,
    paid_on: paid ? dateOf(inv.status_transitions?.paid_at ?? inv.created) : null,
    method: paid ? "Stripe autopay" : null,
    notes: paid ? null : "Automatic payment failed. Stripe will retry it.",
  };
  const { error } = await db.from("invoices").upsert(row, { onConflict: "stripe_invoice_id" });
  if (error) throw error;
  await setAutopay(p, { autopay: paid ? "active" : "past_due" });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Stripe webhook", { status: 200 });
  const body = await req.text();
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(body, req.headers.get("stripe-signature") ?? "",
      Deno.env.get("STRIPE_WEBHOOK_SECRET") ?? "", undefined, crypto);
  } catch (e) {
    console.error("Bad signature", e);
    return new Response("Bad signature", { status: 400 });
  }

  try {
    // deno-lint-ignore no-explicit-any
    const obj = event.data.object as any;
    switch (event.type) {
      case "checkout.session.completed": {
        if (obj.mode !== "subscription") break;
        const p = await payerByRef(obj.client_reference_id);
        if (!p) { console.warn("Checkout without a Dojo Tracker reference:", obj.id); break; }
        await setAutopay(p, { stripe_customer: idOf(obj.customer), stripe_subscription: idOf(obj.subscription), autopay: "active" });
        break;
      }
      case "invoice.paid":
        await recordInvoice(obj, true);
        break;
      case "invoice.payment_failed":
        await recordInvoice(obj, false);
        break;
      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        const p = await payerByCustomer(idOf(obj.customer) ?? "");
        if (!p) break;
        const ended = event.type === "customer.subscription.deleted" || ["canceled", "incomplete_expired", "unpaid"].includes(obj.status);
        await setAutopay(p, { autopay: ended ? "cancelled" : obj.status === "past_due" ? "past_due" : "active" });
        break;
      }
    }
    return new Response(JSON.stringify({ received: true }), { headers: { "Content-Type": "application/json" } });
  } catch (e) {
    console.error("Webhook failed", event.type, e);
    return new Response("Error, Stripe will retry", { status: 500 }); // Stripe retries automatically
  }
});
