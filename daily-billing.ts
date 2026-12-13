// KyuConnect: daily automatic billing (Supabase Edge Function named "daily-billing")
//
// Runs once a day (scheduled by automation.sql). It:
//  1. creates invoices for dojos whose automatic billing says a new month or term starts today
//     (as drafts for dojos that want to check them first);
//  2. emails invoices that were created automatically;
//  3. sends one reminder for invoices that are overdue, for dojos that turned reminders on;
//  4. charges autopay (saved card or bank account) for invoices that are due, for dojos taking online payments;
//  5. follows up free trials: a thank-you the day after, then "ready to join?" a few days later;
//  6. sends phone notifications for new and overdue invoices.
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
const TZ = Deno.env.get("TIMEZONE") || "Australia/Sydney";
const todayLocal = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ });

// ---- shared: builds and sends emails through Resend (same code in send-email.ts and daily-billing.ts) ----
const RESEND_KEY = Deno.env.get("RESEND_API_KEY") ?? "";
const FROM_EMAIL = Deno.env.get("FROM_EMAIL") || "hello@kyuconnect.com.au";
// APP_URL must be a proper https:// address; anything else (a typo like "hhtps://") falls back to the default.
const APP_URL = (() => {
  const raw = String(Deno.env.get("APP_URL") || "").trim().replace(/\/+$/, "");
  return /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(raw) ? raw : "https://app.kyuconnect.com.au";
})();
const APP_HOST = APP_URL.replace(/^https:\/\//, "");

// deno-lint-ignore no-explicit-any
type Row = any;
const h = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const money = (n: unknown) => new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD" }).format(Number(n) || 0);
const invNo = (i: Row) => "INV-" + String(i.number).padStart(4, "0");
const fmtDate = (d: string) => new Date(d.slice(0, 10) + "T00:00:00").toLocaleDateString("en-AU", { day: "numeric", month: "long", year: "numeric" });

// Email layout built from tables with fixed widths, so it looks the same in Outlook (desktop and web), Gmail and Apple Mail.
const FONT = "font-family:Arial,Helvetica,sans-serif";
const para = (html: string, extra = "") => `<p style="margin:0 0 14px;${FONT};font-size:15px;line-height:22px;color:#16181d;${extra}">${html}</p>`;
// Plain text to HTML paragraphs: blank lines split paragraphs, single line breaks stay, and web addresses become links.
const textToHtml = (t: string) => String(t).trim().split(/\n{2,}/).map(p =>
  para(h(p).replace(/(https:\/\/[^\s<]+[^\s<.,;:!?)])/g, '<a href="$1" style="color:#c1121f;text-decoration:underline">$1</a>').replace(/\n/g, "<br>"))).join("");
const button = (url: string, label: string) => `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 18px"><tr>
<td bgcolor="#e63946" style="background:#e63946;border-radius:6px;padding:12px 22px"><a href="${h(url)}" style="${FONT};font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none;display:inline-block">${h(label)}</a></td></tr></table>`;
function frame(school: Row, heading: string, inner: string, footNote: string) {
  return `<!doctype html><html xmlns="http://www.w3.org/1999/xhtml"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting"><title>${h(heading || school.name)}</title>
<!--[if mso]><style>table,td,p,a,h1{font-family:Arial,Helvetica,sans-serif !important}</style><![endif]--></head>
<body style="margin:0;padding:0;background:#f4f5f7">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f4f5f7" style="background:#f4f5f7"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px">
<tr><td bgcolor="#ffffff" style="background:#ffffff;border:1px solid #e5e7eb;border-radius:10px;padding:26px 28px">
<p style="margin:0 0 6px;${FONT};font-size:13px;line-height:18px;color:#6b7280;text-transform:uppercase;letter-spacing:.5px">${h(school.name)}</p>
${heading ? `<h1 style="margin:0 0 18px;${FONT};font-size:22px;line-height:28px;font-weight:bold;color:#16181d">${h(heading)}</h1>` : ""}
${inner}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-top:1px solid #e5e7eb;padding-top:14px">
<p style="margin:0;${FONT};font-size:13px;line-height:19px;color:#6b7280">${footNote} <a href="${h(APP_URL)}" style="color:#c1121f;text-decoration:underline">${h(APP_HOST)}</a> (tap Parents). Questions? Just reply to this email.</p>
</td></tr></table>
</td></tr>
<tr><td align="center" style="padding:14px 0 0"><p style="margin:0;${FONT};font-size:12px;line-height:16px;color:#9ca3af">Sent for ${h(school.name)} by KyuConnect</p></td></tr>
</table></td></tr></table></body></html>`;
}

