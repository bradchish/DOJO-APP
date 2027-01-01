// KyuConnect: daily automatic billing (Supabase Edge Function named "daily-billing")
//
// Runs once a day (scheduled by automation.sql). It:
//  1. creates invoices for dojos whose automatic billing says a new month or term starts today
//     (as drafts for dojos that want to check them first);
//  2. emails invoices that were created automatically;
//  3. sends one reminder for invoices that are overdue, for dojos that turned reminders on;
//  4. charges autopay (saved card or bank account) for invoices that are due, for dojos taking online payments;
//  5. follows up free trials: a thank-you the day after, then "ready to join?" a few days later;
//  6. sends phone notifications for new and overdue invoices;
//  7. emails each club's owner 3 days before their KyuConnect free trial ends, and again once it has ended.
//  8. emails support (kyusupport) a daily list of new tester feedback from the app (app_feedback table).
// Turn "Verify JWT" OFF for this function; it checks the CRON_SECRET header instead.
//
// Secrets: RESEND_API_KEY, CRON_SECRET (any long random text, the same as in automation.sql),
//          optional FROM_EMAIL and APP_URL. For autopay: STRIPE_SECRET_KEY (and PLATFORM_FEE_PERCENT).
//          For phone notifications: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY.

import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import Stripe from "npm:stripe@17.7.0";
import webpush from "npm:web-push@3.6.7";
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
import { RESEND_KEY, APP_URL, h, money, fmtDate, buildEmail, sendAll, type Row } from "./email.ts";
const TZ = Deno.env.get("TIMEZONE") || "Australia/Sydney";
const todayLocal = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ });


// ---- shared: phone notifications (same code in push.ts and daily-billing.ts) ----
const VAPID_PUBLIC = Deno.env.get("VAPID_PUBLIC_KEY") ?? "", VAPID_PRIVATE = Deno.env.get("VAPID_PRIVATE_KEY") ?? "";
if (VAPID_PUBLIC && VAPID_PRIVATE) webpush.setVapidDetails("mailto:" + (Deno.env.get("SUPPORT_EMAIL") || "kyusupport@gmail.com"), VAPID_PUBLIC, VAPID_PRIVATE);
export async function pushTo(subs: Row[], msg: { title: string; body: string; url?: string; tag?: string }) {
  if (!VAPID_PUBLIC || !VAPID_PRIVATE) return 0;
  const seen = new Set<string>(), list = (subs ?? []).filter(s => s?.endpoint && !seen.has(s.endpoint) && seen.add(s.endpoint));
  if (!list.length) return 0;
  const payload = JSON.stringify({ title: String(msg.title).slice(0, 80), body: String(msg.body ?? "").slice(0, 240), url: msg.url || "/", tag: msg.tag });
  let sent = 0; const gone: string[] = [];
  await Promise.all(list.map(async s => {
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 86400 }); sent++; }
    catch (e) { const code = (e as Row)?.statusCode; if (code === 404 || code === 410) gone.push(s.endpoint); else console.error("push failed", code, (e as Row)?.body); }
  }));
  if (gone.length) await admin.from("push_subscriptions").delete().in("endpoint", gone);
  if (sent) await admin.from("push_subscriptions").update({ last_ok: new Date().toISOString() }).in("endpoint", list.map(s => s.endpoint).filter(e => !gone.includes(e)));
  return sent;
}
// ---- end shared ----
const pushInvoice = async (i: Row, title: string, body: string) => {
  const ids = i.student_id ? [i.student_id] : ((await admin.from("students").select("id").eq("family_id", i.family_id)).data ?? []).map((x: Row) => x.id);
  if (!ids.length) return 0;
  const { data: subs } = await admin.rpc("kc_push_parents", { p_school: i.school_id, p_students: ids, p_kind: "invoices" });
  return pushTo(subs ?? [], { title, body, url: "/#/p/me" });
};

