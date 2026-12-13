// KyuConnect: sends the dojo's emails (Supabase Edge Function named "send-email")
//
// The app calls this to email invoices and reminders, messages to students or parents
// (we miss you, birthdays, grading invitations) and announcements. Emails go through Resend,
// from "<Dojo>" (sent from KyuConnect's address), and replies go to the dojo.
// Leave "Verify JWT" ON for this function.
//
// Secrets (Supabase > Edge Functions > Secrets):
//   RESEND_API_KEY   your Resend API key (re_...)
//   FROM_EMAIL       optional, default hello@kyuconnect.com.au (any address on your verified domain)
//   APP_URL          optional, default https://app.kyuconnect.com.au

import { createClient } from "npm:@supabase/supabase-js@2.45.4";
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Use POST" }, 405);
  try {
    if (!RESEND_KEY) return reply({ error: "Email sending isn't set up yet (RESEND_API_KEY missing)" }, 500);
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: { user }, error: uErr } = await admin.auth.getUser(token);
    if (uErr || !user) return reply({ error: "Please sign in again" }, 401);
    const body = await req.json().catch(() => ({}));
    // ---- a new message in the app: tell the other side by email (parents can trigger this too) ----
    if (body.notify_message) return await notifyMessage(user, String(body.notify_message));
    // ---- feedback about the app (from a dojo or a parent): emailed to KyuConnect support ----
    if (body.feedback_id) return await sendFeedback(user, String(body.feedback_id));

    const { data: staff, error: sErr } = await admin.from("staff").select("role, schools(*)").eq("user_id", user.id).maybeSingle();
    if (sErr) return reply({ error: "Database error: " + sErr.message }, 500);
    const school = (staff as Row)?.schools;
    if (!school) return reply({ error: "No dojo found for this account" }, 404);
    const active = school.comped || ["active", "past_due"].includes(school.subscription_status) || (school.subscription_status === "trialing" && school.trial_ends >= new Date().toISOString().slice(0, 10));
    if (!active) return reply({ error: "Your subscription isn't active" }, 402);

    const replyTo = school.reply_email || user.email || null;
    const ids_ = (v: unknown) => (Array.isArray(v) ? v : []).filter((x: unknown) => typeof x === "string" && UUID.test(x)).slice(0, 2000) as string[];

    // ---- a message to some students (or their parents) ----
    if (body.message) {
      const subject = String(body.message.subject ?? "").trim().slice(0, 150), text = String(body.message.text ?? "").trim().slice(0, 5000);
      const sids = ids_(body.student_ids);
      if (!subject || !text) return reply({ error: "Write a subject and a message" }, 400);
      if (!sids.length) return reply({ error: "Nobody chosen" }, 400);
      const kind = ["messages", "progress", "cancel"].includes(body.kind) ? body.kind : "messages";   // respects each parent's email choices
      const { data: rec, error: rErr } = await admin.rpc("kc_contacts", { p_school: school.id, p_ids: sids, p_kind: kind });
      if (rErr) return reply({ error: "Database error: " + rErr.message }, 500);
      const items = (rec ?? []).map((r: Row) => ({ id: r.email, email: buildMessage(school, r, subject, text), school, replyTo }));
      const { sent, failed } = await sendAll(items, kind === "progress" ? "progress" : kind === "cancel" ? "cancellation" : "message");
      if (sent.length && body.mark_contacted)
        await admin.from("students").update({ last_contacted: new Date().toISOString().slice(0, 10) }).in("id", sids).eq("school_id", school.id);
      return reply({ sent: sent.length, failed: failed.length, skipped: [] });
    }

    // ---- an announcement to everyone (or one class) ----
    if (body.announcement_id) {
      if (!UUID.test(String(body.announcement_id))) return reply({ error: "Unknown announcement" }, 400);
      const { data: an } = await admin.from("announcements").select("*").eq("id", body.announcement_id).eq("school_id", school.id).maybeSingle();
      if (!an) return reply({ error: "Announcement not found" }, 404);
      const { data: rec, error: rErr } = await admin.rpc("kc_announcement_recipients", { p_id: an.id });
      if (rErr) return reply({ error: "Database error: " + rErr.message }, 500);
      const text = `Hi {first},\n\n${an.body || an.title}\n\n${school.name}`;
      const items = (rec ?? []).map((r: Row) => ({ id: r.email, email: buildMessage(school, r, `${an.title} – ${school.name}`, text, an.title), school, replyTo }));
      const { sent, failed } = await sendAll(items, "announcement");
      if (sent.length) await admin.from("announcements").update({ emailed_at: new Date().toISOString() }).eq("id", an.id);
      return reply({ sent: sent.length, failed: failed.length, skipped: [] });
    }

    // ---- a staff invitation: email the steps to join (owners only) ----
    if (body.staff_invite_id) {
      if ((staff as Row).role !== "owner") return reply({ error: "Only the owner can invite staff" }, 403);
      if (!UUID.test(String(body.staff_invite_id))) return reply({ error: "Unknown invitation" }, 400);
      const { data: inv } = await admin.from("staff_invites").select("*").eq("id", body.staff_invite_id).eq("school_id", school.id).is("accepted_at", null).maybeSingle();
      if (!inv) return reply({ error: "Invitation not found. They may have joined already." }, 404);
      const text = [`Hi,`, ``, `You've been invited to help run ${school.name} on KyuConnect, as ${inv.role === "owner" ? "an owner" : "an instructor"}.`, ``,
        `1. Open ${APP_URL}#/join`, `2. Create your login using this email address: ${inv.email}`, `3. Check your inbox and tap the link to confirm your email. You'll go straight in.`, ``,
        `Thanks,`, `${school.name}`].join("\n");
      const email = buildMessage(school, { email: inv.email, first_name: null, students: null }, `You're invited to ${school.name} on KyuConnect`, text);
      email.html = email.html.replace(" · Parents: ", " · ");
      email.text = text;
      const { sent } = await sendAll([{ id: inv.id, email, school, replyTo }], "invite");
      return sent.length ? reply({ sent: 1 }) : reply({ error: "The email didn't send. Try again in a minute." }, 502);
    }

    // ---- invoices (dojo owners only) ----
    if ((staff as Row).role !== "owner") return reply({ error: "Only the dojo owner can send invoices" }, 403);
    const reminder = !!body.reminder;
    const ids: string[] = (Array.isArray(body.invoice_ids) ? body.invoice_ids : []).filter((x: unknown) => typeof x === "string" && UUID.test(x)).slice(0, 500);
    if (!ids.length) return reply({ error: "No invoices chosen" }, 400);

    const { data: invs, error: iErr } = await admin.from("invoices")
      .select("*, students(first_name,last_name,email), families(name,payer_name,payer_email)").in("id", ids).eq("school_id", school.id);
    if (iErr) return reply({ error: "Database error: " + iErr.message }, 500);
    const skipped: { id: string; reason: string }[] = [], items = [];
    for (const i of invs ?? []) {
      if (i.paid_on) { skipped.push({ id: i.id, reason: "already paid" }); continue; }
      const email = buildEmail(school, i, reminder);
      if (!email.to) { skipped.push({ id: i.id, reason: "no email on file" }); continue; }
      items.push({ id: i.id, email, school, replyTo });
    }
    const { sent, failed } = await sendAll(items);
    if (sent.length) {
      const now = new Date().toISOString();
      await admin.from("invoices").update(reminder ? { reminder_sent_at: now, emailed_at: now } : { emailed_at: now, draft: false }).in("id", sent);
    }
    return reply({ sent: sent.length, failed: failed.length, skipped });
  } catch (e) {
    console.error(e);
    return reply({ error: "Something went wrong sending emails" }, 500);
  }
});