// Messages and announcements look like an ordinary personal email (white page, no banner, no button, one small link),
// which is what Gmail sorts into Primary rather than Promotions.
function plainFrame(school: Row, inner: string) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${h(school.name)}</title></head>
<body style="margin:0;padding:0;background:#ffffff">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="padding:16px 14px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px"><tr><td>
${inner}
<p style="margin:22px 0 0;${FONT};font-size:12px;line-height:18px;color:#6b7280">${h(school.name)} · Parents: <a href="${h(APP_URL)}" style="color:#6b7280">${h(APP_HOST)}</a> · Just reply to this email with any questions.</p>
</td></tr></table></td></tr></table></body></html>`;
}

// Who the invoice goes to: the family's paying parent, or the student.
export function payerOf(i: Row): { name: string; first: string; email: string | null } {
  if (i.families) { const n = i.families.payer_name || i.families.name || ""; return { name: n, first: n.trim().split(/\s+/)[0] || "there", email: i.families.payer_email || null }; }
  if (i.students) return { name: `${i.students.first_name} ${i.students.last_name || ""}`.trim(), first: i.students.first_name, email: i.students.email || null };
  return { name: "", first: "there", email: null };
}

// The ways this dojo accepts payment, as lines of text.
export function payLines(school: Row, i: Row): { lines: string[]; link: string | null } {
  const m = school.payment_methods || {}, out: string[] = [];
  let link: string | null = null;
  if (m.bank?.on) out.push(`Bank transfer: ${[m.bank.name, m.bank.bsb && "BSB " + m.bank.bsb, m.bank.account && "Account " + m.bank.account].filter(Boolean).join(", ")}`);
  if (m.payid?.on) out.push(`PayID: ${m.payid.id}${m.payid.name ? " (" + m.payid.name + ")" : ""}`);
  if (m.card?.on) out.push("Card or EFTPOS at the dojo");
  if (m.cash?.on) out.push("Cash at the dojo");
  if (m.link?.on && /^https:\/\//.test(m.link.url || "")) {
    link = String(m.link.url).replace(/\{amount\}/g, Number(i.amount).toFixed(2)).replace(/\{invoice\}/g, invNo(i));
    out.push(`${m.link.label || "Pay online"}: ${link}`);
  }
  if (m.notes) out.push(String(m.notes));
  if (!out.length && school.payment_details) out.push(String(school.payment_details));
  return { lines: out, link };
}

export function buildEmail(school: Row, i: Row, reminder: boolean) {
  const p = payerOf(i), pay = payLines(school, i), no = invNo(i);
  const subject = reminder ? `Reminder: invoice ${no} from ${school.name} is due` : `Invoice ${no} from ${school.name}`;
  const intro = reminder
    ? `This is a friendly reminder that invoice ${no} from ${school.name} was due on ${fmtDate(i.due_on)}. If you've already paid, thank you, and please ignore this email.`
    : `Here is your invoice from ${school.name}.`;
  const text = [`Hi ${p.first},`, "", intro, "", `Invoice: ${no}`, `For: ${i.description}`, `Amount: ${money(i.amount)}`, `Due: ${fmtDate(i.due_on)}`,
    ...(i.notes ? [`Note: ${i.notes}`] : []), "", ...(pay.lines.length ? ["How to pay:", ...pay.lines, ""] : []),
    `Please use ${no} as your payment reference.`, "", `You can also see your invoices online: ${APP_URL} (tap Parents).`, "", "Thank you,", school.name].join("\n");
  const row = (k: string, v: string) => `<tr><td style="padding:7px 16px 7px 0;${FONT};font-size:15px;color:#6b7280;border-bottom:1px solid #f0f1f3" width="90">${k}</td><td style="padding:7px 0;${FONT};font-size:15px;font-weight:bold;color:#16181d;border-bottom:1px solid #f0f1f3">${v}</td></tr>`;
  const inner = para(`Hi ${h(p.first)},`) + para(h(intro))
    + `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 18px">${row("Invoice", h(no))}${row("For", h(i.description))}${row("Amount", h(money(i.amount)))}${row("Due", h(fmtDate(i.due_on)))}</table>`
    + (i.notes ? para(h(i.notes)) : "")
    + (pay.link ? button(pay.link, school.payment_methods?.link?.label || "Pay online") : "")
    + (pay.lines.length ? `<p style="margin:0 0 6px;${FONT};font-size:16px;font-weight:bold;color:#16181d">How to pay</p>` + para(pay.lines.map(h).join("<br>")) : "")
    + para(`Please use <strong>${h(no)}</strong> as your payment reference.`);
  return { to: p.email, subject, html: frame(school, reminder ? "Payment reminder" : "Invoice " + no, inner, "See your invoices any time at"), text };
}