// Charges saved cards / bank accounts for invoices that are due today or earlier (once per invoice).
async function runAutopay(today: string) {
  const key = Deno.env.get("STRIPE_SECRET_KEY"); if (!key) return { charged: 0 };
  const stripe = new Stripe(key, { httpClient: Stripe.createFetchHttpClient() });
  const fee = Math.max(0, Math.min(10, Number(Deno.env.get("PLATFORM_FEE_PERCENT") || 0)));
  const { data: due } = await admin.from("invoices").select("*, families(autopay_on, pay_customer, pay_method), students(autopay_on, pay_customer, pay_method), schools(stripe_account, stripe_ready, online_pay, name)")
    .eq("draft", false).is("paid_on", null).is("autopay_tried_at", null).lte("due_on", today).limit(500);
  let charged = 0;
  for (const i of due ?? []) {
    const payer = i.family_id ? i.families : i.students, sc = i.schools;
    if (!payer?.autopay_on || !payer.pay_method || !payer.pay_customer || !sc?.stripe_ready || !sc.online_pay || !sc.stripe_account) continue;
    const cents = Math.round(Number(i.amount) * 100); if (cents < 50) continue;
    await admin.from("invoices").update({ autopay_tried_at: new Date().toISOString() }).eq("id", i.id);
    try {
      const pm = await stripe.paymentMethods.retrieve(payer.pay_method, {}, { stripeAccount: sc.stripe_account });
      const pi = await stripe.paymentIntents.create({ amount: cents, currency: "aud", customer: payer.pay_customer, payment_method: payer.pay_method,
        payment_method_types: [pm.type], off_session: true, confirm: true,
        description: `${sc.name}: INV-${String(i.number).padStart(4, "0")}`, metadata: { invoice_id: i.id, school_id: i.school_id },
        ...(fee ? { application_fee_amount: Math.round(cents * fee / 100) } : {}) }, { stripeAccount: sc.stripe_account, idempotencyKey: "autopay-" + i.id });
      await admin.from("invoices").update({ pay_intent: pi.id }).eq("id", i.id);
      if (pi.status === "succeeded") await admin.from("invoices").update({ paid_on: today, method: (pm.type === "card" ? "Card" : "Direct debit") + " (autopay)", paid_via: "stripe" }).eq("id", i.id);
      charged++;
    } catch (e) {
      await admin.from("invoices").update({ autopay_error: String((e as Error)?.message || e).slice(0, 300) }).eq("id", i.id);
    }
  }
  return { charged };
}

// Free trial follow-ups for dojos that turned them on (Settings › Sign-up form and waiver).
const fill = (t: string, v: Record<string, string>) => t.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? "");
const textEmail = (to: string, subject: string, text: string) => ({ to, subject, text,
  html: `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#222">${text.split(/\n\n+/).map(p => `<p>${h(p).replace(/\n/g, "<br>").replace(/(https:\/\/[^\s<]+)/g, '<a href="$1">$1</a>')}</p>`).join("")}</div>` });
export const TRIAL_1 = "Hi {first},\n\nThanks for coming to try a class at {school}! We hope {who} enjoyed it.\n\nIf you have any questions about classes, times or prices, just reply to this email.\n\n{school}";
export const TRIAL_2 = "Hi {first},\n\nWe'd love to have {who} keep training with us at {school}. You can join online in a couple of minutes:\n{signup}\n\nAny questions, just reply to this email.\n\n{school}";
async function trialFollowups(today: string, replyFor: (sc: Row) => Promise<string | null>) {
  const { data: schools } = await admin.from("schools").select("*").filter("trial_followup->>on", "eq", "true");
  const items: Row[] = [], step1: string[] = [], step2: string[] = [];
  for (const sc of schools ?? []) {
    const cfg = sc.trial_followup || {}, wait = Math.max(1, Math.min(30, Number(cfg.days ?? 3)));
    const { data: leads } = await admin.from("leads").select("*").eq("school_id", sc.id).in("status", ["booked", "trialled"]).not("email", "is", null).lt("trial_date", today).limit(200);
    for (const l of leads ?? []) {
      const first = String(l.name || "").trim().split(/\s+/)[0] || "there", child = l.student_name && l.student_name !== l.name ? String(l.student_name).split(/\s+/)[0] : "";
      const v = { first, school: sc.name, who: child || "you", child, signup: `${APP_URL}/#/signup/${sc.id}` };
      if (!l.followup1_at) {
        items.push({ id: "1:" + l.id, email: textEmail(l.email, fill(cfg.subject1 || "Thanks for trying {school}!", v), fill(cfg.text1 || TRIAL_1, v)), school: sc, replyTo: await replyFor(sc) });
      } else if (!l.followup2_at && new Date(l.followup1_at).getTime() <= Date.now() - (wait - 0.5) * 864e5) {
        items.push({ id: "2:" + l.id, email: textEmail(l.email, fill(cfg.subject2 || "Ready to join {school}?", v), fill(cfg.text2 || TRIAL_2, v)), school: sc, replyTo: await replyFor(sc) });
      }
    }
  }
  const r = await sendAll(items, "trial follow-up");
  for (const id of r.sent) (id.startsWith("1:") ? step1 : step2).push(id.slice(2));
  const now = new Date().toISOString();
  if (step1.length) await admin.from("leads").update({ followup1_at: now, status: "trialled" }).in("id", step1);
  if (step2.length) await admin.from("leads").update({ followup2_at: now }).in("id", step2);
  return { thanks: step1.length, join: step2.length };
}