// Emails the other side about a new private message: the parent when the dojo replies, or the dojo
// when a parent writes. At most one email per conversation every 30 minutes, so a chat isn't a flood.
async function sendFeedback(user: Row, id: string) {
  if (!UUID.test(id)) return reply({ error: "Unknown feedback" }, 400);
  const { data: fb } = await admin.from("app_feedback").select("*").eq("id", id).eq("user_id", user.id).maybeSingle();
  if (!fb) return reply({ error: "Feedback not found" }, 404);
  if (fb.emailed_at) return reply({ ok: true });
  const to = Deno.env.get("FEEDBACK_EMAIL") || "kyusupport@gmail.com";
  const kinds: Record<string, string> = { idea: "Idea", problem: "Something's not working", praise: "Praise", other: "Other" };
  const text = [`${kinds[fb.kind] || fb.kind}${fb.rating ? ` · rated ${fb.rating}/5` : ""}`, "", fb.message, "", "----",
    `From: ${fb.email || "unknown"} (${fb.role || "?"})`, `Dojo: ${fb.school_name || "-"}`, `Page: ${fb.page || "-"}`, `Device: ${fb.device || "-"}`,
    `Sent: ${fb.created_at}`].join("\n");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST", headers: { Authorization: `Bearer ${RESEND_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: `KyuConnect feedback <${FROM_EMAIL}>`, to: [to], subject: `KyuConnect feedback: ${kinds[fb.kind] || fb.kind}${fb.school_name ? " – " + fb.school_name : ""}`.slice(0, 150),
      text, ...(fb.email ? { reply_to: fb.email } : {}) }),
  });
  if (!res.ok) { console.error("Resend error", res.status, await res.text()); return reply({ ok: false }); }
  await admin.from("app_feedback").update({ emailed_at: new Date().toISOString() }).eq("id", fb.id);
  return reply({ ok: true });
}

