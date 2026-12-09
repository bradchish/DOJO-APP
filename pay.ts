// KyuConnect: online payments to the dojo (Supabase Edge Function named "pay")
//
// Uses Stripe Connect: each dojo connects its own Stripe account, and parents' payments go straight to it.
// Leave "Verify JWT" ON for this function.
// Secrets: STRIPE_SECRET_KEY (your platform key, already set for subscriptions),
//          optional PLATFORM_FEE_PERCENT (e.g. 1 to keep 1% of each payment; default 0).
//
// POST { action: "connect", return_url }                         -> { url }        (owner: set up or finish the dojo's Stripe account)
// POST { action: "status" }                                      -> { ready, ... } (owner: is the account ready to take payments?)
// POST { action: "dashboard" }                                   -> { url }        (owner: open their Stripe Express dashboard)
// POST { action: "checkout", invoice_id, save, return_url }      -> { url }        (parent or staff: pay one invoice by card or direct debit)
// POST { action: "autopay", family_id | student_id, return_url } -> { url }        (parent: save a card or bank account to pay invoices automatically)

import Stripe from "npm:stripe@17.7.0";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY") ?? "", { httpClient: Stripe.createFetchHttpClient() });
const FEE = Math.max(0, Math.min(10, Number(Deno.env.get("PLATFORM_FEE_PERCENT") || 0)));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const safeReturn = (u: unknown) => { try { const x = new URL(String(u)); return x.protocol === "https:" || x.hostname === "localhost" ? x.toString() : null; } catch { return null; } };
// deno-lint-ignore no-explicit-any
type Row = any;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Use POST" }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL")!, auth = req.headers.get("Authorization") ?? "";
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const me = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
    const { data: { user } } = await admin.auth.getUser(auth.replace(/^Bearer\s+/i, ""));
    if (!user) return reply({ error: "Please sign in again" }, 401);
    const body = await req.json().catch(() => ({}));
    const back = safeReturn(body.return_url);

    // ---- the dojo owner connects their Stripe account ----
    if (["connect", "status", "dashboard"].includes(body.action)) {
      const { data: st } = await admin.from("staff").select("role, schools(*)").eq("user_id", user.id).maybeSingle();
      const school = st?.schools as Row;
      if (!school || st.role !== "owner") return reply({ error: "Only the dojo owner can set up online payments" }, 403);
      let acct = school.stripe_account as string | null;
      if (body.action === "connect") {
        if (!back) return reply({ error: "Bad return address" }, 400);
        if (!acct) {
          // Express Dashboard for the dojo, Stripe's own pricing, and Stripe (not KyuConnect) liable for losses.
          // This combination needs a newer Stripe API version than the rest of this file, so it's set for this call only.
          const a = await stripe.accounts.create({
            controller: { stripe_dashboard: { type: "express" }, fees: { payer: "account" }, losses: { payments: "stripe" }, requirement_collection: "stripe" },
            country: "AU", email: user.email ?? undefined,
            business_profile: { name: school.name, product_description: "Martial arts classes and memberships", mcc: "7941" },
            capabilities: { card_payments: { requested: true }, transfers: { requested: true }, au_becs_debit_payments: { requested: true } },
            metadata: { school_id: school.id } }, { apiVersion: "2026-11-18.endive" });
          acct = a.id;
          await admin.from("schools").update({ stripe_account: acct }).eq("id", school.id);
        }
        const link = await stripe.accountLinks.create({ account: acct, type: "account_onboarding",
          refresh_url: back.split("#")[0] + "#/settings/payonline", return_url: back.split("#")[0] + "#/settings/payonline" });
        return reply({ url: link.url });
      }
      if (!acct) return reply({ ready: false, connected: false });
      if (body.action === "status") {
        const a = await stripe.accounts.retrieve(acct);
        const ready = !!a.charges_enabled;
        if (ready !== school.stripe_ready) await admin.from("schools").update({ stripe_ready: ready }).eq("id", school.id);
        return reply({ ready, connected: true, details_submitted: a.details_submitted, payouts: a.payouts_enabled, due: a.requirements?.currently_due?.length || 0 });
      }
      const login = await stripe.accounts.createLoginLink(acct);
      return reply({ url: login.url });
    }

    // Finds or makes the payer (family or student) as a customer in the dojo's Stripe account.
    const customerFor = async (info: Row) => {
      if (info.customer) return info.customer as string;
      const c = await stripe.customers.create({ email: info.payer_email || info.email || undefined, name: info.payer_name || info.name || undefined,
        metadata: { family_id: info.family_id ?? "", student_id: info.student_id ?? "", school_id: info.school_id } }, { stripeAccount: info.stripe_account });
      if (info.family_id) await admin.from("families").update({ pay_customer: c.id }).eq("id", info.family_id);
      else await admin.from("students").update({ pay_customer: c.id }).eq("id", info.student_id);
      return c.id;
    };

    // ---- pay one invoice ----
    if (body.action === "checkout") {
      if (!UUID.test(String(body.invoice_id)) || !back) return reply({ error: "Bad request" }, 400);
      const { data: info, error } = await me.rpc("pay_invoice_info", { p_invoice: body.invoice_id });
      if (error) return reply({ error: error.message }, 500);
      if (!info) return reply({ error: "Invoice not found" }, 404);
      if (info.paid_on) return reply({ error: "This invoice is already paid. Thank you!" }, 400);
      if (!info.ready || !info.stripe_account) return reply({ error: "This dojo doesn't take online payments yet" }, 400);
      const cents = Math.round(Number(info.amount) * 100);
      if (cents < 50) return reply({ error: "This amount is too small to pay online" }, 400);
      const customer = await customerFor(info);
      const no = "INV-" + String(info.number).padStart(4, "0");
      const session = await stripe.checkout.sessions.create({
        mode: "payment", customer, payment_method_types: ["card", "au_becs_debit"],
        line_items: [{ quantity: 1, price_data: { currency: "aud", unit_amount: cents, product_data: { name: `${info.description} (${no})`.slice(0, 250) } } }],
        payment_intent_data: { metadata: { invoice_id: info.id, school_id: info.school_id }, description: `${info.school}: ${no}`,
          ...(body.save ? { setup_future_usage: "off_session" } : {}), ...(FEE ? { application_fee_amount: Math.round(cents * FEE / 100) } : {}) },
        metadata: { kind: "invoice", invoice_id: info.id, school_id: info.school_id, save: body.save ? "1" : "", family_id: info.family_id ?? "", student_id: info.student_id ?? "" },
        success_url: back.split("#")[0] + "#/p/me?paid=1", cancel_url: back,
      }, { stripeAccount: info.stripe_account });
      return reply({ url: session.url });
    }

    // ---- save a card or bank account for autopay ----
    if (body.action === "autopay") {
      const fam = UUID.test(String(body.family_id)) ? body.family_id : null, stu = UUID.test(String(body.student_id)) ? body.student_id : null;
      if ((!fam && !stu) || !back) return reply({ error: "Bad request" }, 400);
      const { data: info, error } = await me.rpc("pay_payer_info", { p_family: fam, p_student: fam ? null : stu });
      if (error) return reply({ error: error.message }, 500);
      if (!info) return reply({ error: "Not found" }, 404);
      if (!info.ready || !info.stripe_account) return reply({ error: "This dojo doesn't take online payments yet" }, 400);
      const customer = await customerFor(info);
      const session = await stripe.checkout.sessions.create({
        mode: "setup", customer, currency: "aud", payment_method_types: ["card", "au_becs_debit"],
        metadata: { kind: "autopay", school_id: info.school_id, family_id: info.family_id ?? "", student_id: info.student_id ?? "" },
        success_url: back.split("#")[0] + "#/p/me?autopay=1", cancel_url: back,
      }, { stripeAccount: info.stripe_account });
      return reply({ url: session.url });
    }
    return reply({ error: "Unknown action" }, 400);
  } catch (e) {
    console.error(e);
    return reply({ error: e instanceof Error ? e.message : "Something went wrong" }, 500);
  }
});