// KyuConnect's own trial emails to club owners (from KyuConnect, not from the club). schools.trial_mail remembers what went out.
// These go by email because the Google Play app can't show plans or prices; the link opens in the phone's browser.
const SUPPORT = Deno.env.get("SUPPORT_EMAIL") || "kyusupport@gmail.com";
const ownerOf = async (schoolId: string) => {
  const { data: st } = await admin.from("staff").select("user_id,role").eq("school_id", schoolId).order("created_at").limit(20);
  const pick = (st ?? []).find((x: Row) => x.role === "owner") ?? (st ?? [])[0];
  if (!pick) return null;
  const { data: u } = await admin.auth.admin.getUserById(pick.user_id);
  const user = (u as Row)?.user;
  return user?.email ? { email: user.email as string, first: String(user.user_metadata?.full_name || user.user_metadata?.name || "").trim().split(/\s+/)[0] || "" } : null;
};
const simpleHtml = (t: string) => `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#16181d;max-width:600px">${
  t.split(/\n{2,}/).map(p => `<p style="margin:0 0 14px">${h(p).replace(/(https:\/\/[^\s<]+)/g, '<a href="$1" style="color:#c1121f">$1</a>').replace(/\n/g, "<br>")}</p>`).join("")}</div>`;
async function trialEndingEmails(today: string) {
  const { data: schools } = await admin.from("schools").select("id,name,trial_ends,trial_mail,comped,subscription_status").eq("subscription_status", "trialing").eq("comped", false).not("trial_ends", "is", null);
  const { data: plans } = await admin.from("subscription_plans").select("price_month,sort").eq("active", true).order("sort").limit(1);
  const from = plans?.[0]?.price_month ? ` Plans start at ${plans[0].price_month} a month, and every plan has every feature with unlimited staff logins.` : "";
  const dayMs = 864e5, link = `${APP_URL}/#/settings/subscription`;
  const items = [], kinds = new Map<string, { sc: Row; kind: string }>();
  for (const sc of schools ?? []) {
    const days = Math.round((new Date(sc.trial_ends + "T00:00:00Z").getTime() - new Date(today + "T00:00:00Z").getTime()) / dayMs);
    const sent = sc.trial_mail || {};
    const kind = days >= 1 && days <= 3 && !sent.soon && !sent.ended ? "soon" : days < 0 && days >= -7 && !sent.ended ? "ended" : null;
    if (!kind) continue;
    const owner = await ownerOf(sc.id);
    if (!owner) continue;
    const hi = owner.first ? `Hi ${owner.first},` : "Hi,";
    const when = days === 1 ? "tomorrow" : `in ${days} days`;
    const subject = kind === "soon" ? `Your KyuConnect free trial ends ${when}` : "Your KyuConnect free trial has ended";
    const text = kind === "soon"
      ? `${hi}\n\nThe free trial for ${sc.name} ends ${when}, on ${fmtDate(sc.trial_ends)}. To keep everything running without a break, choose a plan here:\n${link}\n\n${from.trim()}\n\nUsing KyuConnect on your phone? Open that link in your phone's web browser rather than the Google Play app.\n\nAny questions, just reply to this email.\n\nBradley Chisholm\nKyuConnect`
      : `${hi}\n\nThe free trial for ${sc.name} ended on ${fmtDate(sc.trial_ends)}. Choose a plan to pick up where you left off:\n${link}\n\n${from.trim()}\n\nUsing KyuConnect on your phone? Open that link in your phone's web browser rather than the Google Play app.\n\nQuestions, or need a little more time to decide? Just reply to this email.\n\nBradley Chisholm\nKyuConnect`;
    const id = `trial-${kind}:${sc.id}`;
    kinds.set(id, { sc, kind });
    items.push({ id, email: { to: owner.email, subject, text: text.replace(/\n\n\n+/g, "\n\n"), html: simpleHtml(text.replace(/\n\n\n+/g, "\n\n")) }, school: { id: sc.id, name: "KyuConnect" }, replyTo: SUPPORT });
  }
  if (!items.length) return { soon: 0, ended: 0 };
  // deno-lint-ignore no-explicit-any
  const r = await sendAll(items as any, "subscription");
  let soon = 0, ended = 0;
  for (const id of r.sent) {
    const k = kinds.get(id)!; k.kind === "soon" ? soon++ : ended++;
    await admin.from("schools").update({ trial_mail: { ...(k.sc.trial_mail || {}), [k.kind]: today } }).eq("id", k.sc.id);
  }
  return { soon, ended };
}