// A plain message from the dojo (we miss you, grading invitation, announcement...).
// {first} becomes the reader's first name; {student} the student(s) it's about ("you" when writing to the student).
export function buildMessage(school: Row, r: { email: string; first_name: string | null; students: string | null; self?: boolean }, subject: string, text: string, title?: string) {
  const fill = (s: string) => s.replace(/\{first\}/g, r.first_name || "there").replace(/\{student\}/g, r.self ? "you" : (r.students || ""));
  const body = fill(text), subj = fill(subject).slice(0, 150);
  void title;   // the subject already says it; a big heading makes it look like a newsletter
  return { to: r.email, subject: subj, html: plainFrame(school, textToHtml(body)),
    text: body + `\n\n--\n${school.name} · Parents: ${APP_URL}` };
}

// Sends up to 100 emails per request with Resend's batch API. Returns which invoice ids were sent.
export async function sendAll(items: { id: string; email: ReturnType<typeof buildEmail>; school: Row; replyTo: string | null }[], kind?: string) {
  const sent: string[] = [], failed: string[] = [];
  for (let k = 0; k < items.length; k += 100) {
    const chunk = items.slice(k, k + 100);
    const body = chunk.map(x => ({
      from: `${String(x.school.name).replace(/[<>"\r\n,;]/g, "").slice(0, 60)} <${FROM_EMAIL}>`,
      to: [x.email.to], subject: x.email.subject, html: x.email.html, text: x.email.text,
      ...(x.replyTo ? { reply_to: x.replyTo } : {}),
    }));
    const res = await fetch("https://api.resend.com/emails/batch", {
      method: "POST", headers: { Authorization: `Bearer ${RESEND_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    let ids: string[] = [];
    if (res.ok) { sent.push(...chunk.map(x => x.id)); try { const j = await res.json(); ids = (j?.data || []).map((d: Row) => d.id); } catch { /* no ids */ } }
    else { console.error("Resend error", res.status, await res.text()); failed.push(...chunk.map(x => x.id)); }
    await logEmails(chunk, res.ok, ids, kind);
  }
  return { sent, failed };
}

// Every email a club sends is noted in email_log, so the club can see what went out (More › Emails sent).
const guessKind = (s: string) => /^Reminder:/i.test(s) ? "reminder" : /^Invoice /i.test(s) ? "invoice" : /^New message from/i.test(s) ? "chat" : "message";
export async function logEmails(chunk: { id: string; email: ReturnType<typeof buildEmail>; school: Row }[], ok: boolean, ids: string[], kind?: string) {
  try {
    const rows = chunk.filter(x => x.school?.id && x.email?.to).map((x, n) => ({
      school_id: x.school.id, kind: kind || guessKind(String(x.email.subject || "")), to_email: String(x.email.to).slice(0, 320),
      subject: String(x.email.subject || "").slice(0, 300), status: ok ? "sent" : "failed", ref_id: String(x.id).slice(0, 100), resend_id: ids[n] || null }));
    if (rows.length) { const { error } = await admin.from("email_log").insert(rows); if (error) console.error("email log", error.message); }
  } catch (e) { console.error("email log", e); }
}
// ---- end shared ----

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

    // 3. one reminder for overdue invoices (dojos that turned reminders on)
    const { data: overdue, error: oErr } = await admin.from("invoices").select(sel)
      .eq("draft", false).is("paid_on", null).is("reminder_sent_at", null).not("emailed_at", "is", null).lt("due_on", today).limit(2000);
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

    return json({ today, created, autopay: auto.charged, emailed: r1.sent.length, reminders: r2.sent.length, trials, failed: r1.failed.length + r2.failed.length });
  } catch (e) {
    console.error("daily-billing failed", e);
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});