async function notifyMessage(user: Row, id: string) {
  if (!UUID.test(id)) return reply({ error: "Unknown message" }, 400);
  const { data: m } = await admin.from("messages").select("*, threads(*), schools(*)").eq("id", id).maybeSingle();
  if (!m || m.sender !== user.id || m.threads?.kind !== "direct" || m.deleted_at) return reply({ sent: 0 });
  const t = m.threads, school = m.schools;
  const recent = (at: string | null) => !!at && Date.parse(at) > Date.now() - 30 * 60 * 1000;
  const quote = `"${String(m.body).slice(0, 600)}${String(m.body).length > 600 ? "…" : ""}"`;
  if (m.from_staff) {
    if (!String(t.person).includes("@") || recent(t.parent_notified_at)) return reply({ sent: 0 });
    const { data: out } = await admin.rpc("kc_parent_opted_out", { p_email: t.person, p_kind: "messages" });
    if (out) return reply({ sent: 0 });
    const email = buildMessage(school, { email: t.person, first_name: null, students: null }, `New message from ${school.name}`,
      `Hi {first},\n\n${school.name} sent you a message:\n\n${quote}\n\nReply in the app: ${APP_URL}#/p/messages`);
    const { sent } = await sendAll([{ id: t.id, email, school, replyTo: school.reply_email || null }], "chat");
    if (sent.length) await admin.from("threads").update({ parent_notified_at: new Date().toISOString() }).eq("id", t.id);
    return reply({ sent: sent.length });
  }
  if (school.email_parent_messages === false) return reply({ sent: 0 });   // the owner turned these emails off (Settings › Notifications)
  if (recent(t.staff_notified_at)) return reply({ sent: 0 });
  let to: string[] = school.reply_email ? [school.reply_email] : [];
  if (!to.length) {
    const { data: owners } = await admin.from("staff").select("user_id").eq("school_id", school.id).eq("role", "owner");
    for (const o of owners ?? []) { const { data } = await admin.auth.admin.getUserById(o.user_id); if (data?.user?.email) to.push(data.user.email); }
  }
  to = [...new Set(to)].slice(0, 5);
  const items = to.map((addr) => ({ id: addr, school, replyTo: null,
    email: buildMessage(school, { email: addr, first_name: null, students: null }, `New message from ${m.sender_name}`,
      `${m.sender_name} sent ${school.name} a message:\n\n${quote}\n\nReply in ${"KyuConnect"}: ${APP_URL}#/inbox`) }));
  const { sent } = await sendAll(items, "chat");
  if (sent.length) await admin.from("threads").update({ staff_notified_at: new Date().toISOString() }).eq("id", t.id);
  return reply({ sent: sent.length });
}
