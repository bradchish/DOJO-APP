// KyuConnect: daily automatic billing (Supabase Edge Function named "daily-billing")
//
// Runs once a day (scheduled by automation.sql). It:
//  1. creates invoices for dojos whose automatic billing says a new month or term starts today
//     (as drafts for dojos that want to check them first);
//  2. emails invoices that were created automatically;
//  3. sends one reminder for invoices that are overdue, for dojos that turned reminders on.
// Turn "Verify JWT" OFF for this function; it checks the CRON_SECRET header instead.
//
// Secrets: RESEND_API_KEY, CRON_SECRET (any long random text, the same as in automation.sql),
//          optional FROM_EMAIL and APP_URL.

import { createClient } from "npm:@supabase/supabase-js@2.45.4";
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const TZ = Deno.env.get("TIMEZONE") || "Australia/Sydney";
const todayLocal = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ });

// ---- shared: builds and sends emails through Resend (same code in send-email.ts and daily-billing.ts) ----
const RESEND_KEY = Deno.env.get("RESEND_API_KEY") ?? "";
const FROM_EMAIL = Deno.env.get("FROM_EMAIL") || "hello@kyuconnect.com.au";
const APP_URL = (Deno.env.get("APP_URL") || "https://app.kyuconnect.com.au").replace(/\/$/, "");

// deno-lint-ignore no-explicit-any
type Row = any;
const h = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const money = (n: unknown) => new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD" }).format(Number(n) || 0);
const invNo = (i: Row) => "INV-" + String(i.number).padStart(4, "0");
const fmtDate = (d: string) => new Date(d.slice(0, 10) + "T00:00:00").toLocaleDateString("en-AU", { day: "numeric", month: "long", year: "numeric" });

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
  const row = (k: string, v: string) => `<tr><td style="padding:6px 12px 6px 0;color:#6b7280">${k}</td><td style="padding:6px 0"><strong>${v}</strong></td></tr>`;
  const html = `<!doctype html><html><body style="margin:0;background:#f4f5f7;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#16181d">
<div style="max-width:560px;margin:0 auto;padding:24px 16px"><div style="background:#fff;border-radius:12px;padding:24px">
<p style="margin:0 0 4px;color:#6b7280;font-size:14px">${h(school.name)}</p>
<h1 style="margin:0 0 16px;font-size:22px">${reminder ? "Payment reminder" : "Invoice " + h(no)}</h1>
<p>Hi ${h(p.first)},</p><p>${h(intro)}</p>
<table style="border-collapse:collapse;margin:12px 0 18px;font-size:15px">${row("Invoice", h(no))}${row("For", h(i.description))}${row("Amount", h(money(i.amount)))}${row("Due", h(fmtDate(i.due_on)))}</table>
${i.notes ? `<p>${h(i.notes)}</p>` : ""}
${pay.link ? `<p style="margin:18px 0"><a href="${h(pay.link)}" style="background:#e63946;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:700;display:inline-block">${h(school.payment_methods?.link?.label || "Pay online")}</a></p>` : ""}
${pay.lines.length ? `<h2 style="font-size:16px;margin:18px 0 6px">How to pay</h2><p style="white-space:pre-line;margin:0">${pay.lines.map(h).join("<br>")}</p>` : ""}
<p style="margin-top:14px">Please use <strong>${h(no)}</strong> as your payment reference.</p>
<p style="color:#6b7280;font-size:14px">See your invoices any time at <a href="${h(APP_URL)}">${h(APP_URL.replace(/^https:\/\//, ""))}</a> (tap Parents). Questions? Just reply to this email.</p>
</div><p style="text-align:center;color:#9ca3af;font-size:12px">Sent for ${h(school.name)} by KyuConnect</p></div></body></html>`;
  return { to: p.email, subject, html, text };
}

// A plain message from the dojo (we miss you, grading invitation, announcement...).
// {first} becomes the reader's first name; {student} the student(s) it's about ("you" when writing to the student).
export function buildMessage(school: Row, r: { email: string; first_name: string | null; students: string | null; self?: boolean }, subject: string, text: string, title?: string) {
  const fill = (s: string) => s.replace(/\{first\}/g, r.first_name || "there").replace(/\{student\}/g, r.self ? "you" : (r.students || ""));
  const body = fill(text), subj = fill(subject).slice(0, 150);
  const html = `<!doctype html><html><body style="margin:0;background:#f4f5f7;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#16181d">
<div style="max-width:560px;margin:0 auto;padding:24px 16px"><div style="background:#fff;border-radius:12px;padding:24px">
<p style="margin:0 0 4px;color:#6b7280;font-size:14px">${h(school.name)}</p>
${title ? `<h1 style="margin:0 0 16px;font-size:22px">${h(fill(title))}</h1>` : ""}
<div style="white-space:pre-line;font-size:15px;line-height:1.5">${h(body)}</div>
<p style="color:#6b7280;font-size:14px;margin-top:18px">See progress, invoices and notices at <a href="${h(APP_URL)}">${h(APP_URL.replace(/^https:\/\//, ""))}</a> (tap Parents). Questions? Just reply to this email.</p>
</div><p style="text-align:center;color:#9ca3af;font-size:12px">Sent for ${h(school.name)} by KyuConnect</p></div></body></html>`;
  return { to: r.email, subject: subj, html, text: body + `\n\n${APP_URL} (tap Parents)` };
}

// Sends up to 100 emails per request with Resend's batch API. Returns which invoice ids were sent.
export async function sendAll(items: { id: string; email: ReturnType<typeof buildEmail>; school: Row; replyTo: string | null }[]) {
  const sent: string[] = [], failed: string[] = [];
  for (let k = 0; k < items.length; k += 100) {
    const chunk = items.slice(k, k + 100);
    const body = chunk.map(x => ({
      from: `${String(x.school.name).replace(/[<>"\r\n]/g, "").slice(0, 60)} via KyuConnect <${FROM_EMAIL}>`,
      to: [x.email.to], subject: x.email.subject, html: x.email.html, text: x.email.text,
      ...(x.replyTo ? { reply_to: x.replyTo } : {}),
    }));
    const res = await fetch("https://api.resend.com/emails/batch", {
      method: "POST", headers: { Authorization: `Bearer ${RESEND_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    if (res.ok) sent.push(...chunk.map(x => x.id));
    else { console.error("Resend error", res.status, await res.text()); failed.push(...chunk.map(x => x.id)); }
  }
  return { sent, failed };
}
// ---- end shared ----

Deno.serve(async (req) => {
  const secret = Deno.env.get("CRON_SECRET") ?? "";
  if (!secret || req.headers.get("x-cron-secret") !== secret) return json({ error: "Not allowed" }, 401);
  try {
    const today = todayLocal();
    // 1. new invoices
    const { data: created, error: cErr } = await admin.rpc("kc_create_due_invoices", { p_today: today });
    if (cErr) throw cErr;
    if (!RESEND_KEY) return json({ created, emailed: 0, reminders: 0, note: "RESEND_API_KEY missing, emails not sent" });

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
    const r1 = await sendAll(items1);
    if (r1.sent.length) await admin.from("invoices").update({ emailed_at: new Date().toISOString() }).in("id", r1.sent);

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
    const r2 = await sendAll(items2);
    if (r2.sent.length) await admin.from("invoices").update({ reminder_sent_at: new Date().toISOString() }).in("id", r2.sent);

    return json({ today, created, emailed: r1.sent.length, reminders: r2.sent.length, failed: r1.failed.length + r2.failed.length });
  } catch (e) {
    console.error("daily-billing failed", e);
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});
