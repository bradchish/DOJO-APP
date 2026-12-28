// KyuConnect: the email code shared by the send-email and daily-billing functions (deployed with each of them).
// Builds invoice emails and plain messages, and sends them through Resend.

import { createClient } from "npm:@supabase/supabase-js@2.45.4";
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

export const RESEND_KEY = Deno.env.get("RESEND_API_KEY") ?? "";
export const FROM_EMAIL = Deno.env.get("FROM_EMAIL") || "hello@kyuconnect.com.au";
// APP_URL must be a proper https:// address; anything else (a typo like "hhtps://") falls back to the default.
export const APP_URL = (() => {
  const raw = String(Deno.env.get("APP_URL") || "").trim().replace(/\/+$/, "");
  return /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(raw) ? raw : "https://app.kyuconnect.com.au";
})();
export const APP_HOST = APP_URL.replace(/^https:\/\//, "");

// deno-lint-ignore no-explicit-any
export type Row = any;
export const h = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
export const money = (n: unknown) => new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD" }).format(Number(n) || 0);
export const invNo = (i: Row) => "INV-" + String(i.number).padStart(4, "0");
export const fmtDate = (d: string) => new Date(d.slice(0, 10) + "T00:00:00").toLocaleDateString("en-AU", { day: "numeric", month: "long", year: "numeric" });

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

// What the club calls itself (Settings › Club details), for wording like "Cash at the gym".
const CLUB_WORDS: Record<string, string> = { dojo: "dojo", dojang: "dojang", academy: "academy", gym: "gym", kwoon: "kwoon", club: "club" };
export const clubWord = (school: Row) => CLUB_WORDS[school?.club_type] || "dojo";

// The ways this club accepts payment, as lines of text.
export function payLines(school: Row, i: Row): { lines: string[]; link: string | null } {
  const m = school.payment_methods || {}, out: string[] = [];
  let link: string | null = null;
  if (m.payid?.on) out.push(`PayID: ${m.payid.id}${m.payid.name ? " (" + m.payid.name + ")" : ""}`);
  if (m.bank?.on) out.push(`Bank transfer: ${[m.bank.name, m.bank.bsb && "BSB " + m.bank.bsb, m.bank.account && "Account " + m.bank.account].filter(Boolean).join(", ")}`);
  if (m.card?.on) out.push(`Card or EFTPOS at the ${clubWord(school)}`);
  if (m.cash?.on) out.push(`Cash at the ${clubWord(school)}`);
  if (m.link?.on && /^https:\/\//.test(m.link.url || "")) {
    link = String(m.link.url).replace(/\{amount\}/g, Number(i.amount).toFixed(2)).replace(/\{invoice\}/g, invNo(i));
    out.push(`${m.link.label || "Pay online"}: ${link}`);
  }
  if (m.notes) out.push(String(m.notes));
  if (!out.length && school.payment_details) out.push(String(school.payment_details));
  return { lines: out, link };
}

// A plain bordered button, for "I've paid this" next to the payment details.
const lightButton = (url: string, label: string) => `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 18px"><tr>
<td bgcolor="#ffffff" style="background:#ffffff;border:2px solid #16181d;border-radius:6px;padding:10px 20px"><a href="${h(url)}" style="${FONT};font-size:15px;font-weight:bold;color:#16181d;text-decoration:none;display:inline-block">${h(label)}</a></td></tr></table>`;

export function buildEmail(school: Row, i: Row, reminder: boolean) {
  const p = payerOf(i), pay = payLines(school, i), no = invNo(i);
  // Opens a page in the app where the parent confirms they've paid; the club then checks it's in the bank.
  const claim = i.claim_token ? `${APP_URL}/#/paid/${i.id}/${i.claim_token}` : null;
  const subject = reminder ? `Reminder: invoice ${no} from ${school.name} is due` : `Invoice ${no} from ${school.name}`;
  const intro = reminder
    ? `This is a friendly reminder that invoice ${no} from ${school.name} was due on ${fmtDate(i.due_on)}. If you've already paid, thank you, and please ignore this email.`
    : `Here is your invoice from ${school.name}.`;
  const text = [`Hi ${p.first},`, "", intro, "", `Invoice: ${no}`, `For: ${i.description}`, `Amount: ${money(i.amount)}`, `Due: ${fmtDate(i.due_on)}`,
    ...(i.notes ? [`Note: ${i.notes}`] : []), "", ...(pay.lines.length ? ["How to pay:", ...pay.lines, ""] : []),
    `Please use ${no} as your payment reference.`, "", ...(claim ? [`Already paid? Let ${school.name} know here: ${claim}`, ""] : []),
    `You can also see your invoices online: ${APP_URL} (tap Parents).`, "", "Thank you,", school.name].join("\n");
  const row = (k: string, v: string) => `<tr><td style="padding:7px 16px 7px 0;${FONT};font-size:15px;color:#6b7280;border-bottom:1px solid #f0f1f3" width="90">${k}</td><td style="padding:7px 0;${FONT};font-size:15px;font-weight:bold;color:#16181d;border-bottom:1px solid #f0f1f3">${v}</td></tr>`;
  const inner = para(`Hi ${h(p.first)},`) + para(h(intro))
    + `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 18px">${row("Invoice", h(no))}${row("For", h(i.description))}${row("Amount", h(money(i.amount)))}${row("Due", h(fmtDate(i.due_on)))}</table>`
    + (i.notes ? para(h(i.notes)) : "")
    + (pay.link ? button(pay.link, school.payment_methods?.link?.label || "Pay online") : "")
    + (pay.lines.length ? `<p style="margin:0 0 6px;${FONT};font-size:16px;font-weight:bold;color:#16181d">How to pay</p>` + para(pay.lines.map(h).join("<br>")) : "")
    + para(`Please use <strong>${h(no)}</strong> as your payment reference.`)
    + (claim ? para("Already paid? Tap the button so we know.", "margin-bottom:6px;color:#6b7280") + lightButton(claim, "I've paid this") : "");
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
