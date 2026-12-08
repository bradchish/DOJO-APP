// KyuConnect: Stripe Connect webhook (Supabase Edge Function named "pay-webhook")
//
// Stripe tells this function when a parent pays, when a direct debit clears or fails, when a card or bank account
// is saved for autopay, and when a dojo's Stripe account becomes ready.
// Turn "Verify JWT" OFF for this function (Stripe signs each message instead).
// Secrets: STRIPE_SECRET_KEY, STRIPE_CONNECT_WEBHOOK_SECRET (from the Connect webhook endpoint in Stripe).

import Stripe from "npm:stripe@17.7.0";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY") ?? "", { httpClient: Stripe.createFetchHttpClient() });
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const TZ = Deno.env.get("TIMEZONE") || "Australia/Sydney";
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ });
// deno-lint-ignore no-explicit-any
type Row = any;

const methodLabel = (pm: Row) => pm?.card ? `${pm.card.brand[0].toUpperCase()}${pm.card.brand.slice(1)} •••• ${pm.card.last4}`
  : pm?.au_becs_debit ? `Bank account •••• ${pm.au_becs_debit.last4}` : "Saved payment method";
const methodWord = (pm: Row) => pm?.au_becs_debit ? "Direct debit" : "Card";

async function markPaid(invoiceId: string, pi: Row, schoolId: string, how: string) {
  if (!invoiceId) return;
  await admin.from("invoices").update({ paid_on: today(), method: how + " (online)", paid_via: "stripe", pay_intent: pi?.id ?? pi ?? null, autopay_error: null })
    .eq("id", invoiceId).eq("school_id", schoolId).is("paid_on", null);
}
async function saveMethod(meta: Row, pm: Row, on: boolean) {
  const row = { pay_method: pm.id, pay_method_label: methodLabel(pm), ...(on ? { autopay_on: true } : {}) };
  if (meta.family_id) await admin.from("families").update(row).eq("id", meta.family_id).eq("school_id", meta.school_id);
  else if (meta.student_id) await admin.from("students").update(row).eq("id", meta.student_id).eq("school_id", meta.school_id);
}

Deno.serve(async (req) => {
  const sig = req.headers.get("stripe-signature") ?? "";
  let event: Row;
  try { event = await stripe.webhooks.constructEventAsync(await req.text(), sig, Deno.env.get("STRIPE_CONNECT_WEBHOOK_SECRET") ?? ""); }
  catch (e) { return new Response("Bad signature: " + (e as Error).message, { status: 400 }); }
  const acct = event.account as string | undefined, o = event.data.object as Row;
  try {
    if (event.type === "account.updated") {
      await admin.from("schools").update({ stripe_ready: !!o.charges_enabled }).eq("stripe_account", o.id);
    } else if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
      const m = o.metadata || {};
      if (!acct || !m.school_id) return new Response("ok");
      const { data: sc } = await admin.from("schools").select("id").eq("id", m.school_id).eq("stripe_account", acct).maybeSingle();
      if (!sc) return new Response("ok");   // not one of ours
      if (m.kind === "autopay" && o.setup_intent) {
        const si = await stripe.setupIntents.retrieve(o.setup_intent, { expand: ["payment_method"] }, { stripeAccount: acct });
        await saveMethod(m, si.payment_method, true);
      } else if (m.kind === "invoice" && o.payment_intent) {
        const pi = await stripe.paymentIntents.retrieve(o.payment_intent, { expand: ["payment_method"] }, { stripeAccount: acct });
        if (o.payment_status === "paid" || pi.status === "succeeded") await markPaid(m.invoice_id, pi, m.school_id, methodWord(pi.payment_method));
        else await admin.from("invoices").update({ pay_intent: pi.id }).eq("id", m.invoice_id).eq("school_id", m.school_id);   // direct debit: clears in a few days
        if (m.save && pi.payment_method) await saveMethod(m, pi.payment_method, true);
      }
    } else if (event.type === "payment_intent.succeeded") {
      const m = o.metadata || {};
      if (acct && m.invoice_id) {
        const { data: sc } = await admin.from("schools").select("id").eq("id", m.school_id).eq("stripe_account", acct).maybeSingle();
        if (sc) await markPaid(m.invoice_id, o, m.school_id, o.payment_method_types?.includes("au_becs_debit") && !o.payment_method_types?.includes("card") ? "Direct debit" : (o.charges?.data?.[0]?.payment_method_details?.type === "au_becs_debit" ? "Direct debit" : "Card"));
      }
    } else if (event.type === "payment_intent.payment_failed" || event.type === "checkout.session.async_payment_failed") {
      const m = o.metadata || {};
      const why = o.last_payment_error?.message || "The payment didn't go through";
      if (acct && m.invoice_id) await admin.from("invoices").update({ autopay_error: why.slice(0, 300) }).eq("id", m.invoice_id).eq("school_id", m.school_id).is("paid_on", null);
    }
    return new Response("ok");
  } catch (e) {
    console.error("pay-webhook", event?.type, e);
    return new Response("error", { status: 500 });
  }
});