// 8. tester feedback from the app: one email a day to support with anything new
async function feedbackDigest(today: string) {
  const { data: rows } = await admin.from("app_feedback").select("id,created_at,email,role,kind,message,page,build,android,school_id,schools(name)").is("emailed_on", null).order("created_at").limit(200);
  if (!rows?.length || !SUPPORT) return 0;
  const label: Record<string, string> = { bug: "Broken", confusing: "Confusing", idea: "Idea", praise: "Likes" };
  // deno-lint-ignore no-explicit-any
  const lines = rows.map((r: any, i: number) => `${i + 1}. [${label[r.kind] || r.kind}] ${r.message}\n   From: ${r.email || "unknown"} (${r.role || "?"}${r.schools?.name ? ", " + r.schools.name : ""}) · page ${r.page || "?"} · build ${r.build || "?"}${r.android ? " · Play app" : " · web"} · ${fmtDate(String(r.created_at).slice(0, 10))}`);
  const text = `${rows.length} new feedback message${rows.length === 1 ? "" : "s"} from KyuConnect:\n\n${lines.join("\n\n")}\n\nReply to a tester by emailing the address shown. Keep a note of what you change for the Google Play production access form.`;
  const r = await sendAll([{ id: "feedback:" + today, email: { to: SUPPORT, subject: `KyuConnect feedback: ${rows.length} new`, text, html: simpleHtml(text) }, school: { name: "KyuConnect" }, replyTo: null }] as any, "subscription");
  if (!r.sent.length) return 0;
  await admin.from("app_feedback").update({ emailed_on: today }).in("id", rows.map((x: { id: string }) => x.id));
  return rows.length;
}

Deno.serve(async (req) => {
  const secret = Deno.env.get("CRON_SECRET") ?? "";
  if (!secret || req.headers.get("x-cron-secret") !== secret) return json({ error: "Not allowed" }, 401);
  try {
    const today = todayLocal();
    // 1. new invoices
    const { data: created, error: cErr } = await admin.rpc("kc_create_due_invoices", { p_today: today });
    if (cErr) throw cErr;
    // 4. autopay: charge saved cards and bank accounts for invoices that are due
    const auto = await runAutopay(today).catch(e => { console.error("autopay", e); return { charged: 0 }; });
    if (!RESEND_KEY) return json({ created, autopay: auto.charged, emailed: 0, reminders: 0, note: "RESEND_API_KEY missing, emails not sent" });

    const sel = "*, students(first_name,last_name,email), families(name,payer_name,payer_email), schools(*)";
    const ownerEmail = new Map<string, string | null>();
    const replyFor = async (sc: Row) => {
      if (sc.reply_email) return sc.reply_email;
      if (!ownerEmail.has(sc.id)) {
        const { data: st } = await admin.from("staff").select("user_id").eq("school_id", sc.id).limit(1).maybeSingle();
        const { data: u } = st ? await admin.auth.admin.getUserById(st.user_id) : { data: null };
        ownerEmail.set(sc.id, (u as Row)?.user?.email ?? null);
      }
      return ownerEmail.get(sc.id) ?? null;
    };
    const schoolOk = (sc: Row) => sc.comped || ["active", "past_due"].includes(sc.subscription_status) || (sc.subscription_status === "trialing" && sc.trial_ends >= today);

    // 2. email invoices that were created automatically
    const { data: fresh, error: fErr } = await admin.from("invoices").select(sel)
      .eq("auto_send", true).eq("draft", false).is("emailed_at", null).is("paid_on", null).limit(2000);
    if (fErr) throw fErr;
    const items1 = [];
    for (const i of fresh ?? []) {
      if (!schoolOk(i.schools)) continue;
      const email = buildEmail(i.schools, i, false);
      if (email.to) items1.push({ id: i.id, email, school: i.schools, replyTo: await replyFor(i.schools) });
    }
    const r1 = await sendAll(items1, "invoice");
    if (r1.sent.length) await admin.from("invoices").update({ emailed_at: new Date().toISOString() }).in("id", r1.sent);
    for (const i of (fresh ?? []).filter(x => r1.sent.includes(x.id))) await pushInvoice(i, `New invoice from ${i.schools.name}`, `${i.description}: ${money(i.amount)}, due ${fmtDate(i.due_on)}`).catch(() => 0);

    // 3. one reminder for overdue invoices (dojos that turned reminders on), skipping any the parent says they've paid
    const { data: overdue, error: oErr } = await admin.from("invoices").select(sel)
      .eq("draft", false).is("paid_on", null).is("parent_paid_at", null).is("reminder_sent_at", null).not("emailed_at", "is", null).lt("due_on", today).limit(2000);
    if (oErr) throw oErr;
    const items2 = [];
    for (const i of overdue ?? []) {
      const b = i.schools?.billing || {};
      if (!b.reminders || !schoolOk(i.schools)) continue;
      const days = Number(b.reminder_days ?? 7);
      const dueLimit = new Date(new Date(today + "T00:00:00Z").getTime() - days * 864e5).toISOString().slice(0, 10);
      if (i.due_on > dueLimit) continue;          // not overdue for long enough yet
      const email = buildEmail(i.schools, i, true);
      if (email.to) items2.push({ id: i.id, email, school: i.schools, replyTo: await replyFor(i.schools) });
    }
    const r2 = await sendAll(items2, "reminder");
    if (r2.sent.length) await admin.from("invoices").update({ reminder_sent_at: new Date().toISOString() }).in("id", r2.sent);
    for (const i of (overdue ?? []).filter(x => r2.sent.includes(x.id))) await pushInvoice(i, "Invoice overdue", `${i.description} (${money(i.amount)}) was due ${fmtDate(i.due_on)}. Tap to pay.`).catch(() => 0);

    // 5. free trial follow-ups
    const trials = await trialFollowups(today, replyFor).catch(e => { console.error("trials", e); return { thanks: 0, join: 0 }; });

    // 7. KyuConnect free trial ending / ended emails to club owners
    const kcTrial = await trialEndingEmails(today).catch(e => { console.error("kc trial emails", e); return { soon: 0, ended: 0 }; });
    const feedback = await feedbackDigest(today).catch(e => { console.error("feedback digest", e); return 0; });

    return json({ today, created, autopay: auto.charged, emailed: r1.sent.length, reminders: r2.sent.length, trials, kcTrial, feedback, failed: r1.failed.length + r2.failed.length });
  } catch (e) {
    console.error("daily-billing failed", e);
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});
