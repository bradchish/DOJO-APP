(() => {
"use strict";

const cfg = window.APP_CONFIG || {};
const root = document.getElementById("app");
const DAYS = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
const LAPSED_DAYS = 14;          // "not seen" warning after this many days
const CURRENCY = "AUD";
const METHODS = ["Bank transfer", "Cash", "Card", "Other"];
const LEAD_STATUS = [["new","New enquiry"],["booked","Trial booked"],["trialled","Trialled"],["joined","Joined"],["lost","Lost"]];
const SOURCES = ["Website","Walk-in","Phone","Facebook","Instagram","Google","Referral","Other"];

/* ---------- helpers ---------- */
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const iso = d => d.getFullYear() + "-" + String(d.getMonth()+1).padStart(2,"0") + "-" + String(d.getDate()).padStart(2,"0");
const todayIso = () => iso(new Date());
const nullIfEmpty = v => (v === undefined || v === null || String(v).trim() === "") ? null : String(v).trim();
const view = () => document.getElementById("view");
const fmtTime = t => { const [h,m] = String(t).split(":").map(Number); return ((h % 12) || 12) + ":" + String(m).padStart(2,"0") + (h < 12 ? "am" : "pm"); };
const fmtDate = d => d ? new Date(String(d).slice(0,10) + "T00:00:00").toLocaleDateString(undefined, {day:"numeric", month:"short", year:"numeric"}) : "";
const daysAgo = d => Math.floor((new Date(todayIso() + "T00:00:00") - new Date(String(d).slice(0,10) + "T00:00:00")) / 864e5);
const fullName = s => (s.first_name + " " + (s.last_name || "")).trim();
const beltText = s => (s.belt || "No belt") + (s.stripes ? ` (${s.stripes} stripe${s.stripes > 1 ? "s" : ""})` : "");
const loading = () => { view().innerHTML = `<p class="muted">Loading…</p>`; return view(); };
const opt = (value, label, sel) => `<option value="${esc(value)}" ${String(value) === String(sel ?? "") ? "selected" : ""}>${esc(label)}</option>`;

function toast(msg, bad) {
  const t = document.createElement("div");
  t.className = "toast" + (bad ? " bad" : "");
  t.setAttribute("role", "status");
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3500);
}
// Runs a Supabase query, shows errors, returns the data.
async function q(promise) {
  const { data, error } = await promise;
  if (error) { toast(error.message, true); throw error; }
  return data;
}
const guard = fn => async (...a) => { try { await fn(...a); } catch (e) { console.error(e); toast("Error: " + (e && e.message ? e.message : e), true); } };
async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast("Copied"); }
  catch { prompt("Copy this:", text); }
}

/* ---------- money, invoices, messages ---------- */
const money = n => new Intl.NumberFormat("en-AU", { style: "currency", currency: CURRENCY }).format(Number(n) || 0);
const invNo = i => "INV-" + String(i.number).padStart(4, "0");
const invStatus = i => i.paid_on ? "paid" : (i.due_on < todayIso() ? "overdue" : "due");
const statusTag = i => ({
  paid: `<span class="tag ok">Paid</span>`,
  overdue: `<span class="tag warn">Overdue</span>`,
  due: `<span class="tag">Due ${fmtDate(i.due_on)}</span>`
})[invStatus(i)];
const addDays = (d, n) => { const x = new Date(d + "T00:00:00"); x.setDate(x.getDate() + n); return iso(x); };
const thisMonth = () => new Date().toLocaleDateString("en-AU", { month: "long", year: "numeric" });
const sum = rows => rows.reduce((t, i) => t + Number(i.amount || 0), 0);
const INV_SEL = "*, students(id,first_name,last_name,email), families(id,name,payer_name,payer_email)";
const mailHref = (to, subject, body) => `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
const smsHref = (phone, body) => `sms:${String(phone).replace(/[^\d+]/g, "")}?&body=${encodeURIComponent(body)}`;
const firstWord = s => String(s || "").trim().split(/\s+/)[0] || "";
// Phone numbers for sign-in are stored as digits with country code: "0412 345 678" -> "61412345678" (Australia by default).
const normPhone = v => {
  let d = String(v || "").replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1); else if (d.startsWith("0")) d = "61" + d.slice(1); else if (/^4\d{8}$/.test(d)) d = "61" + d;
  return /^\d{8,15}$/.test(d) ? d : null;
};
const showPhone = d => d && /^614\d{8}$/.test(d) ? `0${d.slice(2, 5)} ${d.slice(5, 8)} ${d.slice(8)}` : (d ? "+" + d : "");

// Who an invoice is addressed to: a family (parent pays) or a single student.
function payerOf(i) {
  if (i.families) {
    const f = i.families, name = f.payer_name || f.name;
    return { key: "f_" + f.id, href: "#/family/" + f.id, name, sub: f.payer_name ? f.name : "", first_name: firstWord(name), email: f.payer_email };
  }
  if (i.students) {
    const s = i.students;
    return { key: "s_" + s.id, href: "#/student/" + s.id, name: fullName(s), sub: "", first_name: s.first_name, email: s.email };
  }
  return { key: "", href: "#/payments", name: "Deleted", sub: "", first_name: "", email: null };
}

function invoiceMailto(inv, payer) {
  const school = ctx.school;
  const lines = [
    `Hi ${payer.first_name},`, "",
    `Here is your invoice from ${school.name}.`, "",
    `Invoice: ${invNo(inv)}`,
    `For: ${inv.description}`,
    `Amount: ${money(inv.amount)}`,
    `Due: ${fmtDate(inv.due_on)}`
  ];
  if (inv.notes) lines.push(`Note: ${inv.notes}`);
  if (school.payment_details) lines.push("", "How to pay:", school.payment_details);
  lines.push("", `Please use ${invNo(inv)} as your payment reference.`, "", "Thank you,", school.name);
  return mailHref(payer.email, `Invoice ${invNo(inv)} from ${school.name}`, lines.join("\r\n"));
}

// Students with an unpaid, overdue invoice (their own or their family's).
async function overdueCheck() {
  const { data, error } = await sb.from("invoices").select("student_id,family_id").is("paid_on", null).lt("due_on", todayIso());
  const s = new Set(), f = new Set();
  (error ? [] : data).forEach(r => { if (r.student_id) s.add(r.student_id); if (r.family_id) f.add(r.family_id); });
  return st => s.has(st.id) || (!!st.family_id && f.has(st.family_id));
}

// Best way to reach a student: their own details, or their family's.
function contactFor(s) {
  const fam = s.families || null;
  const own = !!(s.email || s.phone);
  return {
    email: s.email || fam?.payer_email || null,
    phone: s.phone || fam?.payer_phone || null,
    viaParent: !own && !!fam,
    first: !own && fam ? firstWord(fam.payer_name || fam.name) : s.first_name
  };
}
function missYouText(s) {
  const c = contactFor(s), school = ctx.school.name;
  return c.viaParent
    ? `Hi ${c.first}, we've missed ${s.first_name} at ${school} lately! Hope all is well. Classes are running as usual and we'd love to see ${s.first_name} back on the mat. Let us know if there's anything we can help with.`
    : `Hi ${s.first_name}, we've missed you at ${school} lately! Hope all is well. Classes are running as usual and we'd love to see you back on the mat. Let us know if there's anything we can help with.`;
}
function nudgeButtons(s) {
  const c = contactFor(s), t = missYouText(s);
  const html = (c.email ? `<a class="btn ghost small" data-nudge="${s.id}" href="${esc(mailHref(c.email, `We miss you at ${ctx.school.name}`, t))}">Email</a>` : "")
    + (c.phone ? `<a class="btn ghost small" data-nudge="${s.id}" href="${esc(smsHref(c.phone, t))}">Text</a>` : "");
  return html || `<span class="note">No email or phone on file</span>`;
}
// Records that a student was messaged (so you don't message them twice).
async function markContacted(id) {
  await q(sb.from("students").update({ last_contacted: todayIso() }).eq("id", id));
}

/* ---------- plans and billing ---------- */
async function loadPlans() {
  return q(sb.from("plans").select("*").eq("active", true).order("amount"));
}
const planLabel = p => `${p.name} – ${money(p.amount)}${p.per_family ? " (whole family)" : ""}`;

// Works out who gets billed and how much: one invoice per family, one per student not in a family.
function billingRun(students, families, plans) {
  const P = new Map(plans.map(p => [p.id, p])), fee = ctx.school.default_fee;
  const indiv = s => s.plan_id && P.has(s.plan_id) ? Number(P.get(s.plan_id).amount) : (fee == null ? null : Number(fee));
  const active = students.filter(s => s.active), famIds = new Set(families.map(f => f.id)), out = [];
  for (const f of families) {
    const kids = active.filter(s => s.family_id === f.id);
    if (!kids.length) continue;
    let amount;
    if (f.plan_id && P.has(f.plan_id)) amount = Number(P.get(f.plan_id).amount);
    else { const parts = kids.map(indiv); amount = parts.some(x => x == null) ? null : parts.reduce((a, b) => a + b, 0); }
    out.push({ key: "f_" + f.id, family_id: f.id, student_id: null, name: f.name, names: kids.map(k => k.first_name), amount, autopay: f.autopay === "active" });
  }
  for (const s of active.filter(s => !s.family_id || !famIds.has(s.family_id)))
    out.push({ key: "s_" + s.id, family_id: null, student_id: s.id, name: fullName(s), names: [s.first_name], amount: indiv(s), autopay: s.autopay === "active" });
  return { payers: out, indiv };
}

// Autopay box for a family or a student who isn't in a family.
function autopayCard(p, plans) {
  if (!cfg.MEMBER_AUTOPAY) return "";
  const linked = plans.filter(x => x.stripe_link);
  const tag = { active: `<span class="tag ok">Autopay on</span>`, past_due: `<span class="tag warn">Autopay payment failed</span>`, cancelled: `<span class="tag off">Autopay cancelled</span>` }[p.autopay] || `<span class="tag off">Autopay off</span>`;
  if (p.autopay === "active" || p.autopay === "past_due")
    return `<div class="card"><p>${tag}</p><p class="note">Stripe charges them automatically and each payment shows up in Payments. ${p.autopay === "past_due" ? "Stripe will retry the payment. " : ""}Change or cancel it in your Stripe dashboard.</p></div>`;
  if (!linked.length)
    return `<div class="card"><p>${tag}</p><p class="note">To offer autopay, add a Stripe payment link to a plan in <a href="#/settings">Settings</a>.</p></div>`;
  if (!p.email)
    return `<div class="card"><p>${tag}</p><p class="note">Add an email address to send them an autopay link.</p></div>`;
  return `<div class="card autopay"><p>${tag}</p>
    <label style="margin-top:10px">Plan to pay automatically<select class="ap-plan">${linked.map(x => opt(x.id, planLabel(x), p.plan_id)).join("")}</select></label>
    <div class="actions"><a class="btn small ap-mail" href="#">Email autopay link</a><button class="btn ghost small ap-copy" type="button">Copy link</button></div>
    <p class="note">They enter their card or bank account on Stripe's secure page. Once done, this switches to "Autopay on" by itself.</p></div>`;
}
function bindAutopay(p, plans) {
  const card = document.querySelector(".card.autopay"); if (!card) return;
  const sel = card.querySelector(".ap-plan"), mail = card.querySelector(".ap-mail");
  const plan = () => plans.find(x => x.id === sel.value);
  const url = () => plan().stripe_link + (plan().stripe_link.includes("?") ? "&" : "?")
    + "client_reference_id=" + p.kind + "_" + p.id + "&prefilled_email=" + encodeURIComponent(p.email);
  const update = () => {
    const school = ctx.school.name;
    mail.href = mailHref(p.email, `Set up automatic payments – ${school}`, [
      `Hi ${p.first_name},`, "",
      `You can now pay your ${school} fees automatically (${plan().name}, ${money(plan().amount)}). It takes about two minutes with a card or bank account:`, "",
      url(), "",
      "Once it's set up, fees are paid automatically and you won't need to pay invoices by hand.", "",
      "Thank you,", school].join("\r\n"));
  };
  sel.onchange = update; update();
  card.querySelector(".ap-copy").onclick = () => copy(url());
}

/* ---------- big lists and totals ---------- */
// Supabase sends at most 1,000 rows per request, so long lists are fetched page by page.
async function fetchAll(make, page = 1000) {
  const out = [];
  for (let from = 0; ; from += page) {
    const rows = await q(make().range(from, from + page - 1));
    out.push(...rows);
    if (rows.length < page) return out;
  }
}
// Per-student totals worked out by the database: last seen, classes, since grading, minutes trained.
async function loadStats(ids) {
  const rows = await fetchAll(() => { const b = sb.from("student_stats").select("*").order("student_id"); return ids ? b.in("student_id", ids) : b; });
  return new Map(rows.map(r => [r.student_id, r]));
}
const MILESTONES = [10, 25, 50, 75, 100, 150, 200, 250, 300, 400, 500, 750, 1000];
const ordinal = n => { const v = n % 100; return n + (v >= 11 && v <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th")); };
const ageOn = (dob, on = todayIso()) => {
  if (!dob) return null;
  const [y, m, d] = dob.split("-").map(Number), [Y, M, D] = on.split("-").map(Number);
  return Y - y - (M < m || (M === m && D < d) ? 1 : 0);
};
const isBirthday = (dob, on) => !!dob && dob.slice(5, 10) === on.slice(5, 10);
// Days until next birthday within `within` days, or -1.
const birthdayIn = (dob, within = 7) => { for (let i = 0; i <= within; i++) if (isBirthday(dob, addDays(todayIso(), i))) return i; return -1; };

/* ---------- grading ---------- */
function gradingProgress(s, st, rules = ctx.school) {
  const since = st?.last_graded || s.joined;
  const classes = st?.classes_since_grading ?? 0;
  const months = Math.floor(daysAgo(since) / 30.44);
  const needC = rules.grading_min_classes ?? 30, needM = rules.grading_min_months ?? 3;
  const ready = classes >= needC && months >= needM;
  const pct = Math.min(1, needC ? classes / needC : 1) * 0.7 + Math.min(1, needM ? months / needM : 1) * 0.3;
  return { since, classes, months, needC, needM, ready, pct };
}

/* ---------- class times ---------- */
const mins = t => { const [h, m] = String(t).split(":").map(Number); return h * 60 + m; };
const classLength = c => c && c.end_time ? Math.max(0, mins(c.end_time) - mins(c.start_time)) : 0;
const classWhen = c => `${DAYS[c.weekday].slice(0,3)} ${fmtTime(c.start_time)}${c.end_time ? "–" + fmtTime(c.end_time) : ""}`;
const fmtHours = m => { const h = Math.floor(m / 60), r = Math.round(m % 60); return h ? `${h}h${r ? " " + r + "m" : ""}` : `${r}m`; };
// The date this class falls on that's closest to today (today if it's on today).
function nearestDay(weekday, from = todayIso()) {
  const d = new Date(from + "T00:00:00");
  const fwd = (weekday - d.getDay() + 7) % 7, back = fwd ? 7 - fwd : 0;
  return addDays(from, fwd <= back ? fwd : -back);
}

/* ---------- pop-up panels and multi-select ---------- */
// Opens a panel with a form. onSubmit(form) does the work; the panel closes when it succeeds.
function sheet(title, body, onSubmit, submitLabel = "Apply") {
  const wrap = document.createElement("div");
  wrap.className = "sheet-wrap";
  wrap.innerHTML = `<form class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}"><h2>${esc(title)}</h2>${body}
    <div class="actions" style="margin-top:14px"><button class="btn" type="submit">${esc(submitLabel)}</button><button class="btn ghost" type="button" data-close>Cancel</button></div></form>`;
  document.body.appendChild(wrap);
  const f = wrap.querySelector("form"), close = () => wrap.remove();
  wrap.addEventListener("click", e => { if (e.target === wrap || e.target.closest("[data-close]")) close(); });
  wrap.addEventListener("keydown", e => { if (e.key === "Escape") close(); });
  f.onsubmit = guard(async e => {
    e.preventDefault();
    const btn = f.querySelector("[type=submit]"); btn.disabled = true;
    try { if (await onSubmit(f) !== false) close(); } finally { btn.disabled = false; }
  });
  setTimeout(() => f.querySelector("input:not([type=hidden]),select,textarea")?.focus(), 50);
  return f;
}
// Bar fixed above the tabs: "3 selected [action] [action]".
function bulkBar(count, actions, onAction) {
  let el = document.getElementById("bulkbar");
  if (!count) { if (el) el.remove(); return; }
  if (!el) { el = document.createElement("div"); el.id = "bulkbar"; el.className = "bulkbar"; root.appendChild(el); }
  el.innerHTML = `<span class="bulk-count"><b>${count}</b> selected</span>${actions.map(([k, l]) => `<button type="button" class="btn small ${k === "clear" ? "ghost" : ""}" data-bulk="${k}">${l}</button>`).join("")}`;
  el.onclick = e => { const b = e.target.closest("[data-bulk]"); if (b) onAction(b.dataset.bulk); };
}
const selectToggle = on => `<button type="button" class="btn ghost" id="sel-toggle" aria-pressed="${on}">${on ? "Done" : "Select"}</button>`;

/* ---------- bulk actions on students ---------- */
const STUDENT_BULK = [["form","Send form"],["bill","Create invoice"],["grade","Record grading"],["plan","Set plan"],["family","Family"],["attend","Add attendance"],["email","Email"],["archive","Archive / restore"],["clear","Clear"]];

async function bulkStudents(action, list) {
  const n = list.length, ids = list.map(s => s.id), who = `${n} student${n > 1 ? "s" : ""}`;
  if (action === "grade") return bulkGrading(list);
  if (action === "bill") return bulkBilling(ids);
  if (action === "plan") {
    const plans = await loadPlans();
    return sheet(`Set plan for ${who}`, `<label>Plan<select name="plan_id">${opt("", "No plan (usual fee)")}${plans.map(p => opt(p.id, planLabel(p))).join("")}</select></label>`, async f => {
      await q(sb.from("students").update({ plan_id: nullIfEmpty(f.plan_id.value) }).in("id", ids));
      toast(`Plan updated for ${who}`); route();
    });
  }
  if (action === "family") {
    const fams = await q(sb.from("families").select("id,name").order("name"));
    return sheet(`Family for ${who}`, `<label>Family<select name="family_id">${opt("", "Not in a family")}${fams.map(x => opt(x.id, x.name)).join("")}${opt("__new", "+ New family…")}</select></label>
      <label class="new-fam" hidden>New family name<input name="new_name" maxlength="80" placeholder="e.g. Smith family"></label>`, async f => {
      let fid = nullIfEmpty(f.family_id.value);
      if (fid === "__new") {
        if (!f.new_name.value.trim()) { toast("Name the new family", true); return false; }
        fid = (await q(sb.from("families").insert({ name: f.new_name.value.trim() }).select("id").single())).id;
      }
      await q(sb.from("students").update({ family_id: fid }).in("id", ids));
      toast(fid ? `${who} added to family` : `${who} removed from their family`); route();
    }).family_id.addEventListener("change", e => { const box = e.target.form.querySelector(".new-fam"); box.hidden = e.target.value !== "__new"; });
  }
  if (action === "attend") return bulkAttendance(list);
  if (action === "form") return sendFormSheet(ids);
  if (action === "email") {
    const full = await q(sb.from("students").select("id,first_name,email,families(payer_email)").in("id", ids));
    const emails = [...new Set(full.map(s => s.email || s.families?.payer_email).filter(Boolean))];
    const missing = full.filter(s => !s.email && !s.families?.payer_email).map(s => s.first_name);
    if (!emails.length) { toast("None of them have an email on file", true); return; }
    return sheet(`Email ${who}`, `<p class="note" style="margin-top:0">Opens your mail app with everyone in BCC, so they can't see each other's addresses.${missing.length ? ` No email for: ${esc(missing.join(", "))}.` : ""}</p>
      <label>Subject<input name="subject" required value="${esc(ctx.school.name)}"></label>
      <label>Message<textarea name="body" rows="6">Hi all,\n\n\n\nThanks,\n${esc(ctx.school.name)}</textarea></label>`, async f => {
      location.href = `mailto:?bcc=${emails.map(encodeURIComponent).join(",")}&subject=${encodeURIComponent(f.subject.value)}&body=${encodeURIComponent(f.body.value.replace(/\n/g, "\r\n"))}`;
    }, "Open in mail app");
  }
  if (action === "archive") {
    const allArchived = list.every(s => !s.active);
    if (!confirm(`${allArchived ? "Restore" : "Archive"} ${who}?`)) return;
    await q(sb.from("students").update({ active: allArchived }).in("id", ids));
    toast(`${who} ${allArchived ? "restored" : "archived"}`); route();
  }
}

// Invoice the selected students: their plan amounts or one fixed amount, siblings grouped per family.
async function bulkBilling(ids) {
  const [studs, plans] = await Promise.all([
    q(sb.from("students").select("id,first_name,last_name,email,plan_id,family_id,autopay, families(id,name,plan_id,payer_email,autopay)").in("id", ids)),
    loadPlans()
  ]);
  const P = new Map(plans.map(p => [p.id, p])), fee = ctx.school.default_fee;
  const planAmt = s => s.plan_id && P.has(s.plan_id) ? Number(P.get(s.plan_id).amount) : (fee == null ? null : Number(fee));
  const f = sheet(`Create invoices for ${studs.length} student${studs.length > 1 ? "s" : ""}`, `
    <label>Description<input name="description" required maxlength="100" value="${esc("Membership fee – " + thisMonth())}"></label>
    <div class="checks">
      <label><input type="radio" name="amode" value="plan" checked>Each student's plan amount</label>
      <label><input type="radio" name="amode" value="fixed">The same amount each:</label></div>
    <label class="fixed-amt" hidden>Amount per student<input name="amount" type="number" min="0" step="0.01" placeholder="e.g. 45 for a grading or camp"></label>
    <label class="inline-check"><input type="checkbox" name="group" checked>Bill brothers and sisters together (one invoice per family, sent to the parent)</label>
    <label class="inline-check"><input type="checkbox" name="skip_autopay" checked>Skip anyone on autopay</label>
    <label>Due date<input name="due_on" type="date" required value="${addDays(todayIso(), 14)}"></label>
    <p class="stat preview-bill"></p>`, async f => {
    const r = plan(f);
    if (!r.todo.length) { toast("Nothing to invoice", true); return false; }
    await q(sb.from("invoices").insert(r.todo.map(x => ({ student_id: x.student_id, family_id: x.family_id, description: x.description, amount: x.amount, due_on: f.due_on.value }))));
    toast(`${r.todo.length} invoice${r.todo.length > 1 ? "s" : ""} created`);
    location.hash = "#/payments";
  }, "Create invoices");
  function plan(f) {
    const base = f.description.value.trim(), fixed = f.amode.value === "fixed" ? Number(f.amount.value) : null;
    const amt = s => fixed != null ? (f.amount.value === "" ? null : fixed) : planAmt(s);
    const r = { todo: [], autopay: 0, noPrice: [] }, groups = new Map();
    for (const s of studs) {
      const fam = f.group.checked && s.families ? s.families : null;
      const onAuto = fam ? fam.autopay === "active" : s.autopay === "active";
      if (f.skip_autopay.checked && onAuto && fixed == null) { r.autopay++; continue; }
      if (fam) { if (!groups.has(fam.id)) groups.set(fam.id, { fam, kids: [] }); groups.get(fam.id).kids.push(s); continue; }
      const a = amt(s);
      if (a == null) r.noPrice.push(s.first_name); else if (a > 0) r.todo.push({ student_id: s.id, family_id: null, amount: a, description: base });
    }
    for (const { fam, kids } of groups.values()) {
      let a;
      if (fixed == null && fam.plan_id && P.has(fam.plan_id)) a = Number(P.get(fam.plan_id).amount);   // whole-family plan
      else { const parts = kids.map(amt); if (parts.some(x => x == null)) { r.noPrice.push(...kids.map(k => k.first_name)); continue; } a = parts.reduce((t, x) => t + x, 0); }
      if (a > 0) r.todo.push({ student_id: null, family_id: fam.id, amount: a, description: `${base} (${kids.map(k => k.first_name).join(", ")})` });
    }
    return r;
  }
  const preview = () => {
    f.querySelector(".fixed-amt").hidden = f.amode.value !== "fixed";
    f.skip_autopay.closest("label").hidden = f.amode.value === "fixed";
    const r = plan(f);
    f.querySelector(".preview-bill").innerHTML = `Will create <b>${r.todo.length}</b> invoice${r.todo.length === 1 ? "" : "s"} totalling <b>${money(sum(r.todo))}</b>.`
      + (r.autopay ? ` ${r.autopay} on autopay skipped (Stripe bills them).` : "")
      + (r.noPrice.length ? `<br><span style="color:var(--warn)">No amount for ${esc(r.noPrice.join(", "))}: give them a plan, set a usual fee in Settings, or use "the same amount each".</span>` : "");
  };
  f.addEventListener("input", preview); f.addEventListener("change", preview); preview();
}

// Optional grading fee: a tick box plus amount, shown under any "Record grading" form.
const gradingFeeField = () => `<label class="inline-check fee"><input type="checkbox" name="charge_fee" ${ctx.school.grading_fee ? "checked" : ""}>Also invoice a grading fee of
  <input name="fee" type="number" min="0" step="0.01" value="${ctx.school.grading_fee ?? ""}" placeholder="0.00" aria-label="Grading fee amount" class="fee-input"></label>`;
const gradingFeeValue = f => f.charge_fee?.checked && Number(f.fee.value) > 0 ? Number(f.fee.value) : 0;
// Bills each graded student (their family if they have one) for the grading fee.
async function invoiceGradingFees(items, fee, date) {
  await q(sb.from("invoices").insert(items.map(({ s, belt }) => ({
    student_id: s.family_id ? null : s.id, family_id: s.family_id || null,
    description: `Grading fee – ${s.first_name}, ${belt} (${fmtDate(date)})`, amount: fee, due_on: addDays(todayIso(), 14) }))));
}

// Record a grading for many students at once: next belt, one more stripe, or a chosen belt.
function bulkGrading(list) {
  const belts = ctx.school.belts || [], n = list.length;
  const nextOf = s => { const i = belts.indexOf(s.belt); return i >= 0 && i < belts.length - 1 ? belts[i + 1] : null; };
  return sheet(`Record grading for ${n} student${n > 1 ? "s" : ""}`, `
    <div class="checks">
      <label><input type="radio" name="mode" value="next" checked>Move each up to their next belt</label>
      <label><input type="radio" name="mode" value="stripe">Add one stripe to each</label>
      <label><input type="radio" name="mode" value="set">Set everyone to one belt</label></div>
    <div class="grid2"><label>Belt<select name="belt" disabled>${belts.map(b => `<option>${esc(b)}</option>`).join("")}</select></label>
    <label>Stripes<select name="stripes">${[0,1,2,3,4].map(x => `<option>${x}</option>`).join("")}</select></label></div>
    <div class="grid2"><label>Date<input type="date" name="graded_on" required value="${todayIso()}"></label><label>Note<input name="notes" placeholder="optional"></label></div>
    ${gradingFeeField()}
    <p class="note preview">Each student moves to the belt after theirs in your belt list. Anyone on the top belt is skipped.</p>`, async f => {
    const mode = f.mode.value, rows = [];
    for (const s of list) {
      let belt = s.belt, stripes = Number(f.stripes.value);
      if (mode === "next") { belt = nextOf(s); if (!belt) continue; }
      if (mode === "stripe") { stripes = Math.min(10, (s.stripes || 0) + 1); }
      if (mode === "set") belt = f.belt.value;
      rows.push({ student_id: s.id, belt: belt || belts[0], stripes, graded_on: f.graded_on.value, notes: nullIfEmpty(f.notes.value), prev_belt: s.belt, prev_stripes: s.stripes || 0 });
    }
    if (!rows.length) { toast("Nobody to grade (they may already be on the top belt)", true); return false; }
    await q(sb.from("gradings").insert(rows));
    await Promise.all(rows.map(r => q(sb.from("students").update({ belt: r.belt, stripes: r.stripes }).eq("id", r.student_id))));
    const fee = gradingFeeValue(f);
    if (fee) await invoiceGradingFees(rows.map(r => ({ s: list.find(x => x.id === r.student_id), belt: r.belt })), fee, f.graded_on.value);
    toast(`Grading recorded for ${rows.length} student${rows.length > 1 ? "s" : ""}${fee ? ", fees invoiced" : ""}`); route();
  }, "Record grading");
}
document.addEventListener("change", e => {
  const f = e.target.closest(".sheet"); if (!f || !f.mode) return;
  const m = f.mode.value;
  f.belt.disabled = m !== "set"; f.stripes.disabled = m === "stripe";
  f.querySelector(".preview").textContent = { next: "Each student moves to the belt after theirs in your belt list. Anyone on the top belt is skipped.", stripe: "Belts stay the same; each gets one more stripe.", set: "" }[m];
});

// Add attendance for several students to one or more classes.
async function bulkAttendance(list) {
  const classes = (await q(sb.from("classes").select("*").eq("active", true)))
    .sort((a, b) => a.weekday - b.weekday || a.start_time.localeCompare(b.start_time));
  if (!classes.length) { toast("Add your classes first", true); return; }
  const n = list.length;
  const row = () => `<div class="att-row grid2"><label>Class<select name="class_id">${classes.map(c => opt(c.id, `${classWhen(c)} ${c.name}`)).join("")}</select></label>
    <label>Date<input type="date" name="class_date" required value="${nearestDay(classes[0].weekday)}"></label></div>`;
  const f = sheet(`Add attendance for ${n} student${n > 1 ? "s" : ""}`, `<div class="att-rows">${row()}</div>
    <button type="button" class="btn ghost small add-row">+ Another class</button>
    <p class="note">The date jumps to the closest day that class runs. You can still pick a different date.</p>`, async f => {
    const recs = [];
    f.querySelectorAll(".att-row").forEach(r => list.forEach(s => recs.push({ student_id: s.id, class_id: r.querySelector("[name=class_id]").value, class_date: r.querySelector("[name=class_date]").value })));
    await q(sb.from("attendance").upsert(recs, { onConflict: "student_id,class_id,class_date", ignoreDuplicates: true }));
    toast(`Attendance added (${recs.length} check-in${recs.length > 1 ? "s" : ""})`); route();
  }, "Add attendance");
  f.querySelector(".add-row").onclick = () => f.querySelector(".att-rows").insertAdjacentHTML("beforeend", row());
  f.addEventListener("change", e => {
    if (e.target.name !== "class_id") return;
    const c = classes.find(x => x.id === e.target.value);
    e.target.closest(".att-row").querySelector("[name=class_date]").value = nearestDay(c.weekday);
  });
}

// Undo a grading: delete it and, if it was the latest, put the belt back.
async function undoGrading(g, grades, student) {
  const latest = grades[0]?.id === g.id;
  const older = grades.find(x => x.id !== g.id && x.graded_on <= g.graded_on);
  const back = latest ? (g.prev_belt != null ? { belt: g.prev_belt, stripes: g.prev_stripes || 0 } : older ? { belt: older.belt, stripes: older.stripes || 0 } : null) : null;
  const msg = latest
    ? (back ? `Remove this grading and put ${student.first_name} back to ${back.belt}${back.stripes ? ` (${back.stripes} stripe${back.stripes > 1 ? "s" : ""})` : ""}?`
            : `Remove this grading? (Their belt before it wasn't recorded, so their current belt stays. Change it with "Record grading" if needed.)`)
    : "Remove this older grading from the history? Their current belt doesn't change.";
  if (!confirm(msg)) return;
  await q(sb.from("gradings").delete().eq("id", g.id));
  if (back) await q(sb.from("students").update(back).eq("id", student.id));
  toast("Grading removed"); route();
}

/* ---------- state ---------- */
let sb = null, ctx = null, uid = null;
const ci = { classId: null, date: null, touched: false };
const APP = cfg.APP_NAME || "Dojo Tracker";
const appUrl = () => location.origin + location.pathname;

// Inside the Google Play app we never show prices or subscribe buttons (Play's payments policy:
// the Android app is "consumption only"; dojos subscribe on the website).
const IN_ANDROID_APP = (() => {
  try {
    if (new URLSearchParams(location.search).get("app") === "android" || document.referrer.startsWith("android-app://")) sessionStorage.setItem("android-app", "1");
    return sessionStorage.getItem("android-app") === "1";
  } catch { return false; }
})();
const schoolActive = sc => !!sc && (sc.comped || ["active", "past_due"].includes(sc.subscription_status)
  || (sc.subscription_status === "trialing" && sc.trial_ends >= todayIso()));
const trialDaysLeft = sc => sc && !sc.comped && sc.subscription_status === "trialing" ? Math.max(0, -daysAgo(sc.trial_ends)) : null;

// Opens Stripe (web only): "checkout" to subscribe, "portal" to manage billing.
async function openBilling(action) {
  if (IN_ANDROID_APP) return;
  const { data, error } = await sb.functions.invoke("billing", { body: { action, return_url: appUrl() + "#/settings" } });
  let msg = data?.error;
  if (error) {
    // Show Supabase's or the function's own reason, so problems can be fixed.
    let status = "";
    try { status = error.context?.status ? ` (${error.context.status})` : ""; const j = await error.context.json(); msg = j.error || j.message || j.msg || JSON.stringify(j); }
    catch { msg = msg || error.message || "Billing isn't set up yet. See the launch guide."; }
    msg = "Billing: " + msg + status;
    console.error("Billing error", error, msg);
  }
  if (!data?.url) { toast(msg || "Couldn't open billing", true); return; }
  location.href = data.url;
}

/* ---------- start ---------- */
function init() {
  const bad = !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY || /PASTE_/.test(cfg.SUPABASE_URL + cfg.SUPABASE_ANON_KEY);
  if (bad || !window.supabase) {
    root.innerHTML = `<div class="auth"><h1>Almost there</h1><p class="muted">Open <b>config.js</b> and paste in your Supabase project URL and anon key, then upload it again.</p></div>`;
    return;
  }
  sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
  sb.auth.onAuthStateChange((event, session) => {
    if (event === "PASSWORD_RECOVERY") { setTimeout(viewNewPassword, 0); return; }
    const id = session?.user?.id || null;
    if (id !== uid) { uid = id; ctx = null; setTimeout(route, 0); }
  });
  window.addEventListener("hashchange", route);
  // Tapping anywhere on a date or time field opens the calendar/clock, not just the little icon.
  document.addEventListener("click", e => {
    const i = e.target.closest('input[type="date"], input[type="time"]');
    if (i && !i.disabled && !i.readOnly && typeof i.showPicker === "function") { try { i.showPicker(); } catch { /* some browsers only allow it on direct taps */ } }
  });
  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => { /* optional */ });
  route();
}

async function route() {
  try {
    const [page, id, extra] = (location.hash || "#/checkin").slice(2).split("/");
    document.querySelectorAll(".sheet-wrap").forEach(x => x.remove());   // close any open panel when the page changes
    // Public pages: no login needed.
    if (page === "signup") return viewSignup(id);
    if (page === "form") return viewFillForm(id);
    if (page === "trial") return viewTrial(id);

    const { data: { session } } = await sb.auth.getSession();
    uid = session?.user?.id || null;
    if (!session) return viewAuth();
    if (!ctx || ctx.uid !== uid) {
      const { data, error } = await sb.from("staff").select("school_id, schools(*)").maybeSingle();
      if (error) { toast(error.message, true); return viewAuth("staff", "Could not load your account. Has the database been set up (schema.sql and upgrade.sql)?"); }
      const who = session.user.email || (session.user.phone ? showPhone(normPhone("+" + session.user.phone)) : "");
      if (data && data.schools) ctx = { uid, email: who, school: data.schools };
      else {
        // Not dojo staff: a parent, or someone about to set up a dojo.
        const pd = await sb.rpc("guardian_overview");
        if (pd.error) return viewNeedUpgrade();
        ctx = { uid, email: who, parent: pd.data };
      }
    }
    if (ctx.parent) {
      if (page === "new-dojo") return viewSetup();
      return ctx.parent.students.length || ctx.parent.invoices.length ? viewParent(ctx.parent) : viewWelcome();
    }
    if ((ctx.school.schema_version || 0) < 7) return viewNeedUpgrade();
    if (page === "members") return viewParent(null);
    if (!schoolActive(ctx.school)) return viewPaywall();
    if (page === "form-preview") return viewFillForm(null, id);
    const area = { student: "students", families: "students", family: "students", grading: "students", leads: "students", lead: "students",
      forms: "students", "form-edit": "students", response: "students", invoice: "payments" }[page] || page;
    shell(area);
    if (page === "settings" && id === "subscribed") toast("Thanks for subscribing! It can take a minute to show as active.");
    ({ checkin: viewCheckin, students: viewStudents, student: () => viewStudent(id, extra), families: viewFamilies, family: () => viewFamily(id),
       grading: viewGrading, leads: viewLeads, lead: () => viewLead(id), classes: viewClasses, payments: viewPayments,
       forms: viewForms, "form-edit": () => viewFormEdit(id), response: () => viewResponse(id),
       invoice: () => viewInvoice(id, extra), settings: viewSettings }[page] || viewCheckin)();
  } catch (e) {
    console.error(e);
    const offline = !navigator.onLine || /fetch|network/i.test(String(e.message || e));
    root.innerHTML = offline
      ? `<div class="auth"><h1>You're offline</h1><p class="muted">${esc(APP)} needs an internet connection. Check your Wi-Fi or mobile data, then try again.</p><p style="margin-top:14px"><button class="btn" onclick="location.reload()">Try again</button></p></div>`
      : `<div class="auth"><h1>Something went wrong</h1><p class="muted">${esc(e.message || e)}</p><p style="margin-top:14px"><button class="btn ghost" onclick="location.reload()">Reload</button></p></div>`;
  }
}

function shell(active) {
  const tabs = [["checkin","Check-in"],["students","People"],["classes","Classes"],["payments","Payments"],["settings","Settings"]];
  const left = trialDaysLeft(ctx.school);
  const banner = left == null ? "" : `<div class="trialbar">Free trial: <b>${left} day${left === 1 ? "" : "s"} left</b>${IN_ANDROID_APP ? "" : ` · <a href="#/settings">Subscribe</a>`}</div>`;
  const pastDue = ctx.school.subscription_status === "past_due" && !ctx.school.comped
    ? `<div class="trialbar warn">Your last subscription payment didn't go through.${IN_ANDROID_APP ? "" : ` <a href="#/settings">Update billing</a>`}</div>` : "";
  root.innerHTML = `<header class="top"><strong>${esc(ctx.school.name)}</strong></header>${banner}${pastDue}
    <main id="view"></main>
    <nav class="tabs" aria-label="Main">${tabs.map(([k,l]) => `<a href="#/${k}" class="${k===active?"on":""}" ${k===active?'aria-current="page"':""}>${l}</a>`).join("")}</nav>`;
}
const subnav = active => `<nav class="seg" aria-label="People">${[["students","Students"],["families","Families"],["grading","Grading"],["leads","Leads"],["forms","Forms"]]
  .map(([k,l]) => `<a href="#/${k}" class="${k===active?"on":""}" ${k===active?'aria-current="page"':""}>${l}</a>`).join("")}</nav>`;

function viewNeedUpgrade() {
  root.innerHTML = `<div class="auth"><h1>One more step</h1><p class="muted">This version needs a database update. In Supabase open SQL Editor &gt; New query, paste in all of <b>upgrade.sql</b> and press Run. Then reload this page.</p>
    <div class="actions" style="margin-top:16px"><button class="btn" onclick="location.reload()">Reload</button><button class="btn ghost" id="out">Sign out</button></div></div>`;
  document.getElementById("out").onclick = () => sb.auth.signOut();
}

/* ---------- sign in ---------- */
// Two doors: dojo staff (email + password) and parents (emailed 6-digit code, no password).
function viewAuth(mode, msg) {
  try { mode = mode || localStorage.getItem("login-mode") || "staff"; } catch { mode = mode || "staff"; }
  const trialLine = IN_ANDROID_APP ? "" : `<p class="note">${cfg.TRIAL_DAYS || 14} days free, then ${esc(cfg.PRICE_TEXT || "a monthly subscription")}. No card needed to start.</p>`;
  root.innerHTML = `<div class="auth"><img src="icon-192.png" alt="" width="64" height="64" class="logo"><h1>${esc(APP)}</h1>
    <div class="seg" role="tablist" style="margin:14px 0 18px">
      <button type="button" role="tab" data-mode="staff" aria-selected="${mode === "staff"}" class="${mode === "staff" ? "on" : ""}">Dojo staff</button>
      <button type="button" role="tab" data-mode="parent" aria-selected="${mode === "parent"}" class="${mode === "parent" ? "on" : ""}">Parents</button></div>
    <div id="auth-body"></div>
    <p id="msg" class="form-msg" role="alert">${esc(msg || "")}</p>
    <p class="muted" style="margin-top:24px;font-size:13px">${cfg.PRIVACY_URL ? `<a href="${esc(cfg.PRIVACY_URL)}">Privacy policy</a> · ` : ""}${cfg.SUPPORT_EMAIL ? `<a href="mailto:${esc(cfg.SUPPORT_EMAIL)}">Help</a> · ` : ""}Build 8</p></div>`;
  const body = document.getElementById("auth-body"), m = document.getElementById("msg");
  root.querySelectorAll("[data-mode]").forEach(b => b.onclick = () => { try { localStorage.setItem("login-mode", b.dataset.mode); } catch { /* ignore */ } viewAuth(b.dataset.mode); });

  if (mode === "staff") {
    body.innerHTML = `<form id="f"><label>Email<input type="email" name="email" required autocomplete="email"></label>
      <label>Password<input type="password" name="password" required minlength="8" autocomplete="current-password"></label>
      <div class="actions"><button class="btn" type="submit">Sign in</button><button class="btn ghost" type="button" id="up">Start a free trial</button></div>
      <button type="button" class="linkbtn" id="forgot" style="margin-top:12px">Forgot password?</button>${trialLine}</form>`;
    const f = document.getElementById("f");
    f.onsubmit = guard(async e => {
      e.preventDefault(); m.textContent = "";
      const { error } = await sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.password.value });
      if (error) m.textContent = error.message === "Email not confirmed" ? "Please confirm your email first: check your inbox for our link." : error.message;
      else { ctx = null; await route(); }
    });
    document.getElementById("up").onclick = guard(async () => {
      m.textContent = "";
      if (!f.reportValidity()) { m.textContent = "Enter your email and choose a password (8+ characters), then tap Start a free trial."; return; }
      const { data, error } = await sb.auth.signUp({ email: f.email.value.trim(), password: f.password.value, options: { emailRedirectTo: appUrl() + "#/new-dojo" } });
      if (error) m.textContent = error.message;
      else if (!data.session) { m.style.color = "var(--ok)"; m.textContent = `Nearly there! We've emailed ${f.email.value.trim()} a link. Tap it to confirm your email, then you'll name your dojo.`; }
      else { ctx = null; location.hash = "#/new-dojo"; await route(); }
    });
    document.getElementById("forgot").onclick = guard(async () => {
      const email = f.email.value.trim();
      if (!email) { m.textContent = "Type your email above first, then tap Forgot password."; return; }
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: appUrl() });
      m.style.color = error ? "" : "var(--ok)";
      m.textContent = error ? error.message : `If ${email} has an account, we've emailed a link to set a new password.`;
    });
  } else {
    let via = "email";
    try { via = localStorage.getItem("parent-via") || "email"; } catch { /* ignore */ }
    body.innerHTML = `<p class="note" style="margin:0 0 12px">See your child's belt progress, attendance, invoices and forms. Use the email or mobile your dojo has on file. No password needed.</p>
      <div class="seg small-seg" role="tablist" aria-label="Sign in with"><button type="button" data-via="email" class="${via === "email" ? "on" : ""}">Email</button><button type="button" data-via="phone" class="${via === "phone" ? "on" : ""}">Mobile</button></div>
      <form id="pf">${via === "email" ? `<label>Your email<input type="email" name="who" required autocomplete="email"></label>`
        : `<label>Your mobile number<input type="tel" name="who" required autocomplete="tel" placeholder="04xx xxx xxx"></label>`}
      <button class="btn" type="submit">${via === "email" ? "Email me a code" : "Text me a code"}</button></form>
      <form id="cf" hidden><label>6-digit code<input name="code" required inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,10}" maxlength="10"></label>
      <div class="actions"><button class="btn" type="submit">Sign in</button><button class="btn ghost" type="button" id="again">Start again</button></div></form>`;
    body.querySelectorAll("[data-via]").forEach(b => b.onclick = () => { try { localStorage.setItem("parent-via", b.dataset.via); } catch { /* ignore */ } viewAuth("parent"); });
    const pf = document.getElementById("pf"), cf = document.getElementById("cf");
    let target = null;
    pf.onsubmit = guard(async e => {
      e.preventDefault(); m.style.color = ""; m.textContent = "";
      const raw = pf.who.value.trim();
      if (via === "email") target = { email: raw.toLowerCase() };
      else { const d = normPhone(raw); if (!d) { m.textContent = "Please enter a valid mobile number, e.g. 0412 345 678."; return; } target = { phone: "+" + d }; }
      const btn = pf.querySelector("button"); btn.disabled = true;
      const { error } = await sb.auth.signInWithOtp({ ...target, options: { shouldCreateUser: true } });
      btn.disabled = false;
      if (error) {
        m.textContent = via === "phone" && /provider|sms|phone/i.test(error.message) ? "Text message sign-in isn't switched on yet. Please use your email for now." : error.message;
        return;
      }
      pf.hidden = true; cf.hidden = false; cf.code.focus();
      m.style.color = "var(--ok)";
      m.textContent = via === "email" ? `We've emailed a code to ${raw}. It can take a minute; check your spam folder too.` : `We've texted a code to ${raw}.`;
    });
    cf.onsubmit = guard(async e => {
      e.preventDefault(); m.style.color = ""; m.textContent = "";
      const { error } = await sb.auth.verifyOtp({ ...target, token: cf.code.value.trim(), type: target.phone ? "sms" : "email" });
      if (error) m.textContent = "That code didn't work. Check it, or ask for a new one.";
      else { ctx = null; await route(); }
    });
    document.getElementById("again").onclick = () => viewAuth("parent");
  }
}

function viewNewPassword() {
  root.innerHTML = `<div class="auth"><h1>Choose a new password</h1>
    <form id="f"><label>New password<input type="password" name="password" required minlength="8" autocomplete="new-password"></label>
    <button class="btn" type="submit">Save password</button></form><p id="msg" class="form-msg"></p></div>`;
  document.getElementById("f").onsubmit = guard(async e => {
    e.preventDefault();
    const { error } = await sb.auth.updateUser({ password: e.target.password.value });
    if (error) { document.getElementById("msg").textContent = error.message; return; }
    toast("Password updated"); ctx = null; location.hash = "#/checkin"; route();
  });
}

// Signed in, but not dojo staff and no children linked yet.
function viewWelcome() {
  root.innerHTML = `<div class="auth"><h1>Welcome</h1><p class="muted">Signed in as <b>${esc(ctx.email)}</b>.</p>
    <div class="card" style="margin-top:18px"><h3 style="margin-top:0">Are you a parent?</h3>
      <p class="note">We couldn't find any students linked to this email yet. Ask your dojo to add <b>${esc(ctx.email)}</b> under Parent access, then tap Check again.</p>
      <div class="actions"><button class="btn" id="again">Check again</button></div></div>
    <div class="card"><h3 style="margin-top:0">Do you run a dojo?</h3>
      <p class="note">Set up your dojo to manage students, classes, gradings and payments.${IN_ANDROID_APP ? "" : ` ${cfg.TRIAL_DAYS || 14} days free.`}</p>
      <a class="btn ghost" href="#/new-dojo">Set up my dojo</a></div>
    <button class="btn ghost" id="out">Sign out</button></div>`;
  document.getElementById("again").onclick = () => { ctx = null; route(); };
  document.getElementById("out").onclick = () => sb.auth.signOut();
}

function viewSetup() {
  root.innerHTML = `<div class="auth"><h1>Name your dojo</h1><p class="muted" style="margin-bottom:18px">You can change this later in Settings.${IN_ANDROID_APP ? "" : ` Your ${cfg.TRIAL_DAYS || 14}-day free trial starts now.`}</p>
    <form id="f"><label>Dojo name<input name="name" required maxlength="100" placeholder="e.g. Northside Martial Arts"></label>
    <button class="btn" type="submit">Create my dojo</button> <button class="btn ghost" type="button" id="out">Sign out</button></form></div>`;
  document.getElementById("f").onsubmit = guard(async e => {
    e.preventDefault();
    await q(sb.rpc("create_school", { school_name: e.target.name.value }));
    ctx = null; location.hash = "#/classes"; toast("Welcome! Start by adding your weekly classes."); route();
  });
  document.getElementById("out").onclick = () => sb.auth.signOut();
}

// Trial over or subscription cancelled: data is kept (and readable), changes are paused.
function viewPaywall() {
  const sc = ctx.school, ended = sc.subscription_status === "trialing" ? "Your free trial has ended." : "Your subscription isn't active.";
  root.innerHTML = `<div class="auth"><h1>${esc(sc.name)}</h1>
    ${IN_ANDROID_APP
      ? `<p class="muted">This dojo's account isn't active at the moment. Your data is safe.</p>`
      : `<p class="muted">${ended} Subscribe for ${esc(cfg.PRICE_TEXT || "a monthly fee")} to keep using ${esc(APP)}. Your students, attendance and payments are all safe; nothing has been deleted.</p>
         <div class="actions" style="margin-top:16px"><button class="btn" id="sub">Subscribe</button>${sc.stripe_customer ? `<button class="btn ghost" id="portal">Manage billing</button>` : ""}</div>`}
    <div class="actions" style="margin-top:12px"><button class="btn ghost" id="out">Sign out</button></div>
    ${cfg.SUPPORT_EMAIL ? `<p class="note" style="margin-top:18px">Questions? <a href="mailto:${esc(cfg.SUPPORT_EMAIL)}">${esc(cfg.SUPPORT_EMAIL)}</a></p>` : ""}</div>`;
  const sub = document.getElementById("sub"), portal = document.getElementById("portal");
  if (sub) sub.onclick = guard(() => openBilling("checkout"));
  if (portal) portal.onclick = guard(() => openBilling("portal"));
  document.getElementById("out").onclick = () => sb.auth.signOut();
}

// Settings side menu: tap to jump to a section; the section you're reading lights up as you scroll.
function bindSettingsToc() {
  const toc = document.getElementById("settings-toc"); if (!toc) return;
  const links = [...toc.querySelectorAll("a")], heads = links.map(a => document.getElementById("set-" + a.dataset.sec));
  let current = null, ticking = false, lockUntil = 0;
  const setOn = i => {
    current = i;
    links.forEach((a, k) => { a.classList.toggle("on", k === i); if (k === i) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current"); });
    const a = links[i];
    if (toc.scrollWidth > toc.clientWidth) toc.scrollTo({ left: a.offsetLeft - toc.clientWidth / 2 + a.offsetWidth / 2, behavior: "smooth" });
  };
  const mark = () => {
    ticking = false;
    if (!document.body.contains(toc)) { window.removeEventListener("scroll", onScroll); return; }
    if (Date.now() < lockUntil) return;          // just tapped a section: keep it lit while the page scrolls
    const line = 130;
    let i = 0;
    heads.forEach((h, k) => { if (h && h.getBoundingClientRect().top <= line) i = k; });
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) i = heads.length - 1; // bottom of the page
    if (i !== current) setOn(i);
  };
  const onScroll = () => { if (!ticking) { ticking = true; requestAnimationFrame(mark); } };
  window.addEventListener("scroll", onScroll, { passive: true });
  toc.addEventListener("click", e => {
    const a = e.target.closest("a"); if (!a) return;
    e.preventDefault();   // keep the app's #/settings address
    const h = document.getElementById("set-" + a.dataset.sec);
    lockUntil = Date.now() + 1200; setOn(links.indexOf(a));
    window.scrollTo({ top: h.getBoundingClientRect().top + window.scrollY - 90, behavior: "smooth" });
  });
  mark();
}

function subscriptionSummary(sc) {
  if (sc.comped) return `<p>Free account: no subscription needed.</p>`;
  const left = trialDaysLeft(sc), st = sc.subscription_status;
  const line = st === "trialing" ? `Free trial: <b>${left} day${left === 1 ? "" : "s"} left</b> (ends ${fmtDate(sc.trial_ends)}).`
    : st === "active" ? `Subscription active${sc.current_period_end ? `, renews ${fmtDate(sc.current_period_end)}` : ""}.`
    : st === "past_due" ? `<span style="color:var(--warn)">Your last payment didn't go through. Stripe will retry; please check your card.</span>`
    : `Subscription cancelled.`;
  if (IN_ANDROID_APP) return `<p>${line}</p>`;
  const buttons = (st === "trialing" || st === "cancelled" ? `<button class="btn small" id="sub-go">Subscribe: ${esc(cfg.PRICE_TEXT || "monthly")}</button>` : "")
    + (sc.stripe_customer ? `<button class="btn ghost small" id="sub-portal">Manage billing &amp; invoices</button>` : "");
  return `<p>${line}</p>${buttons ? `<div class="actions" style="margin-top:10px">${buttons}</div>` : ""}`;
}

/* ---------- members page (parents) ---------- */
// data = guardian_overview() result. Staff can preview it at #/members (shows families linked to their own login email).
async function viewParent(data) {
  if (!data) { root.innerHTML = `<div class="public"><p class="muted">Loading…</p></div>`; data = await q(sb.rpc("guardian_overview")); }
  const kids = data.students || [], invs = data.invoices || [], fams = data.families || [];
  const schools = [...new Map(kids.map(k => [k.school.id, k.school])).values()];
  const schoolName = schools.map(x => x.name).join(" & ") || APP;
  const unpaid = invs.filter(i => !i.paid_on), owing = sum(unpaid);
  const pay = schools.find(x => x.payment_details)?.payment_details;
  const isStaff = !!ctx.school;
  const card = k => {
    const g = gradingProgress(k, k.stats || {}, k.school), belts = k.school.belts || [];
    const i = belts.indexOf(k.belt), next = i >= 0 && i < belts.length - 1 ? belts[i + 1] : null;
    const att = k.attendance || [], st = k.stats || {};
    return `<section class="card kid">
      <h2 style="margin-bottom:2px">${esc(fullName(k))}</h2>
      <p class="stat">${k.dob ? `Age ${ageOn(k.dob)}${isBirthday(k.dob, todayIso()) ? " 🎂 Happy birthday!" : ""} · ` : ""}Training since ${fmtDate(k.joined)}</p>
      <div class="beltline"><span class="beltchip">${esc(beltText(k))}</span>${next ? `<span class="muted">next: ${esc(next)}</span>` : ""}${g.ready ? ` <span class="tag ok">Ready for grading</span>` : ""}</div>
      ${next ? `<p class="stat" style="margin-top:10px">Towards next grading: <b>${g.classes}</b> of ${g.needC} classes · <b>${g.months}</b> of ${g.needM} months</p>
      <span class="meter" aria-hidden="true"><span style="width:${Math.round(g.pct * 100)}%"></span></span>` : ""}
      <div class="kpis"><div><b>${st.total_classes || 0}</b><span>${st.total_classes === 1 ? "class" : "classes"}</span></div><div><b>${fmtHours(st.minutes_trained || 0)}</b><span>training</span></div>
        <div><b>${st.last_seen ? (daysAgo(st.last_seen) === 0 ? "Today" : fmtDate(st.last_seen).replace(/, \d{4}$/, "")) : "–"}</b><span>last class</span></div></div>
      ${(k.gradings || []).length ? `<h3>Gradings</h3>${k.gradings.map(x => `<div class="hist"><span>${esc(x.belt)}${x.stripes ? ` (${x.stripes} stripe${x.stripes > 1 ? "s" : ""})` : ""}</span><span class="muted">${fmtDate(x.graded_on)}</span></div>`).join("")}` : ""}
      ${att.length ? `<h3>Recent classes</h3>${att.slice(0, 5).map(a => `<div class="hist"><span>${esc(a.class)}</span><span class="muted">${fmtDate(a.class_date)}</span></div>`).join("")}
        ${att.length > 5 ? `<details><summary class="note">Show more</summary>${att.slice(5).map(a => `<div class="hist"><span>${esc(a.class)}</span><span class="muted">${fmtDate(a.class_date)}</span></div>`).join("")}</details>` : ""}` : ""}
    </section>`;
  };
  root.innerHTML = `<header class="top"><strong>${esc(schoolName)}</strong></header>
    <main class="members">
      ${isStaff ? `<p class="note" style="margin:0 0 12px">Preview of the members page for <b>${esc(ctx.email)}</b>. <a href="#/settings">Back to ${esc(ctx.school.name)}</a></p>` : ""}
      ${!kids.length && !invs.length ? `<div class="empty"><h2>Nothing linked yet</h2><p>${isStaff ? "Add your own email under Parent access on a family to preview what parents see." : "Ask your dojo to add this email."}</p></div>` : ""}
      ${(data.forms || []).some(x => !x.completed_at) ? `<section class="card notice"><h2>Forms to fill in</h2>
        ${data.forms.filter(x => !x.completed_at).map(x => `<div class="hist" style="align-items:center"><span>${esc(x.title)}<span class="sub muted">for ${esc(x.student)}</span></span><a class="btn small" href="#/form/${x.token}">Fill in</a></div>`).join("")}</section>` : ""}
      ${kids.map(card).join("")}
      ${invs.length ? `<section class="card"><h2>Payments</h2>
        <p class="stat">${owing ? `Owing <b>${money(owing)}</b>` : "All paid up. Thank you!"}</p>
        ${invs.slice(0, 12).map(i => `<div class="hist"><span>${esc(i.description)} ${statusTag(i)}<span class="sub muted">${invNo(i)}${i.paid_on ? " · paid " + fmtDate(i.paid_on) : ""}</span></span><strong>${money(i.amount)}</strong></div>`).join("")}
        ${owing && pay ? `<h3>How to pay</h3><p style="white-space:pre-line">${esc(pay)}</p><p class="note">Please use the invoice number (e.g. ${invNo(unpaid[0])}) as your payment reference.</p>` : ""}</section>` : ""}
      ${kids.length ? `<section class="card"><h2>Contact details</h2><p class="note" style="margin-top:0">Keep these up to date so the dojo can reach you.</p>
        <form id="contact" style="margin-top:12px">
          ${fams.map(f => `<label>${esc(f.payer_name || "Parent")} phone<input type="tel" data-fam="${f.id}" name="payer_phone" value="${esc(f.payer_phone)}" maxlength="40"></label>`).join("")}
          ${kids.map(k => `<fieldset class="kidfs"><legend>${esc(k.first_name)}</legend>
            ${k.family_id ? "" : `<label>Mobile<input type="tel" data-kid="${k.id}" name="phone" value="${esc(k.phone)}" maxlength="40"></label>`}
            <div class="grid2"><label>Emergency contact<input data-kid="${k.id}" name="emergency_name" value="${esc(k.emergency_name)}" maxlength="100"></label>
            <label>Emergency phone<input type="tel" data-kid="${k.id}" name="emergency_phone" value="${esc(k.emergency_phone)}" maxlength="40"></label></div></fieldset>`).join("")}
          <button class="btn" type="submit">Save details</button></form></section>` : ""}
      <div class="actions" style="margin:8px 0 30px"><button class="btn ghost" id="out">Sign out</button></div>
    </main>`;
  document.getElementById("out").onclick = () => sb.auth.signOut();
  const form = document.getElementById("contact");
  if (form) form.onsubmit = guard(async e => {
    e.preventDefault();
    const students = kids.map(k => {
      const get = n => form.querySelector(`[data-kid="${k.id}"][name="${n}"]`);
      return { id: k.id, phone: get("phone") ? get("phone").value : k.phone, emergency_name: get("emergency_name").value, emergency_phone: get("emergency_phone").value };
    });
    const families = fams.map(f => ({ id: f.id, payer_phone: form.querySelector(`[data-fam="${f.id}"]`).value }));
    await q(sb.rpc("guardian_update_contact", { p: { students, families } }));
    toast("Details saved. Thank you!");
  });
}

/* ---------- parent access (operator side) ---------- */
// A box on family and student pages: which parent emails can log in to see these students.
function parentAccessBox() {
  return `<h3>Parent access</h3><div class="card" id="pa"><p class="muted">Loading…</p></div>`;
}
async function bindParentAccess({ familyId = null, studentId = null, defaultEmail = "", names = [] }) {
  const box = document.getElementById("pa"); if (!box) return;
  const col = familyId ? "family_id" : "student_id", val = familyId || studentId;
  const rows = await q(sb.from("guardians").select("*").eq(col, val).order("created_at"));
  const who = names.length ? names.join(" and ") : "your child";
  const instructions = email => mailHref(email, `See ${who}'s progress at ${ctx.school.name}`, [
    "Hi,", "",
    `You can now see ${who}'s belt progress, attendance and invoices at ${ctx.school.name} online.`, "",
    `1. Open ${appUrl()}${cfg.ANDROID_APP_URL ? ` (on Android you can also install the ${APP} app: ${cfg.ANDROID_APP_URL})` : ""}`,
    `2. Tap "Parents" and enter this email address: ${email}`,
    "3. We'll email you a 6-digit code to sign in. No password needed.", "",
    "Thanks,", ctx.school.name].join("\r\n"));
  const suggest = defaultEmail && !rows.some(r => r.email === defaultEmail.toLowerCase()) ? defaultEmail : "";
  const smsSteps = phone => smsHref(showPhone(phone), `Hi, you can now see ${who}'s progress, attendance and invoices at ${ctx.school.name} online. Open ${appUrl()}, tap Parents, then Mobile, and enter this number. We'll text you a code to sign in.`);
  box.innerHTML = `<p class="note" style="margin-top:0">Parents added here can sign in to the members page to see ${esc(who)}'s progress, attendance and invoices, and update contact details. They can't see anyone else or your notes.</p>
    ${rows.map(r => `<div class="hist"><span>${esc(r.email || showPhone(r.phone))}<span class="sub muted">${r.last_seen ? "Last visit " + fmtDate(r.last_seen) : "Not signed in yet"}</span></span>
      <span><a class="btn ghost small" href="${esc(r.email ? instructions(r.email) : smsSteps(r.phone))}">Send login steps</a><button type="button" class="btn ghost small" data-rmg="${r.id}">Remove</button></span></div>`).join("") || ""}
    <form id="pa-add" class="bar" style="margin-top:12px"><input name="who" required placeholder="Parent's email or mobile" aria-label="Parent's email or mobile number" value="${esc(suggest)}" style="margin-top:0"><button class="btn small" type="submit">Give access</button></form>`;
  box.querySelector("#pa-add").onsubmit = guard(async e => {
    e.preventDefault();
    const raw = e.target.who.value.trim(), isEmail = raw.includes("@"), phone = isEmail ? null : normPhone(raw);
    if (!isEmail && !phone) { toast("Enter an email address or a mobile number like 0412 345 678", true); return; }
    const { error } = await sb.from("guardians").insert({ email: isEmail ? raw.toLowerCase() : null, phone, family_id: familyId, student_id: familyId ? null : studentId });
    if (error) { toast(/duplicate/i.test(error.message) ? "That parent already has access" : error.message, true); return; }
    toast("Access added. Now tap Send login steps."); bindParentAccess({ familyId, studentId, defaultEmail, names });
  });
  box.onclick = guard(async e => {
    const b = e.target.closest("[data-rmg]"); if (!b) return;
    if (!confirm("Remove this parent's access? They won't be able to see the members page any more.")) return;
    await q(sb.from("guardians").delete().eq("id", b.dataset.rmg));
    toast("Access removed"); bindParentAccess({ familyId, studentId, defaultEmail, names });
  });
}

/* ---------- membership forms ---------- */
// Field types a dojo can put on a form.
const FIELD_TYPES = [
  ["heading", "Section heading"], ["paragraph", "Text to read (e.g. terms)"], ["text", "Short answer"], ["textarea", "Long answer"],
  ["date", "Date"], ["email", "Email"], ["phone", "Phone"], ["yesno", "Yes / No question"], ["yesno_group", "List of Yes / No questions"],
  ["choice", "Pick one option"], ["checkbox", "Tick box (agree / consent)"], ["signature", "Signature"]];
const fid = () => "f" + Math.random().toString(36).slice(2, 9);
const formLink = token => `${appUrl()}#/form/${token}`;

// A general membership application, modelled on a typical martial arts membership form.
function membershipTemplate() {
  const f = (type, label, extra = {}) => ({ id: fid(), type, label, required: false, ...extra });
  return {
    title: "Membership application",
    intro: "Please fill in this form for each person training. If they are under 18, a parent or guardian should fill it in and sign.",
    fields: [
      f("heading", "Member details"),
      f("text", "First name", { required: true }), f("text", "Surname", { required: true }),
      f("date", "Date of birth", { required: true }), f("text", "Street address"), f("text", "Suburb"), f("text", "Postcode"),
      f("phone", "Mobile"), f("phone", "Home or work phone"), f("email", "Email"), f("text", "Occupation"),
      f("heading", "Emergency contact"),
      f("text", "Emergency contact name", { required: true }), f("phone", "Emergency contact phone", { required: true }),
      f("heading", "Medical questions"),
      f("yesno_group", "Do you have, or have you ever had:", { options: ["Diabetes", "Asthma", "Stroke", "Heart trouble", "Major injury", "Arthritis", "Osteoporosis", "Thyroid condition", "Liver or kidney disease", "Currently pregnant"] }),
      f("textarea", "Any other diseases or conditions"),
      f("yesno_group", "Do you experience:", { options: ["Chest pains", "Shortness of breath", "Fainting or dizziness", "Breathing difficulty", "Swelling in ankles", "Heart racing or skipping a beat", "Sharp pain in legs", "Fatigue", "Heart murmur"] }),
      f("textarea", "Medications you are taking"),
      f("yesno_group", "Risk factors:", { options: ["Do you smoke?", "Not used to regular exercise", "High blood pressure", "Heart attack or heart disease in the family"] }),
      f("paragraph", "", { text: "If you answered yes to any medical question or risk factor, please talk to your doctor and give your instructor a medical clearance within 2 weeks of starting training." }),
      f("heading", "Photos and social media"),
      f("yesno", "I give permission for photos and videos of me (or my child) to be used on the dojo's social media, website and promotional material.", { required: true }),
      f("heading", "Terms and waiver"),
      f("paragraph", "", { text: "[Paste your dojo's membership terms, waiver and declaration here. Edit this form in People › Forms.]" }),
      f("checkbox", "I have read and agree to the terms above", { required: true }),
      f("signature", "Signature (parent or guardian if the member is under 18)", { required: true })
    ]
  };
}

// Draws a form's fields for filling in (answers = previous answers, readOnly for the response view).
function formFieldsHtml(fields, answers = {}, readOnly = false) {
  const val = id => answers[id];
  return fields.map(fl => {
    const req = fl.required && !readOnly ? ' <span class="req" aria-hidden="true">*</span>' : "";
    const nm = `data-fid="${fl.id}"`;
    switch (fl.type) {
      case "heading": return `<h3 class="fh">${esc(fl.label)}</h3>`;
      case "paragraph": return `<p class="fpara">${esc(fl.text || fl.label)}</p>`;
      case "signature": return readOnly ? "" : `<div class="fsig" data-sigfield="${fl.id}"><p class="flabel">${esc(fl.label || "Signature")}${req}</p>
        <canvas class="sigpad" aria-label="Signature box"></canvas><button type="button" class="btn ghost small sig-clear">Clear signature</button>
        <label style="margin-top:10px">Type your full name<input name="signed_name" maxlength="100" autocomplete="name"></label></div>`;
      case "textarea": return readOnly ? roRow(fl.label, val(fl.id)) : `<label>${esc(fl.label)}${req}<textarea ${nm} rows="3" maxlength="2000" ${fl.required ? "required" : ""}>${esc(val(fl.id))}</textarea></label>`;
      case "yesno": return readOnly ? roRow(fl.label, val(fl.id)) : `<fieldset class="fyn"><legend>${esc(fl.label)}${req}</legend>
        <label class="inline-check"><input type="radio" name="${fl.id}" ${nm} value="Yes">Yes</label><label class="inline-check"><input type="radio" name="${fl.id}" ${nm} value="No">No</label></fieldset>`;
      case "yesno_group": {
        const a = val(fl.id) || {};
        if (readOnly) return `<div class="ro"><p class="flabel">${esc(fl.label)}</p>${(fl.options || []).map(o => `<div class="hist"><span>${esc(o)}</span><b class="${a[o] === "Yes" ? "yes" : ""}">${esc(a[o] || "–")}</b></div>`).join("")}</div>`;
        return `<fieldset class="fyng" ${nm} data-group="1"><legend>${esc(fl.label)}${req}</legend>${(fl.options || []).map((o, i) => `<div class="yn-row"><span>${esc(o)}</span>
          <label><input type="radio" name="${fl.id}_${i}" data-opt="${esc(o)}" value="Yes">Yes</label><label><input type="radio" name="${fl.id}_${i}" data-opt="${esc(o)}" value="No">No</label></div>`).join("")}</fieldset>`;
      }
      case "choice": return readOnly ? roRow(fl.label, val(fl.id)) : `<label>${esc(fl.label)}${req}<select ${nm} ${fl.required ? "required" : ""}>${opt("", "Choose…")}${(fl.options || []).map(o => opt(o, o)).join("")}</select></label>`;
      case "checkbox": return readOnly ? roRow(fl.label, val(fl.id) ? "Yes, ticked" : "Not ticked") : `<label class="inline-check"><input type="checkbox" ${nm} ${fl.required ? "required" : ""}>${esc(fl.label)}${req}</label>`;
      default: {
        const type = { date: "date", email: "email", phone: "tel" }[fl.type] || "text";
        return readOnly ? roRow(fl.label, fl.type === "date" && val(fl.id) ? fmtDate(val(fl.id)) : val(fl.id))
          : `<label>${esc(fl.label)}${req}<input type="${type}" ${nm} maxlength="300" ${fl.required ? "required" : ""}></label>`;
      }
    }
  }).join("");
}
const roRow = (label, v) => `<div class="hist"><span class="muted">${esc(label)}</span><span>${esc(v ?? "") || "–"}</span></div>`;

// Reads the answers back out of a rendered form. Returns { answers, missing: [labels] }.
function collectAnswers(box, fields) {
  const answers = {}, missing = [];
  for (const fl of fields) {
    if (["heading", "paragraph", "signature"].includes(fl.type)) continue;
    if (fl.type === "yesno") { const c = box.querySelector(`[data-fid="${fl.id}"]:checked`); answers[fl.id] = c ? c.value : ""; }
    else if (fl.type === "yesno_group") {
      const a = {};
      (fl.options || []).forEach((o, i) => { const c = box.querySelector(`input[name="${fl.id}_${i}"]:checked`); a[o] = c ? c.value : ""; });
      answers[fl.id] = a;
      if (fl.required && Object.values(a).some(x => !x)) missing.push(fl.label);
      continue;
    }
    else if (fl.type === "checkbox") answers[fl.id] = !!box.querySelector(`[data-fid="${fl.id}"]`)?.checked;
    else answers[fl.id] = (box.querySelector(`[data-fid="${fl.id}"]`)?.value || "").trim();
    if (fl.required && !answers[fl.id]) missing.push(fl.label);
  }
  return { answers, missing };
}

// Public page: a parent fills in and signs a form from their link. previewId = staff previewing a form.
async function viewFillForm(token, previewId) {
  root.innerHTML = `<div class="public"><p class="muted">Loading…</p></div>`;
  const box = root.firstElementChild;
  let data;
  if (previewId) {
    const f = await q(sb.from("forms").select("*").eq("id", previewId).maybeSingle());
    if (!f) { box.innerHTML = `<h1>Form not found</h1>`; return; }
    data = { title: f.title, form: { intro: f.intro, fields: f.fields }, school: ctx.school.name, student: { first_name: "Student", last_name: "Name" } };
  } else {
    const r = await sb.rpc("get_form_request", { p_token: token });
    data = r.data;
    if (r.error || !data) { box.innerHTML = `<h1>Form not found</h1><p class="muted">This link may be incomplete. Please check it with your dojo.</p>`; return; }
    if (data.completed_at) { box.innerHTML = `<h1>Already done, thank you!</h1><p class="muted">${esc(data.title)} for ${esc(data.student.first_name)} was filled in on ${fmtDate(data.completed_at)}. If something needs changing, please contact ${esc(data.school)}.</p>`; return; }
  }
  const fields = data.form.fields || [];
  box.innerHTML = `${previewId ? `<p class="note">Preview: this is what parents see. <a href="#/form-edit/${previewId}">Back to editing</a></p>` : ""}
    <p class="muted" style="margin:0">${esc(data.school)}</p><h1>${esc(data.title)}</h1>
    <p class="stat">For <b>${esc(fullName(data.student))}</b></p>
    ${data.form.intro ? `<p class="fpara">${esc(data.form.intro)}</p>` : ""}
    <form id="ff" novalidate>${formFieldsHtml(fields)}<p class="form-msg"></p>
      <button class="btn" type="submit" ${previewId ? "disabled" : ""}>${previewId ? "Submit (disabled in preview)" : "Submit form"}</button></form>`;
  const f = document.getElementById("ff");
  const sigBox = f.querySelector("[data-sigfield]");
  const pad = sigBox ? sigPad(sigBox.querySelector("canvas")) : null;
  if (sigBox) sigBox.querySelector(".sig-clear").onclick = () => pad.clear();
  f.onsubmit = async e => {
    e.preventDefault();
    if (previewId) return;
    const { answers, missing } = collectAnswers(f, fields);
    if (missing.length) return publicError(box, `Please answer: ${missing.slice(0, 3).join("; ")}${missing.length > 3 ? "…" : ""}`);
    if (pad && !pad.has()) return publicError(box, "Please sign in the signature box.");
    if (pad && !f.signed_name.value.trim()) return publicError(box, "Please type your full name under your signature.");
    const btn = f.querySelector("button[type=submit]"); btn.disabled = true; btn.textContent = "Sending…";
    const { error } = await sb.rpc("submit_form_request", { p_token: token, p: { answers, signed_name: pad ? f.signed_name.value : "", signature: pad ? pad.data() : null } });
    if (error) { btn.disabled = false; btn.textContent = "Submit form"; return publicError(box, error.message); }
    box.innerHTML = `<h1>Thank you!</h1><p class="muted">${esc(data.title)} for ${esc(data.student.first_name)} has been sent to ${esc(data.school)}.</p>`;
    window.scrollTo(0, 0);
  };
}

// People › Forms: the dojo's forms, with how many have been sent and completed.
async function viewForms() {
  const v = loading();
  const [forms, reqs] = await Promise.all([
    q(sb.from("forms").select("id,title,active,created_at").eq("active", true).order("created_at")),
    fetchAll(() => sb.from("form_requests").select("id,form_id,student_id,title,sent_at,completed_at,created_at, students(first_name,last_name)").order("created_at", { ascending: false }).order("id"))
  ]);
  const waiting = reqs.filter(r => !r.completed_at);
  v.innerHTML = `${subnav("forms")}
    <p class="stat">Build forms (like your membership application), send them to parents, and they fill them in and sign on their phone.</p>
    <div class="actions" style="margin-bottom:14px"><button class="btn" id="new-tpl">+ Membership form (from template)</button><button class="btn ghost" id="new-blank">+ Blank form</button></div>
    <div class="list">${forms.map(fm => {
      const mine = reqs.filter(r => r.form_id === fm.id), done = mine.filter(r => r.completed_at).length;
      return `<a class="row" href="#/form-edit/${fm.id}"><span><strong>${esc(fm.title)}</strong><span class="sub">${mine.length ? `${done} of ${mine.length} filled in` : "Not sent yet"}</span></span><span aria-hidden="true">›</span></a>`;
    }).join("") || `<div class="empty"><h2>No forms yet</h2><p>Start from the membership template; you can edit every question.</p></div>`}</div>
    <p class="note">To send a form: People › Students › <b>Select</b> › tick students › <b>Send form</b>. Or use Send a form on a student's page.</p>
    <h3>Waiting to be filled in (${waiting.length})</h3>
    <div class="card">${waiting.slice(0, 50).map(r => `<div class="hist"><a href="#/response/${r.id}">${esc(r.students ? fullName(r.students) : "Student")} · ${esc(r.title)}</a><span class="muted">${r.sent_at ? "sent " + fmtDate(r.sent_at) : "not sent"}</span></div>`).join("") || `<p class="muted">Nothing waiting.</p>`}</div>
    <h3>Recently completed</h3>
    <div class="card">${reqs.filter(r => r.completed_at).slice(0, 30).map(r => `<div class="hist"><a href="#/response/${r.id}">${esc(r.students ? fullName(r.students) : "Student")} · ${esc(r.title)}</a><span class="muted">${fmtDate(r.completed_at)}</span></div>`).join("") || `<p class="muted">None yet.</p>`}</div>`;
  const create = guard(async tpl => {
    const rec = tpl ? membershipTemplate() : { title: "New form", intro: "", fields: [{ id: fid(), type: "text", label: "Question", required: false }] };
    const row = await q(sb.from("forms").insert(rec).select("id").single());
    location.hash = "#/form-edit/" + row.id;
  });
  document.getElementById("new-tpl").onclick = () => create(true);
  document.getElementById("new-blank").onclick = () => create(false);
}

// Form editor: title, intro and a list of questions you can add, edit, reorder and remove.
async function viewFormEdit(id) {
  const v = loading();
  const fm = await q(sb.from("forms").select("*").eq("id", id).maybeSingle());
  if (!fm) { v.innerHTML = `<div class="empty"><h2>Form not found</h2><a class="btn" href="#/forms">Back</a></div>`; return; }
  let fields = JSON.parse(JSON.stringify(fm.fields || [])), dirty = false;
  v.innerHTML = `<a class="link" href="#/forms" style="margin-top:0">‹ Forms</a>
    <div class="card"><label>Form title<input id="fe-title" maxlength="100" value="${esc(fm.title)}"></label>
      <label>Introduction (shown at the top)<textarea id="fe-intro" rows="2" maxlength="1000">${esc(fm.intro)}</textarea></label></div>
    <div id="fe-fields"></div>
    <div class="card"><label>Add a question<select id="fe-add">${opt("", "Choose a type…")}${FIELD_TYPES.map(([k, l]) => opt(k, l)).join("")}</select></label></div>
    <div class="actions sticky-actions"><button class="btn" id="fe-save">Save form</button><a class="btn ghost" href="#/form-preview/${id}">Preview</a><button class="btn danger" id="fe-del">Delete form</button></div>`;
  const list = document.getElementById("fe-fields");
  const hasOpts = t => t === "choice" || t === "yesno_group";
  function draw() {
    list.innerHTML = fields.map((fl, i) => `<div class="card fe" data-i="${i}">
      <div class="fe-top"><select data-k="type" aria-label="Question type">${FIELD_TYPES.map(([k, l]) => opt(k, l, fl.type)).join("")}</select>
        <span class="fe-btns"><button type="button" class="btn ghost small" data-mv="-1" aria-label="Move up" ${i ? "" : "disabled"}>↑</button><button type="button" class="btn ghost small" data-mv="1" aria-label="Move down" ${i < fields.length - 1 ? "" : "disabled"}>↓</button><button type="button" class="btn ghost small" data-rm aria-label="Remove">✕</button></span></div>
      ${fl.type === "paragraph" ? `<label>Text<textarea data-k="text" rows="${Math.min(12, 2 + Math.round((fl.text || "").length / 90))}">${esc(fl.text)}</textarea></label>`
        : `<label>${fl.type === "heading" ? "Heading" : "Question"}<input data-k="label" value="${esc(fl.label)}" maxlength="300"></label>`}
      ${hasOpts(fl.type) ? `<label>${fl.type === "choice" ? "Options" : "Questions"} (one per line)<textarea data-k="options" rows="4">${esc((fl.options || []).join("\n"))}</textarea></label>` : ""}
      ${["heading", "paragraph"].includes(fl.type) ? "" : `<label class="inline-check"><input type="checkbox" data-k="required" ${fl.required ? "checked" : ""}>Must be answered</label>`}
    </div>`).join("") || `<p class="muted">No questions yet.</p>`;
  }
  list.oninput = list.onchange = e => {
    const card = e.target.closest(".fe"); if (!card) return;
    const fl = fields[+card.dataset.i], k = e.target.dataset.k; if (!k) return;
    dirty = true;
    if (k === "required") fl.required = e.target.checked;
    else if (k === "options") fl.options = e.target.value.split("\n").map(x => x.trim()).filter(Boolean);
    else fl[k] = e.target.value;
    if (k === "type" && e.type === "change") { if (hasOpts(fl.type) && !fl.options) fl.options = ["Option 1", "Option 2"]; draw(); }
  };
  list.onclick = e => {
    const card = e.target.closest(".fe"); if (!card) return;
    const i = +card.dataset.i;
    const mv = e.target.closest("[data-mv]");
    if (mv) { const j = i + Number(mv.dataset.mv); [fields[i], fields[j]] = [fields[j], fields[i]]; dirty = true; draw(); }
    if (e.target.closest("[data-rm]") && confirm("Remove this question?")) { fields.splice(i, 1); dirty = true; draw(); }
  };
  document.getElementById("fe-add").onchange = e => {
    const t = e.target.value; if (!t) return;
    fields.push({ id: fid(), type: t, label: t === "heading" ? "New section" : t === "signature" ? "Signature" : "New question", required: t === "signature",
      ...(t === "paragraph" ? { text: "Text to read" } : {}), ...(hasOpts(t) ? { options: ["Option 1", "Option 2"] } : {}) });
    e.target.value = ""; dirty = true; draw();
    list.lastElementChild.scrollIntoView({ behavior: "smooth", block: "center" });
  };
  ["fe-title", "fe-intro"].forEach(x => document.getElementById(x).oninput = () => { dirty = true; });
  document.getElementById("fe-save").onclick = guard(async () => {
    if (fields.filter(f => f.type === "signature").length > 1) { toast("Use only one signature per form", true); return; }
    await q(sb.from("forms").update({ title: document.getElementById("fe-title").value.trim() || "Untitled form", intro: nullIfEmpty(document.getElementById("fe-intro").value), fields }).eq("id", id));
    dirty = false; toast("Form saved. Forms already sent keep the version they were sent with.");
  });
  document.getElementById("fe-del").onclick = guard(async () => {
    if (!confirm("Delete this form? Responses already filled in are kept.")) return;
    await q(sb.from("forms").update({ active: false }).eq("id", id)); toast("Form deleted"); location.hash = "#/forms";
  });
  window.addEventListener("hashchange", function warn() { window.removeEventListener("hashchange", warn); if (dirty) toast("Unsaved form changes were discarded", true); }, { once: true });
  draw();
}

// Send a form to selected students: creates one link per student, then lets you email/text them (siblings grouped).
async function sendFormSheet(ids) {
  const forms = await q(sb.from("forms").select("id,title,intro,fields").eq("active", true).order("created_at"));
  if (!forms.length) { toast("Create a form first in People › Forms", true); location.hash = "#/forms"; return; }
  sheet(`Send a form to ${ids.length} student${ids.length > 1 ? "s" : ""}`, `<label>Form<select name="form_id">${forms.map(f => opt(f.id, f.title)).join("")}</select></label>
    <p class="note">Each student gets their own link. Next you'll email or text the links. Brothers and sisters are grouped into one message to their parent.</p>`, async f => {
    const fm = forms.find(x => x.id === f.form_id.value);
    const rows = await q(sb.from("form_requests").insert(ids.map(sid => ({ form_id: fm.id, student_id: sid, title: fm.title, form_snapshot: { intro: fm.intro, fields: fm.fields } })))
      .select("id,token,title,student_id, students(id,first_name,last_name,email,phone, families(name,payer_name,payer_email,payer_phone))"));
    setTimeout(() => sendLinksSheet(rows), 50);
  }, "Create links");
}
function sendLinksSheet(rows) {
  const groups = new Map();
  rows.forEach(r => {
    const s = r.students, c = contactFor(s), key = c.email || c.phone || "none:" + s.id;
    if (!groups.has(key)) groups.set(key, { c, items: [] });
    groups.get(key).items.push(r);
  });
  const school = ctx.school.name;
  const html = [...groups.values()].map(({ c, items }, gi) => {
    const names = items.map(r => r.students.first_name).join(" and ");
    const body = [`Hi ${c.first},`, "", `Please fill in the ${items[0].title} for ${names} at ${school}. It only takes a few minutes on your phone:`, "",
      ...items.map(r => `${r.students.first_name}: ${formLink(r.token)}`), "", "Thank you,", school].join("\r\n");
    const ids = items.map(r => r.id).join(",");
    return `<div class="hist" style="align-items:center"><span><b>${esc(names)}</b><span class="sub muted">${esc(c.email || c.phone || "No email or phone on file")}</span></span>
      <span class="actions" style="margin:0">${c.email ? `<a class="btn ghost small" data-sent="${ids}" href="${esc(mailHref(c.email, `${items[0].title} – ${school}`, body))}">Email</a>` : ""}
      ${c.phone ? `<a class="btn ghost small" data-sent="${ids}" href="${esc(smsHref(c.phone, body.replace(/\r\n\r\n/g, "\n").replace(/\r\n/g, "\n")))}">Text</a>` : ""}
      <button type="button" class="btn ghost small" data-copy-i="${gi}">Copy</button></span></div>`;
  }).join("");
  const bodies = [...groups.values()].map(({ items }) => items.map(r => `${r.students.first_name}: ${formLink(r.token)}`).join("\n"));
  const f = sheet("Send the form links", `<p class="note" style="margin-top:0">Tap Email or Text for each family. Parents don't need to log in.</p>${html}`, async () => { route(); }, "Done");
  f.addEventListener("click", guard(async e => {
    const sent = e.target.closest("[data-sent]");
    if (sent) { await q(sb.from("form_requests").update({ sent_at: new Date().toISOString() }).in("id", sent.dataset.sent.split(","))); sent.textContent = "Sent ✓"; }
    const cp = e.target.closest("[data-copy-i]"); if (cp) copy(bodies[+cp.dataset.copyI]);
  }));
}

// One response: printable view of the answers and signature.
async function viewResponse(id) {
  const v = loading();
  const r = await q(sb.from("form_requests").select("*, students(id,first_name,last_name, families(name,payer_name,payer_email,payer_phone),email,phone)").eq("id", id).maybeSingle());
  if (!r) { v.innerHTML = `<div class="empty"><h2>Not found</h2><a class="btn" href="#/forms">Back</a></div>`; return; }
  const s = r.students, fields = r.form_snapshot.fields || [];
  v.innerHTML = `<a class="link no-print" href="#/student/${s.id}" style="margin-top:0">‹ ${esc(fullName(s))}</a>
    <div class="paper">
      <div class="paper-head"><div><h2>${esc(r.title)}</h2><p>${esc(ctx.school.name)}</p></div><div style="text-align:right"><strong>${esc(fullName(s))}</strong>
        <p>${r.completed_at ? "Completed " + fmtDate(r.completed_at) : "Not filled in yet"}</p></div></div>
      ${r.completed_at ? formFieldsHtml(fields, r.answers || {}, true)
        + (r.signature ? `<p class="paper-label">Signed by ${esc(r.signed_name)}</p><img class="sig" src="${esc(r.signature)}" alt="Signature of ${esc(r.signed_name)}">` : "")
        : `<p>Waiting for the parent to fill this in.</p>`}
    </div>
    <div class="actions no-print">${r.completed_at ? `<button class="btn" id="print">Print / save PDF</button>` : `<button class="btn" id="resend">Send the link again</button><button class="btn ghost" data-copy="${esc(formLink(r.token))}">Copy link</button>`}
      <button class="btn danger" id="del">Delete</button></div>`;
  const pr = document.getElementById("print"); if (pr) pr.onclick = () => window.print();
  const rs = document.getElementById("resend"); if (rs) rs.onclick = () => sendLinksSheet([{ ...r, students: s }]);
  v.onclick = e => { const c = e.target.closest("[data-copy]"); if (c) copy(c.dataset.copy); };
  document.getElementById("del").onclick = guard(async () => {
    if (!confirm(r.completed_at ? "Delete this completed form, including its answers and signature? This cannot be undone." : "Delete this form request? The parent's link will stop working.")) return;
    await q(sb.from("form_requests").delete().eq("id", id)); toast("Deleted"); location.hash = "#/student/" + s.id;
  });
}

/* ---------- check-in ---------- */
async function viewCheckin() {
  const v = loading();
  const today = todayIso();
  const [classes, students, isOverdue, stats, trials, reviewCount] = await Promise.all([
    q(sb.from("classes").select("*").eq("active", true)),
    fetchAll(() => sb.from("students").select("id,first_name,last_name,belt,stripes,family_id,dob").eq("active", true).order("first_name")),
    overdueCheck(), loadStats(),
    q(sb.from("leads").select("id,name,student_name").eq("trial_date", today).in("status", ["new", "booked"])),
    sb.from("students").select("id", { count: "exact", head: true }).eq("needs_review", true).then(r => r.count || 0)
  ]);
  if (!classes.length) {
    v.innerHTML = `<div class="empty"><h2>Add your classes first</h2><p>Check-in works one class at a time.</p><a class="btn" href="#/classes">Add classes</a></div>`;
    return;
  }
  const dow = new Date().getDay();
  const sorted = [...classes].sort((a, b) =>
    (a.weekday === dow ? 0 : 1) - (b.weekday === dow ? 0 : 1) || a.weekday - b.weekday || a.start_time.localeCompare(b.start_time));
  if (!sorted.some(c => c.id === ci.classId)) ci.classId = sorted[0].id;
  if (!ci.date) ci.date = nearestDay(sorted.find(c => c.id === ci.classId).weekday);
  ci.touched = false;
  const present = new Map(), regular = new Map();
  const total = new Map(students.map(s => [s.id, stats.get(s.id)?.total_classes || 0]));
  let search = "", order = "regulars";
  try { order = localStorage.getItem("ci-order") || "regulars"; } catch { /* storage unavailable */ }

  // "Today" summary: trials, birthdays, new sign-ups, overdue payments.
  const bdays = students.map(s => ({ s, d: birthdayIn(s.dob, 6) })).filter(x => x.d >= 0).sort((a, b) => a.d - b.d);
  const overdueN = students.filter(isOverdue).length;
  const chips = [
    trials.length ? `<a class="chip" href="#/leads">${trials.length} trial${trials.length > 1 ? "s" : ""} today: ${esc(trials.map(t => firstWord(t.student_name || t.name)).join(", "))}</a>` : "",
    bdays.length ? `<span class="chip">🎂 ${bdays.map(({ s, d }) => `${esc(s.first_name)} ${d === 0 ? "today" : d === 1 ? "tomorrow" : new Date(addDays(today, d) + "T00:00:00").toLocaleDateString(undefined, { weekday: "short" })}`).join(", ")}</span>` : "",
    reviewCount ? `<a class="chip" href="#/students">${reviewCount} new sign-up${reviewCount > 1 ? "s" : ""} to check</a>` : "",
    overdueN ? `<a class="chip warn" href="#/payments">${overdueN} with overdue payments</a>` : ""
  ].filter(Boolean);

  v.innerHTML = `${chips.length ? `<div class="chips" aria-label="Today">${chips.join("")}</div>` : ""}
    <div class="card controls">
      <label>Class<select id="ci-class">${sorted.map(c => `<option value="${c.id}" ${c.id===ci.classId?"selected":""}>${c.weekday===dow?"Today: ":""}${classWhen(c)} ${esc(c.name)}</option>`).join("")}</select></label>
      <label>Date<input type="date" id="ci-date" value="${ci.date}"></label></div>
    <div class="bar"><input type="search" id="ci-q" placeholder="Search students" aria-label="Search students"><span class="pill" id="ci-count">0</span></div>
    <p class="stat"><button type="button" class="linkbtn" id="ci-order"></button></p>
    <div class="list" id="ci-list"></div>
    <a class="link" href="#/student/new">+ New student</a>`;

  const list = document.getElementById("ci-list");
  function draw() {
    const term = search.toLowerCase();
    let rows = students.filter(s => fullName(s).toLowerCase().includes(term));
    if (order === "regulars") rows = [...rows].sort((a, b) => (regular.get(b.id) || 0) - (regular.get(a.id) || 0));
    document.getElementById("ci-count").textContent = `${present.size} in class`;
    document.getElementById("ci-order").textContent = order === "regulars" ? "Showing regulars of this class first · Switch to A–Z" : "Showing A–Z · Switch to regulars first";
    if (!students.length) { list.innerHTML = `<div class="empty"><h2>No students yet</h2><p>Add your first student to start checking people in.</p><a class="btn" href="#/student/new">Add student</a></div>`; return; }
    list.innerHTML = rows.map(s => {
      const on = present.has(s.id), n = total.get(s.id) || 0;
      const tags = (isBirthday(s.dob, ci.date) ? ` <span class="tag new">🎂 Birthday${ageOn(s.dob, ci.date) ? ", turns " + ageOn(s.dob, ci.date) : ""}</span>` : "")
        + (on && MILESTONES.includes(n) ? ` <span class="tag ok">🎉 ${ordinal(n)} class</span>` : "")
        + (!on && MILESTONES.includes(n + 1) ? ` <span class="tag">${ordinal(n + 1)} class next</span>` : "")
        + (isOverdue(s) ? ` <span class="tag warn">Payment overdue</span>` : "");
      return `<button class="row checkin ${on?"on":""}" data-id="${s.id}" aria-pressed="${on}">
      <span><strong>${esc(fullName(s))}</strong>${tags}<span class="sub">${esc(beltText(s))}</span></span><span class="tick">${on?"✓":""}</span></button>`;
    }).join("") || `<p class="muted">No match.</p>`;
  }
  async function loadAtt() {
    present.clear(); regular.clear();
    const [rows, recent] = await Promise.all([
      q(sb.from("attendance").select("id,student_id").eq("class_id", ci.classId).eq("class_date", ci.date)),
      // who usually comes to this class (last 8 weeks)
      fetchAll(() => sb.from("attendance").select("student_id").eq("class_id", ci.classId).gte("class_date", addDays(ci.date, -56)).lt("class_date", ci.date).order("class_date"))
    ]);
    rows.forEach(r => present.set(r.student_id, r.id));
    recent.forEach(r => regular.set(r.student_id, (regular.get(r.student_id) || 0) + 1));
    draw();
  }
  list.onclick = guard(async e => {
    const b = e.target.closest(".row.checkin"); if (!b) return;
    const sid = b.dataset.id, cur = present.get(sid);
    if (cur === "pending") return;
    if (cur) {
      present.delete(sid); total.set(sid, Math.max(0, (total.get(sid) || 1) - 1)); draw();
      const { error } = await sb.from("attendance").delete().eq("id", cur);
      if (error) { toast(error.message, true); await loadAtt(); }
    } else {
      present.set(sid, "pending"); draw();
      const { data, error } = await sb.from("attendance").insert({ student_id: sid, class_id: ci.classId, class_date: ci.date }).select("id").single();
      if (error) { present.delete(sid); draw(); toast(error.message, true); return; }
      present.set(sid, data.id); total.set(sid, (total.get(sid) || 0) + 1); draw();
      const n = total.get(sid), st = students.find(x => x.id === sid);
      if (MILESTONES.includes(n)) toast(`🎉 That's ${st.first_name}'s ${ordinal(n)} class!`);
    }
  });
  document.getElementById("ci-order").onclick = () => {
    order = order === "regulars" ? "az" : "regulars";
    try { localStorage.setItem("ci-order", order); } catch { /* storage unavailable */ }
    draw();
  };
  document.getElementById("ci-class").onchange = guard(async e => {
    ci.classId = e.target.value;
    // Jump the date to the closest day this class runs, unless you've picked a date yourself.
    if (!ci.touched) { ci.date = nearestDay(classes.find(c => c.id === ci.classId).weekday); document.getElementById("ci-date").value = ci.date; }
    await loadAtt();
  });
  document.getElementById("ci-date").onchange = guard(async e => { if (e.target.value) { ci.date = e.target.value; ci.touched = true; await loadAtt(); } });
  document.getElementById("ci-q").oninput = e => { search = e.target.value; draw(); };
  draw(); await loadAtt();
}

/* ---------- students list ---------- */
async function viewStudents() {
  const v = loading();
  const [students, stats, isOverdue, plans] = await Promise.all([
    fetchAll(() => sb.from("students").select("id,first_name,last_name,email,phone,dob,belt,stripes,active,joined,family_id,plan_id,needs_review,last_contacted, families(name,payer_name,payer_email,payer_phone)").order("first_name").order("id")),
    loadStats(), overdueCheck(), loadPlans()
  ]);
  const P = new Map(plans.map(p => [p.id, p]));
  const last = new Map([...stats].filter(([, st]) => st.last_seen).map(([id, st]) => [id, st.last_seen]));
  const belts = ctx.school.belts || [];
  const SORTS = { name: (a, b) => fullName(a).localeCompare(fullName(b)),
    seen: (a, b) => (last.get(a.id) || "0").localeCompare(last.get(b.id) || "0"),
    belt: (a, b) => (belts.indexOf(b.belt) - belts.indexOf(a.belt)) || ((b.stripes || 0) - (a.stripes || 0)) || fullName(a).localeCompare(fullName(b)),
    age: (a, b) => !a.dob - !b.dob || (b.dob || "").localeCompare(a.dob || "") };
  let sortBy = "name";
  try { sortBy = localStorage.getItem("s-sort") || "name"; } catch { /* storage unavailable */ }
  const away = s => { const l = last.get(s.id); return l ? daysAgo(l) : daysAgo(s.joined); };
  const isLapsed = s => s.active && away(s) > LAPSED_DAYS;
  const FILTERS = [["active","Active"],["lapsed","Not seen"],["review","New sign-ups"],["overdue","Overdue"],["archived","Archived"]];
  const match = { active: s => s.active, lapsed: isLapsed, review: s => s.needs_review, overdue: s => s.active && isOverdue(s), archived: s => !s.active };
  const counts = Object.fromEntries(FILTERS.map(([k]) => [k, students.filter(match[k]).length]));
  let term = "", filter = counts.review ? "review" : "active", selecting = false;
  const sel = new Set();

  v.innerHTML = `${subnav("students")}
    <div class="bar"><input type="search" id="s-q" placeholder="Search students" aria-label="Search students"><span id="sel-slot">${selectToggle(false)}</span><a class="btn" href="#/student/new">Add</a></div>
    <div class="seg" id="s-seg" role="group" aria-label="Show">${FILTERS.map(([k,l]) => `<button type="button" data-f="${k}">${l}${counts[k] && k !== "active" && k !== "archived" ? ` <b>${counts[k]}</b>` : ""}</button>`).join("")}</div>
    <div class="bar" style="margin-bottom:6px"><div class="stat" id="s-stat" style="flex:1;margin:0"></div>
      <label class="sortby">Sort<select id="s-sort">${[["name","Name"],["seen","Least recently seen"],["belt","Belt (highest first)"],["age","Age (youngest first)"]].map(([k, l]) => opt(k, l, sortBy)).join("")}</select></label></div>
    <div class="list" id="s-list"></div>`;
  const list = document.getElementById("s-list");
  let shown = [];
  function draw() {
    document.querySelectorAll("#s-seg button").forEach(b => b.classList.toggle("on", b.dataset.f === filter));
    const t = term.toLowerCase();
    const rows = shown = students.filter(match[filter]).filter(s => fullName(s).toLowerCase().includes(t)).sort(SORTS[sortBy] || SORTS.name);
    document.getElementById("sel-slot").innerHTML = selectToggle(selecting);
    bulkBar(selecting ? sel.size : 0, STUDENT_BULK, guard(async k => {
      if (k === "clear") { sel.clear(); return draw(); }
      await bulkStudents(k, students.filter(x => sel.has(x.id)));
    }));
    document.getElementById("s-stat").innerHTML = (selecting ? `<button type="button" class="linkbtn" id="sel-all">${rows.length && rows.every(x => sel.has(x.id)) ? "Unselect all shown" : `Select all ${rows.length} shown`}</button> · ` : "") + {
      active: `<b>${counts.active}</b> active students`,
      lapsed: `<b>${counts.lapsed}</b> not seen in ${LAPSED_DAYS}+ days. A quick message brings a lot of people back.`,
      review: `<b>${counts.review}</b> signed up online. Open each one to check their details.`,
      overdue: `<b>${counts.overdue}</b> with an overdue payment`,
      archived: `<b>${counts.archived}</b> archived`
    }[filter];
    if (!students.length) { list.innerHTML = `<div class="empty"><h2>No students yet</h2><p>Add your first student, or share your online sign-up form from Settings.</p><a class="btn" href="#/student/new">Add student</a></div>`; return; }
    list.innerHTML = rows.map(s => {
      const l = last.get(s.id);
      const seen = l ? (daysAgo(l) === 0 ? "Today" : daysAgo(l) + " days ago") : "Never attended";
      const tags = (s.active ? "" : ' <span class="tag off">Archived</span>')
        + (s.needs_review ? ' <span class="tag new">New sign-up</span>' : "")
        + (isLapsed(s) && filter !== "lapsed" ? ' <span class="tag warn">Not seen</span>' : "")
        + (isOverdue(s) ? ' <span class="tag warn">Payment overdue</span>' : "");
      const plan = (s.dob ? ", age " + ageOn(s.dob) : "") + (s.plan_id && P.get(s.plan_id) ? ", " + P.get(s.plan_id).name : "");
      const fam = s.families ? ", " + s.families.name : "";
      if (selecting) return `<label class="inv pick ${sel.has(s.id) ? "on" : ""}"><input type="checkbox" data-sel="${s.id}" ${sel.has(s.id) ? "checked" : ""}>
        <span><strong>${esc(fullName(s))}</strong>${tags}<span class="sub">${esc(beltText(s))}${esc(plan)}${esc(fam)}</span></span></label>`;
      const nudge = filter === "lapsed" ? `<div class="actions">${nudgeButtons(s)}${s.last_contacted ? `<span class="note">Messaged ${daysAgo(s.last_contacted) === 0 ? "today" : daysAgo(s.last_contacted) + " days ago"}</span>` : ""}</div>` : "";
      return `<div class="inv"><a href="#/student/${s.id}"><strong>${esc(fullName(s))}</strong>${tags}
        <span class="sub">${esc(beltText(s))}${esc(plan)}${esc(fam)}</span><span class="sub">Last seen: ${seen}</span></a>${nudge}</div>`;
    }).join("") || `<p class="muted">Nobody here.</p>`;
  }
  document.getElementById("s-q").oninput = e => { term = e.target.value; draw(); };
  document.getElementById("s-sort").onchange = e => { sortBy = e.target.value; try { localStorage.setItem("s-sort", sortBy); } catch { /* storage unavailable */ } draw(); };
  document.getElementById("s-seg").onclick = e => { const b = e.target.closest("[data-f]"); if (b) { filter = b.dataset.f; draw(); } };
  list.onclick = guard(async e => {
    const n = e.target.closest("[data-nudge]"); if (!n) return;
    const s = students.find(x => x.id === n.dataset.nudge);
    await markContacted(s.id); s.last_contacted = todayIso(); setTimeout(draw, 300);
  });
  list.onchange = e => { const c = e.target.closest("[data-sel]"); if (!c) return; c.checked ? sel.add(c.dataset.sel) : sel.delete(c.dataset.sel); draw(); };
  v.addEventListener("click", e => {
    if (e.target.closest("#sel-toggle")) { selecting = !selecting; if (!selecting) sel.clear(); draw(); }
    if (e.target.closest("#sel-all")) { const all = shown.every(x => sel.has(x.id)); shown.forEach(x => all ? sel.delete(x.id) : sel.add(x.id)); draw(); }
  });
  draw();
}

/* ---------- one student ---------- */
async function viewStudent(id, leadId) {
  const v = loading(), isNew = !id || id === "new", belts = ctx.school.belts || [];
  let s = { first_name:"", last_name:"", email:"", phone:"", dob:"", emergency_name:"", emergency_phone:"", belt: belts[0] || "", stripes:0, notes:"", active:true, joined: todayIso(), plan_id: null, family_id: null };
  let att = [], grades = [], classMap = new Map(), invs = [], waivers = [], lead = null, st = null, freqs = [];
  const [plans, families] = await Promise.all([loadPlans(), q(sb.from("families").select("id,name").order("name"))]);
  if (isNew && leadId) {
    lead = await q(sb.from("leads").select("*").eq("id", leadId).maybeSingle());
    if (lead) {
      const who = (lead.student_name || lead.name).trim().split(/\s+/);
      s.first_name = who[0] || ""; s.last_name = who.slice(1).join(" ");
      s.email = lead.email || ""; s.phone = lead.phone || "";
      s.notes = [lead.student_name && lead.student_name !== lead.name ? `Parent/contact: ${lead.name}` : "", lead.notes || ""].filter(Boolean).join("\n");
    }
  }
  if (!isNew) {
    const [row, a, g, cl, stMap] = await Promise.all([
      q(sb.from("students").select("*, families(*)").eq("id", id).maybeSingle()),
      q(sb.from("attendance").select("id,student_id,class_id,class_date").eq("student_id", id).order("class_date", { ascending: false }).limit(10000)),
      q(sb.from("gradings").select("*").eq("student_id", id).order("graded_on", { ascending: false })),
      q(sb.from("classes").select("id,name,weekday,start_time,end_time")),
      loadStats([id])
    ]);
    st = stMap.get(id) || null;
    if (!row) { v.innerHTML = `<div class="empty"><h2>Student not found</h2><a class="btn" href="#/students">Back</a></div>`; return; }
    s = row; att = a; grades = g; cl.forEach(c => classMap.set(c.id, c));
    const invQ = sb.from("invoices").select("*").order("issued_on", { ascending: false }).limit(100);
    [invs, waivers, freqs] = await Promise.all([
      q(s.family_id ? invQ.or(`student_id.eq.${id},family_id.eq.${s.family_id}`) : invQ.eq("student_id", id)),
      q(sb.from("waivers").select("*").eq("student_id", id).order("signed_at", { ascending: false })),
      q(sb.from("form_requests").select("id,title,sent_at,completed_at,created_at").eq("student_id", id).order("created_at", { ascending: false }))
    ]);
  }
  const beltOpts = (sel) => { const list = [...belts]; if (sel && !list.includes(sel)) list.unshift(sel);
    return list.map(b => `<option ${b===sel?"selected":""}>${esc(b)}</option>`).join(""); };
  const gp = isNew ? null : gradingProgress(s, st);
  // Total time on the mat, worked out by the database from each class's start and finish time.
  const trained = st?.minutes_trained || 0, totalClasses = st?.total_classes ?? att.length;
  const noFinish = att.filter(a => !classLength(classMap.get(a.class_id))).length;
  const attRow = a => `<div class="hist"><span>${esc(classMap.get(a.class_id)?.name || "Class")}</span><span class="muted">${fmtDate(a.class_date)}</span></div>`;
  const owed = sum(invs.filter(i => !i.paid_on));
  const lastSeen = st?.last_seen || att[0]?.class_date;
  const c = isNew ? null : contactFor(s), age = ageOn(s.dob);
  const awayDays = isNew ? 0 : (lastSeen ? daysAgo(lastSeen) : daysAgo(s.joined));
  const fam = s.families;

  v.innerHTML = `<a class="link" href="#/students" style="margin-top:0">‹ All students</a>
    <h2 style="margin-bottom:2px">${isNew ? "New student" : esc(fullName(s))}</h2>
    ${isNew ? "" : `<p class="stat">${age != null ? `Age ${age}${isBirthday(s.dob, todayIso()) ? " 🎂 birthday today!" : ""} · ` : ""}Training since ${fmtDate(s.joined)} · ${totalClasses} classes</p>
    ${c.email || c.phone ? `<div class="actions" style="margin:-4px 0 14px">${c.phone ? `<a class="btn ghost small" href="tel:${esc(c.phone.replace(/[^\d+]/g, ""))}">Call${c.viaParent ? " parent" : ""}</a><a class="btn ghost small" href="${esc(smsHref(c.phone, ""))}">Text${c.viaParent ? " parent" : ""}</a>` : ""}${c.email ? `<a class="btn ghost small" href="mailto:${esc(c.email)}">Email${c.viaParent ? " parent" : ""}</a>` : ""}</div>` : ""}`}
    ${lead ? `<p class="note" style="margin-bottom:12px">From the enquiry by ${esc(lead.name)}. Saving marks it as joined.</p>` : ""}
    ${s.needs_review ? `<div class="card notice"><p><strong>Signed up online ${fmtDate(s.created_at)}.</strong> Check their details, belt and plan below, then mark as checked.</p>
      <button class="btn small" id="reviewed" style="margin-top:10px">Mark as checked</button></div>` : ""}
    ${!isNew && s.active && awayDays > LAPSED_DAYS ? `<div class="card notice"><p><strong>Not seen for ${awayDays} days.</strong>${s.last_contacted ? ` Messaged ${fmtDate(s.last_contacted)}.` : ""}</p>
      <div class="actions" id="nudge">${nudgeButtons(s)}</div></div>` : ""}
    <form id="sf" class="card">
      <div class="grid2"><label>First name<input name="first_name" required value="${esc(s.first_name)}"></label>
      <label>Last name<input name="last_name" value="${esc(s.last_name)}"></label></div>
      <div class="grid2"><label>Email<input type="email" name="email" value="${esc(s.email)}"></label>
      <label>Phone<input type="tel" name="phone" value="${esc(s.phone)}"></label></div>
      <div class="grid2"><label>Date of birth<input type="date" name="dob" value="${esc(s.dob)}"></label>
      <label>Joined<input type="date" name="joined" required value="${esc(s.joined)}"></label></div>
      <div class="grid2"><label>Emergency contact<input name="emergency_name" value="${esc(s.emergency_name)}"></label>
      <label>Emergency phone<input type="tel" name="emergency_phone" value="${esc(s.emergency_phone)}"></label></div>
      <div class="grid2"><label>Plan<select name="plan_id">${opt("", plans.length ? "No plan (usual fee)" : "No plans yet", s.plan_id)}${plans.map(p => opt(p.id, planLabel(p), s.plan_id)).join("")}</select></label>
      <label>Family<select name="family_id">${opt("", "Not in a family", s.family_id)}${families.map(f => opt(f.id, f.name, s.family_id)).join("")}</select></label></div>
      ${isNew ? `<div class="grid2"><label>Belt<select name="belt">${beltOpts(s.belt)}</select></label>
      <label>Stripes<select name="stripes">${[0,1,2,3,4].map(n=>`<option ${n===s.stripes?"selected":""}>${n}</option>`).join("")}</select></label></div>` : ""}
      <label>Notes (injuries, goals, anything useful)<textarea name="notes">${esc(s.notes)}</textarea></label>
      <div class="actions"><button class="btn" type="submit">${isNew ? "Add student" : "Save changes"}</button></div>
    </form>
    ${isNew ? "" : `
    <h3>Belt and grading</h3>
    <div class="card"><p><strong>${esc(beltText(s))}</strong> ${gp.ready ? `<span class="tag ok">Ready to grade</span>` : ""}</p>
      <p class="stat">Since ${grades[0] ? "last grading" : "joining"} (${fmtDate(gp.since)}): <b>${gp.classes}</b> of ${gp.needC} classes, <b>${gp.months}</b> of ${gp.needM} months</p>
      <form id="gf"><div class="grid2"><label>New belt<select name="belt">${beltOpts(s.belt)}</select></label>
        <label>Stripes<select name="stripes">${[0,1,2,3,4].map(n=>`<option ${n===s.stripes?"selected":""}>${n}</option>`).join("")}</select></label></div>
        <div class="grid2"><label>Date<input type="date" name="graded_on" value="${todayIso()}" required></label>
        <label>Note<input name="notes" placeholder="optional"></label></div>
        ${gradingFeeField()}
        <button class="btn small" type="submit">Record grading</button></form>
      ${grades.length ? `<h3>History</h3>${grades.map(g => `<div class="hist"><span>${esc(g.belt)}${g.stripes ? ` (${g.stripes} stripe${g.stripes>1?"s":""})` : ""}${g.notes ? ` – ${esc(g.notes)}` : ""}</span>
        <span class="muted">${fmtDate(g.graded_on)} <button type="button" class="btn ghost small" data-ungrade="${g.id}" aria-label="Remove grading on ${fmtDate(g.graded_on)}">Remove</button></span></div>`).join("")}` : ""}
    </div>
    <h3>Payments</h3>
    <div class="card"><p class="stat">${owed ? `Owing: <b>${money(owed)}</b>` : "Nothing owing"}${fam ? ` · Billed with the <a href="#/family/${fam.id}">${esc(fam.name)}</a>` : (s.email ? "" : ` · <span style="color:var(--warn)">Add an email to send invoices</span>`)}</p>
      ${invs.slice(0, 20).map(i => `<a class="hist" href="#/invoice/${i.id}" style="text-decoration:none"><span>${esc(i.description)} ${statusTag(i)}</span><span>${money(i.amount)}</span></a>`).join("") || `<p class="muted">No invoices yet.</p>`}
      <a class="btn small" href="#/invoice/new/${fam ? "f_" + fam.id : "s_" + s.id}" style="margin-top:12px">New invoice</a></div>
    ${fam ? "" : autopayCard({ kind: "s", id: s.id, autopay: s.autopay, email: s.email, first_name: s.first_name, plan_id: s.plan_id }, plans)}
    ${fam ? `<h3>Parent access</h3><div class="card"><p class="note" style="margin:0">Parents get access through the <a href="#/family/${fam.id}">${esc(fam.name)}</a> page.</p></div>` : parentAccessBox()}
    <h3>Forms</h3>
    <div class="card">${freqs.map(r => `<a class="hist" href="#/response/${r.id}" style="text-decoration:none"><span>${esc(r.title)} ${r.completed_at ? '<span class="tag ok">Filled in</span>' : '<span class="tag warn">Waiting</span>'}</span>
      <span class="muted">${fmtDate(r.completed_at || r.sent_at || r.created_at)}</span></a>`).join("") || `<p class="muted">No forms sent yet.</p>`}
      <button type="button" class="btn small" id="send-form" style="margin-top:12px">Send a form</button></div>
    ${waivers.length ? `<h3>Waiver</h3><div class="card">${waivers.map(w => `<p>Signed by <b>${esc(w.signed_name)}</b> on ${fmtDate(w.signed_at)}</p>
      <img class="sig" src="${esc(w.signature)}" alt="Signature of ${esc(w.signed_name)}">
      <details><summary class="note">Waiver text they agreed to</summary><p class="note" style="white-space:pre-line">${esc(w.waiver_text)}</p></details>`).join("<hr>")}</div>` : ""}
    <h3>Attendance (${totalClasses} total)</h3>
    <div class="card">${att.length ? `<p class="stat">Time training: <b>${fmtHours(trained)}</b>${noFinish ? ` <span class="note">(${noFinish} class${noFinish > 1 ? "es" : ""} without a finish time not counted. Add finish times in <a href="#/classes">Classes</a>.)</span>` : ""}</p>`
      + att.slice(0, 10).map(attRow).join("")
      + (att.length > 10 ? `<div id="att-more" hidden>${att.slice(10).map(attRow).join("")}${totalClasses > att.length ? `<p class="note">Showing the latest ${att.length}. Download everything from Settings.</p>` : ""}</div><button type="button" class="btn ghost small" id="att-show" style="margin-top:10px">Show all ${totalClasses}</button>` : "")
      : `<p class="muted">No classes attended yet.</p>`}</div>
    <h3>Manage</h3>
    <div class="actions"><button class="btn ghost" id="arch">${s.active ? "Archive student" : "Restore student"}</button>
      <button class="btn danger" id="del">Delete permanently</button></div>`}`;

  document.getElementById("sf").onsubmit = guard(async e => {
    e.preventDefault();
    const f = e.target;
    const rec = {
      first_name: f.first_name.value.trim(), last_name: f.last_name.value.trim(),
      email: nullIfEmpty(f.email.value), phone: nullIfEmpty(f.phone.value), dob: nullIfEmpty(f.dob.value),
      joined: f.joined.value, emergency_name: nullIfEmpty(f.emergency_name.value),
      emergency_phone: nullIfEmpty(f.emergency_phone.value), notes: nullIfEmpty(f.notes.value),
      plan_id: nullIfEmpty(f.plan_id.value), family_id: nullIfEmpty(f.family_id.value)
    };
    if (isNew) {
      rec.belt = f.belt.value; rec.stripes = Number(f.stripes.value);
      const row = await q(sb.from("students").insert(rec).select("id").single());
      if (lead) await q(sb.from("leads").update({ status: "joined", student_id: row.id }).eq("id", lead.id));
      toast("Student added"); location.hash = "#/student/" + row.id;
    } else {
      await q(sb.from("students").update(rec).eq("id", id));
      toast("Saved"); route();
    }
  });
  if (isNew) return;
  bindAutopay({ kind: "s", id: s.id, email: s.email, first_name: s.first_name }, plans);
  if (!fam) bindParentAccess({ studentId: s.id, defaultEmail: s.email || "", names: [s.first_name] });
  v.querySelectorAll("[data-ungrade]").forEach(b => b.onclick = guard(() => undoGrading(grades.find(g => g.id === b.dataset.ungrade), grades, s)));
  document.getElementById("send-form").onclick = guard(() => sendFormSheet([id]));
  const more = document.getElementById("att-show");
  if (more) more.onclick = () => { document.getElementById("att-more").hidden = false; more.remove(); };
  const rv = document.getElementById("reviewed");
  if (rv) rv.onclick = guard(async () => { await q(sb.from("students").update({ needs_review: false }).eq("id", id)); toast("Marked as checked"); route(); });
  const nudge = document.getElementById("nudge");
  if (nudge) nudge.onclick = guard(async e => { if (e.target.closest("[data-nudge]")) await markContacted(id); });
  document.getElementById("gf").onsubmit = guard(async e => {
    e.preventDefault();
    const f = e.target, belt = f.belt.value, stripes = Number(f.stripes.value);
    await q(sb.from("gradings").insert({ student_id: id, belt, stripes, graded_on: f.graded_on.value, notes: nullIfEmpty(f.notes.value), prev_belt: s.belt, prev_stripes: s.stripes || 0 }));
    await q(sb.from("students").update({ belt, stripes }).eq("id", id));
    const fee = gradingFeeValue(f);
    if (fee) await invoiceGradingFees([{ s, belt }], fee, f.graded_on.value);
    toast(fee ? "Grading recorded and fee invoiced" : "Grading recorded"); route();
  });
  document.getElementById("arch").onclick = guard(async () => {
    await q(sb.from("students").update({ active: !s.active }).eq("id", id));
    toast(s.active ? "Archived" : "Restored"); route();
  });
  document.getElementById("del").onclick = guard(async () => {
    if (!confirm(`Permanently delete ${fullName(s)} and all their attendance, grading, waiver and invoice history? This cannot be undone.`)) return;
    await q(sb.from("students").delete().eq("id", id));
    toast("Deleted"); location.hash = "#/students";
  });
}

/* ---------- families ---------- */
async function viewFamilies() {
  const v = loading();
  const [families, plans, unpaid] = await Promise.all([
    q(sb.from("families").select("*, students(id,first_name,last_name,active)").order("name")),
    loadPlans(),
    q(sb.from("invoices").select("family_id,amount").is("paid_on", null).not("family_id", "is", null))
  ]);
  const P = new Map(plans.map(p => [p.id, p]));
  const owing = new Map(); unpaid.forEach(i => owing.set(i.family_id, (owing.get(i.family_id) || 0) + Number(i.amount)));
  v.innerHTML = `${subnav("families")}
    <p class="stat">One parent pays for, and gets the invoices and emails for, everyone in the family.</p>
    <details class="card"><summary><strong>New family</strong></summary>
      <form id="nf" style="margin-top:12px">
        <label>Family name<input name="name" required maxlength="80" placeholder="e.g. Smith family"></label>
        <label>Parent or guardian who pays<input name="payer_name" maxlength="100"></label>
        <div class="grid2"><label>Their email<input type="email" name="payer_email"></label><label>Their phone<input type="tel" name="payer_phone"></label></div>
        <button class="btn" type="submit">Create family</button></form></details>
    <div class="list">${families.map(f => {
      const kids = (f.students || []).filter(s => s.active);
      return `<a class="row" href="#/family/${f.id}"><span><strong>${esc(f.name)}</strong>${f.autopay === "active" ? ' <span class="tag ok">Autopay</span>' : ""}${owing.get(f.id) ? ` <span class="tag warn">Owes ${money(owing.get(f.id))}</span>` : ""}
        <span class="sub">${kids.length ? esc(kids.map(k => k.first_name).join(", ")) : "No active members"}${f.plan_id && P.get(f.plan_id) ? " · " + esc(P.get(f.plan_id).name) : ""}</span>
        <span class="sub">${esc(f.payer_name || "")}${f.payer_email ? " · " + esc(f.payer_email) : ""}</span></span><span aria-hidden="true">›</span></a>`;
    }).join("") || `<div class="empty"><h2>No families yet</h2><p>Families created by the online sign-up form appear here too.</p></div>`}</div>`;
  document.getElementById("nf").onsubmit = guard(async e => {
    e.preventDefault(); const f = e.target;
    const row = await q(sb.from("families").insert({ name: f.name.value.trim(), payer_name: nullIfEmpty(f.payer_name.value),
      payer_email: nullIfEmpty(f.payer_email.value), payer_phone: nullIfEmpty(f.payer_phone.value) }).select("id").single());
    toast("Family created"); location.hash = "#/family/" + row.id;
  });
}

async function viewFamily(id) {
  const v = loading();
  const [f, plans, loose] = await Promise.all([
    q(sb.from("families").select("*, students(id,first_name,last_name,belt,stripes,active,plan_id)").eq("id", id).maybeSingle()),
    loadPlans(),
    q(sb.from("students").select("id,first_name,last_name").is("family_id", null).eq("active", true).order("first_name"))
  ]);
  if (!f) { v.innerHTML = `<div class="empty"><h2>Family not found</h2><a class="btn" href="#/families">Back</a></div>`; return; }
  const invs = await q(sb.from("invoices").select("*").eq("family_id", id).order("issued_on", { ascending: false }).limit(100));
  const P = new Map(plans.map(p => [p.id, p]));
  const members = f.students || [];
  const owed = sum(invs.filter(i => !i.paid_on));

  v.innerHTML = `<a class="link" href="#/families" style="margin-top:0">‹ All families</a>
    <h2>${esc(f.name)}</h2>
    <h3 style="margin-top:4px">Members</h3>
    <div class="card">${members.map(m => `<div class="hist"><a href="#/student/${m.id}">${esc(fullName(m))}</a>
        <span class="muted">${m.active ? "" : "Archived · "}${m.plan_id && P.get(m.plan_id) ? esc(P.get(m.plan_id).name) : esc(beltText(m))}
        <button class="btn ghost small" data-rm="${m.id}" style="margin-left:8px">Remove</button></span></div>`).join("") || `<p class="muted">Nobody yet.</p>`}
      ${loose.length ? `<details style="margin-top:12px"><summary><strong>+ Add members</strong></summary><form id="af" style="margin-top:10px">
        <div class="checks">${loose.map(s => `<label><input type="checkbox" name="sid" value="${s.id}">${esc(fullName(s))}</label>`).join("")}</div>
        <button class="btn small" type="submit">Add selected</button></form></details>` : ""}</div>
    <form id="ff" class="card">
      <label>Family name<input name="name" required maxlength="80" value="${esc(f.name)}"></label>
      <label>Parent or guardian who pays<input name="payer_name" maxlength="100" value="${esc(f.payer_name)}"></label>
      <div class="grid2"><label>Their email<input type="email" name="payer_email" value="${esc(f.payer_email)}"></label>
      <label>Their phone<input type="tel" name="payer_phone" value="${esc(f.payer_phone)}"></label></div>
      <label>Family plan<select name="plan_id">${opt("", "None: add up each member's plan", f.plan_id)}${plans.map(p => opt(p.id, planLabel(p), f.plan_id)).join("")}</select></label>
      <label>Notes<textarea name="notes" rows="2">${esc(f.notes)}</textarea></label>
      <button class="btn" type="submit">Save family</button></form>
    <h3>Payments</h3>
    <div class="card"><p class="stat">${owed ? `Owing: <b>${money(owed)}</b>` : "Nothing owing"}</p>
      ${invs.slice(0, 20).map(i => `<a class="hist" href="#/invoice/${i.id}" style="text-decoration:none"><span>${esc(i.description)} ${statusTag(i)}</span><span>${money(i.amount)}</span></a>`).join("") || `<p class="muted">No invoices yet.</p>`}
      <a class="btn small" href="#/invoice/new/f_${f.id}" style="margin-top:12px">New invoice</a></div>
    ${autopayCard({ kind: "f", id: f.id, autopay: f.autopay, email: f.payer_email, first_name: firstWord(f.payer_name || f.name), plan_id: f.plan_id }, plans)}
    ${parentAccessBox()}
    <h3>Manage</h3>
    <button class="btn danger" id="del">Delete family</button>`;

  bindAutopay({ kind: "f", id: f.id, email: f.payer_email, first_name: firstWord(f.payer_name || f.name) }, plans);
  bindParentAccess({ familyId: f.id, defaultEmail: f.payer_email || "", names: members.filter(m => m.active).map(m => m.first_name) });
  document.getElementById("ff").onsubmit = guard(async e => {
    e.preventDefault(); const x = e.target;
    await q(sb.from("families").update({ name: x.name.value.trim(), payer_name: nullIfEmpty(x.payer_name.value), payer_email: nullIfEmpty(x.payer_email.value),
      payer_phone: nullIfEmpty(x.payer_phone.value), plan_id: nullIfEmpty(x.plan_id.value), notes: nullIfEmpty(x.notes.value) }).eq("id", id));
    toast("Saved"); route();
  });
  const af = document.getElementById("af");
  if (af) af.onsubmit = guard(async e => {
    e.preventDefault();
    const ids = [...af.querySelectorAll("[name=sid]:checked")].map(x => x.value);
    if (!ids.length) { toast("Tick at least one student", true); return; }
    await q(sb.from("students").update({ family_id: id }).in("id", ids));
    toast(ids.length === 1 ? "Added to family" : `${ids.length} added to family`); route();
  });
  v.onclick = guard(async e => {
    const b = e.target.closest("[data-rm]"); if (!b) return;
    await q(sb.from("students").update({ family_id: null }).eq("id", b.dataset.rm));
    toast("Removed from family"); route();
  });
  document.getElementById("del").onclick = guard(async () => {
    if (!confirm(`Delete ${f.name}? Members stay as students, but the family's ${invs.length} invoice(s) are deleted too. This cannot be undone.`)) return;
    await q(sb.from("families").delete().eq("id", id));
    toast("Family deleted"); location.hash = "#/families";
  });
}

/* ---------- grading readiness ---------- */
async function viewGrading() {
  const v = loading();
  const [students, stats] = await Promise.all([
    fetchAll(() => sb.from("students").select("id,first_name,last_name,belt,stripes,joined,family_id").eq("active", true).order("first_name").order("id")),
    loadStats()
  ]);
  const belts = ctx.school.belts || [];
  const rows = students.map(s => ({ s, g: gradingProgress(s, stats.get(s.id)) }))
    .sort((a, b) => (b.g.ready - a.g.ready) || (b.g.pct - a.g.pct));
  const ready = rows.filter(r => r.g.ready).length;
  let onlyReady = false, selecting = false, shown = [];
  const sel = new Set();

  v.innerHTML = `${subnav("grading")}
    <p class="stat"><b>${ready}</b> of ${rows.length} students are ready: at least <b>${ctx.school.grading_min_classes}</b> classes and <b>${ctx.school.grading_min_months}</b> months since their last grading. <a href="#/settings">Change</a></p>
    <div class="bar" style="justify-content:space-between"><label style="margin:0"><input type="checkbox" id="g-only">Only show students who are ready</label><span id="sel-slot"></span></div>
    <p class="stat" id="g-selall"></p>
    <div class="list" id="g-list"></div>`;
  function draw() {
    shown = rows.filter(r => !onlyReady || r.g.ready).map(r => r.s);
    document.getElementById("sel-slot").innerHTML = selectToggle(selecting);
    document.getElementById("g-selall").innerHTML = selecting ? `<button type="button" class="linkbtn" id="sel-all">${shown.length && shown.every(x => sel.has(x.id)) ? "Unselect all shown" : `Select all ${shown.length} shown`}</button> · tick everyone who passed, then Record grading` : "";
    bulkBar(selecting ? sel.size : 0, [["grade","Record grading"],["clear","Clear"]], guard(async k => {
      if (k === "clear") { sel.clear(); return draw(); }
      await bulkGrading(students.filter(x => sel.has(x.id)));
    }));
    document.getElementById("g-list").innerHTML = rows.filter(r => !onlyReady || r.g.ready).map(({ s, g }) => {
      const i = belts.indexOf(s.belt), next = i >= 0 && i < belts.length - 1 ? belts[i + 1] : null;
      if (selecting) return `<label class="inv pick ${sel.has(s.id) ? "on" : ""}"><input type="checkbox" data-sel="${s.id}" ${sel.has(s.id) ? "checked" : ""}>
        <span><strong>${esc(fullName(s))}</strong> ${g.ready ? '<span class="tag ok">Ready</span>' : ""}<span class="sub">${esc(beltText(s))}${next ? " → " + esc(next) : ""} · ${g.classes}/${g.needC} classes · ${g.months}/${g.needM} months</span></span></label>`;
      return `<a class="row" href="#/student/${s.id}"><span style="flex:1"><strong>${esc(fullName(s))}</strong> ${g.ready ? '<span class="tag ok">Ready</span>' : ""}
        <span class="sub">${esc(beltText(s))}${next ? " → " + esc(next) : ""} · ${g.classes}/${g.needC} classes · ${g.months}/${g.needM} months</span>
        <span class="meter" aria-hidden="true"><span style="width:${Math.round(g.pct * 100)}%"></span></span></span><span aria-hidden="true">›</span></a>`;
    }).join("") || `<p class="muted">Nobody ready yet.</p>`;
  }
  document.getElementById("g-only").onchange = e => { onlyReady = e.target.checked; draw(); };
  document.getElementById("g-list").onchange = e => { const c = e.target.closest("[data-sel]"); if (!c) return; c.checked ? sel.add(c.dataset.sel) : sel.delete(c.dataset.sel); draw(); };
  v.addEventListener("click", e => {
    if (e.target.closest("#sel-toggle")) { selecting = !selecting; if (!selecting) sel.clear(); draw(); }
    if (e.target.closest("#sel-all")) { const all = shown.every(x => sel.has(x.id)); shown.forEach(x => all ? sel.delete(x.id) : sel.add(x.id)); draw(); }
  });
  draw();
}

/* ---------- leads (enquiries and trials) ---------- */
const leadTag = st => `<span class="tag ${st === "joined" ? "ok" : st === "lost" ? "off" : st === "new" ? "new" : ""}">${esc((LEAD_STATUS.find(x => x[0] === st) || [, st])[1])}</span>`;

async function viewLeads() {
  const v = loading();
  const [leads, classes] = await Promise.all([
    fetchAll(() => sb.from("leads").select("*").order("created_at", { ascending: false }).order("id")),
    q(sb.from("classes").select("name").eq("active", true))
  ]);
  const OPEN = ["new", "booked", "trialled"];
  const FILTERS = [["open","To follow up"], ...LEAD_STATUS, ["all","All"]];
  const counts = Object.fromEntries(LEAD_STATUS.map(([k]) => [k, leads.filter(l => l.status === k).length]));
  counts.open = OPEN.reduce((t, k) => t + counts[k], 0);
  const yearAgo = addDays(todayIso(), -365);
  const recent = leads.filter(l => l.created_at.slice(0, 10) >= yearAgo);
  const joined = recent.filter(l => l.status === "joined").length;
  let filter = "open";

  v.innerHTML = `${subnav("leads")}
    <p class="stat">Last 12 months: <b>${recent.length}</b> enquiries, <b>${joined}</b> joined${recent.length ? ` (<b>${Math.round(joined / recent.length * 100)}%</b>)` : ""}. Trial bookings from your website land here.</p>
    <div class="seg" id="l-seg" role="group" aria-label="Show">${FILTERS.map(([k,l]) => `<button type="button" data-f="${k}">${l}${counts[k] ? ` <b>${counts[k]}</b>` : ""}</button>`).join("")}</div>
    <details class="card"><summary><strong>Add an enquiry</strong></summary>
      <form id="lf" style="margin-top:12px">
        <div class="grid2"><label>Contact name<input name="name" required maxlength="100"></label><label>Who's training (if different)<input name="student_name" maxlength="100" placeholder="e.g. their child"></label></div>
        <div class="grid2"><label>Email<input type="email" name="email"></label><label>Phone<input type="tel" name="phone"></label></div>
        <div class="grid2"><label>Age<input name="student_age" maxlength="20"></label><label>How they found you<select name="source">${SOURCES.map(x => opt(x, x, "Walk-in")).join("")}</select></label></div>
        <div class="grid2"><label>Interested in<select name="interest">${opt("", "Not sure")}${[...new Set(classes.map(c => c.name))].map(n => opt(n, n)).join("")}</select></label><label>Trial date<input type="date" name="trial_date"></label></div>
        <label>Notes<input name="notes" maxlength="500"></label>
        <button class="btn" type="submit">Add enquiry</button></form></details>
    <div class="list" id="l-list"></div>`;
  function draw() {
    document.querySelectorAll("#l-seg button").forEach(b => b.classList.toggle("on", b.dataset.f === filter));
    const rows = leads.filter(l => filter === "all" || (filter === "open" ? OPEN.includes(l.status) : l.status === filter));
    document.getElementById("l-list").innerHTML = rows.map(l => `<a class="row" href="#/lead/${l.id}"><span><strong>${esc(l.student_name || l.name)}</strong> ${leadTag(l.status)}
      <span class="sub">${l.student_name && l.student_name !== l.name ? "Contact: " + esc(l.name) + " · " : ""}${l.student_age ? "Age " + esc(l.student_age) + " · " : ""}${esc(l.source || "")}</span>
      <span class="sub">${l.trial_date ? `Trial ${fmtDate(l.trial_date)}${l.trial_date === todayIso() ? " (today)" : ""}` : `Enquired ${daysAgo(l.created_at) === 0 ? "today" : daysAgo(l.created_at) + " days ago"}`}${l.interest ? " · " + esc(l.interest) : ""}</span></span><span aria-hidden="true">›</span></a>`).join("")
      || `<div class="empty"><h2>Nothing here</h2><p>Share your trial booking link from Settings to collect enquiries automatically.</p></div>`;
  }
  document.getElementById("l-seg").onclick = e => { const b = e.target.closest("[data-f]"); if (b) { filter = b.dataset.f; draw(); } };
  document.getElementById("lf").onsubmit = guard(async e => {
    e.preventDefault(); const f = e.target;
    if (!f.email.value.trim() && !f.phone.value.trim()) { toast("Add an email or phone", true); return; }
    const trial = nullIfEmpty(f.trial_date.value);
    await q(sb.from("leads").insert({ name: f.name.value.trim(), student_name: nullIfEmpty(f.student_name.value), email: nullIfEmpty(f.email.value),
      phone: nullIfEmpty(f.phone.value), student_age: nullIfEmpty(f.student_age.value), source: f.source.value, interest: nullIfEmpty(f.interest.value),
      trial_date: trial, status: trial ? "booked" : "new", notes: nullIfEmpty(f.notes.value) }));
    toast("Enquiry added"); route();
  });
  draw();
}

async function viewLead(id) {
  const v = loading();
  const [l, classes] = await Promise.all([
    q(sb.from("leads").select("*").eq("id", id).maybeSingle()),
    q(sb.from("classes").select("name").eq("active", true))
  ]);
  if (!l) { v.innerHTML = `<div class="empty"><h2>Enquiry not found</h2><a class="btn" href="#/leads">Back</a></div>`; return; }
  const who = l.student_name || l.name, first = firstWord(l.name), school = ctx.school.name;
  const msg = l.status === "trialled"
    ? `Hi ${first}, thanks for coming to try a class at ${school}! We'd love to have ${l.student_name && l.student_name !== l.name ? firstWord(l.student_name) : "you"} join us. Reply here if you have any questions or want to sign up.`
    : `Hi ${first}, thanks for getting in touch with ${school}! ${l.trial_date ? `Just confirming your free trial on ${fmtDate(l.trial_date)}.` : "When would suit you for a free trial class?"} Wear comfortable clothes and bring a water bottle. See you on the mat!`;
  const classNames = [...new Set(classes.map(c => c.name))];
  if (l.interest && !classNames.includes(l.interest)) classNames.unshift(l.interest);
  const sources = SOURCES.includes(l.source) || !l.source ? SOURCES : [l.source, ...SOURCES];

  v.innerHTML = `<a class="link" href="#/leads" style="margin-top:0">‹ Leads</a>
    <h2>${esc(who)} ${leadTag(l.status)}</h2>
    <p class="stat">Enquired ${fmtDate(l.created_at)}${l.source ? " via " + esc(l.source) : ""}</p>
    <div class="actions" style="margin-bottom:14px">
      ${l.status !== "joined" ? (l.student_id ? "" : `<a class="btn" href="#/student/new/${l.id}">Convert to student</a>`) : (l.student_id ? `<a class="btn ghost" href="#/student/${l.student_id}">Open student</a>` : "")}
      ${l.status === "booked" ? `<button class="btn ghost" data-st="trialled">They came to the trial</button>` : ""}
      ${l.status !== "lost" && l.status !== "joined" ? `<button class="btn ghost" data-st="lost">Mark as lost</button>` : ""}</div>
    ${l.email || l.phone ? `<div class="card"><p class="note" style="margin:0 0 8px">Follow up</p><div class="actions">
      ${l.email ? `<a class="btn ghost small" href="${esc(mailHref(l.email, school, msg))}">Email</a>` : ""}
      ${l.phone ? `<a class="btn ghost small" href="${esc(smsHref(l.phone, msg))}">Text</a><a class="btn ghost small" href="tel:${esc(l.phone.replace(/[^\d+]/g, ""))}">Call</a>` : ""}</div></div>` : ""}
    <form id="lf" class="card">
      <div class="grid2"><label>Contact name<input name="name" required maxlength="100" value="${esc(l.name)}"></label><label>Who's training<input name="student_name" maxlength="100" value="${esc(l.student_name)}"></label></div>
      <div class="grid2"><label>Email<input type="email" name="email" value="${esc(l.email)}"></label><label>Phone<input type="tel" name="phone" value="${esc(l.phone)}"></label></div>
      <div class="grid2"><label>Age<input name="student_age" maxlength="20" value="${esc(l.student_age)}"></label><label>Source<select name="source">${sources.map(x => opt(x, x, l.source)).join("")}</select></label></div>
      <div class="grid2"><label>Interested in<select name="interest">${opt("", "Not sure", l.interest)}${classNames.map(n => opt(n, n, l.interest)).join("")}</select></label><label>Trial date<input type="date" name="trial_date" value="${esc(l.trial_date)}"></label></div>
      <label>Status<select name="status">${LEAD_STATUS.map(([k, t]) => opt(k, t, l.status)).join("")}</select></label>
      <label>Notes<textarea name="notes" rows="3">${esc(l.notes)}</textarea></label>
      <div class="actions"><button class="btn" type="submit">Save</button><button class="btn danger" type="button" id="del">Delete</button></div></form>`;

  v.querySelectorAll("[data-st]").forEach(b => b.onclick = guard(async () => {
    await q(sb.from("leads").update({ status: b.dataset.st }).eq("id", id)); toast("Updated"); route();
  }));
  document.getElementById("lf").onsubmit = guard(async e => {
    e.preventDefault(); const f = e.target;
    await q(sb.from("leads").update({ name: f.name.value.trim(), student_name: nullIfEmpty(f.student_name.value), email: nullIfEmpty(f.email.value),
      phone: nullIfEmpty(f.phone.value), student_age: nullIfEmpty(f.student_age.value), source: f.source.value, interest: nullIfEmpty(f.interest.value),
      trial_date: nullIfEmpty(f.trial_date.value), status: f.status.value, notes: nullIfEmpty(f.notes.value) }).eq("id", id));
    toast("Saved"); route();
  });
  document.getElementById("del").onclick = guard(async () => {
    if (!confirm("Delete this enquiry?")) return;
    await q(sb.from("leads").delete().eq("id", id)); toast("Deleted"); location.hash = "#/leads";
  });
}

/* ---------- classes ---------- */
async function viewClasses() {
  const v = loading();
  const classes = await q(sb.from("classes").select("*").eq("active", true));
  classes.sort((a, b) => a.weekday - b.weekday || a.start_time.localeCompare(b.start_time));
  const fields = (c = {}) => `<label>Name<input name="name" required maxlength="80" value="${esc(c.name)}" placeholder="e.g. Kids Karate"></label>
      <label>Day<select name="weekday">${DAYS.map((d, i) => opt(i, d, c.weekday ?? 1)).join("")}</select></label>
      <div class="grid2"><label>Start time<input type="time" name="start_time" required value="${esc((c.start_time || "17:00").slice(0, 5))}"></label>
      <label>Finish time<input type="time" name="end_time" value="${esc((c.end_time || "").slice(0, 5))}"></label></div>`;
  v.innerHTML = `<h2>Weekly classes</h2>
    <div class="list" style="margin-bottom:16px">${classes.map(c => `<details class="row cls"><summary><span><strong>${esc(c.name)}</strong>
        <span class="sub">${DAYS[c.weekday]} ${fmtTime(c.start_time)}${c.end_time ? " – " + fmtTime(c.end_time) + ` (${fmtHours(classLength(c))})` : ` · <span style="color:var(--warn)">add a finish time</span>`}</span></span><span class="muted">Edit</span></summary>
        <form data-edit="${c.id}" style="margin-top:12px">${fields(c)}
          <div class="actions"><button class="btn small" type="submit">Save</button><button class="btn danger small" type="button" data-rm="${c.id}" aria-label="Remove ${esc(c.name)}">Remove class</button></div></form></details>`).join("") || `<p class="muted">No classes yet.</p>`}</div>
    <form id="cf" class="card"><h3 style="margin-top:0">Add a class</h3>${fields({ start_time: "17:00", end_time: "18:00" })}
      <button class="btn" type="submit">Add class</button></form>
    <p class="note">Finish times are used to add up each student's total training time.</p>`;
  const rec = f => {
    const r = { name: f.name.value.trim(), weekday: Number(f.weekday.value), start_time: f.start_time.value, end_time: nullIfEmpty(f.end_time.value) };
    if (r.end_time && r.end_time <= r.start_time) { toast("Finish time must be after the start time", true); return null; }
    return r;
  };
  document.getElementById("cf").onsubmit = guard(async e => {
    e.preventDefault(); const r = rec(e.target); if (!r) return;
    await q(sb.from("classes").insert(r));
    toast("Class added"); route();
  });
  v.querySelectorAll("form[data-edit]").forEach(f => f.onsubmit = guard(async e => {
    e.preventDefault(); const r = rec(f); if (!r) return;
    await q(sb.from("classes").update(r).eq("id", f.dataset.edit));
    toast("Class saved"); route();
  }));
  v.onclick = guard(async e => {
    const b = e.target.closest("[data-rm]"); if (!b) return;
    if (!confirm("Remove this class from the schedule? Past attendance is kept.")) return;
    await q(sb.from("classes").update({ active: false }).eq("id", b.dataset.rm));
    toast("Class removed"); route();
  });
}

/* ---------- payments ---------- */
async function viewPayments() {
  const v = loading();
  const [invs, students, families, plans] = await Promise.all([
    fetchAll(() => sb.from("invoices").select(INV_SEL).order("issued_on", { ascending: false }).order("number", { ascending: false })),
    q(sb.from("students").select("id,first_name,last_name,active,family_id,plan_id,autopay")),
    q(sb.from("families").select("id,name,plan_id,autopay")),
    loadPlans()
  ]);
  const today = todayIso(), monthStart = today.slice(0, 8) + "01";
  const { payers } = billingRun(students, families, plans);
  let filter = "unpaid", term = "", selecting = false, shown = [];
  const sel = new Set();
  const FILTERS = [["unpaid","Unpaid"],["overdue","Overdue"],["unsent","Not emailed"],["paid","Paid"],["all","All"]];
  const match = {
    unpaid: i => !i.paid_on, overdue: i => invStatus(i) === "overdue",
    unsent: i => !i.paid_on && !i.emailed_at, paid: i => !!i.paid_on, all: () => true
  };

  v.innerHTML = `<div class="stat" id="p-stat"></div>
    <div class="seg" id="p-seg" role="group" aria-label="Show">${FILTERS.map(([k,l]) => `<button type="button" data-f="${k}">${l}</button>`).join("")}</div>
    <div class="bar"><input type="search" id="p-q" placeholder="Search name or invoice" aria-label="Search invoices"><span id="sel-slot"></span><a class="btn" href="#/invoice/new">New</a></div>
    <details class="card"><summary><strong>Bill everyone for the month</strong></summary>
      <form id="bulk" style="margin-top:12px">
        <p class="note" style="margin:0 0 12px">One invoice per family, and one per student who isn't in a family. Amounts come from their plans${ctx.school.default_fee != null ? `, or your usual fee of ${money(ctx.school.default_fee)}` : ""}. Families and students on autopay are skipped because Stripe bills them.</p>
        <label>Description<input name="description" required maxlength="100" value="${esc("Membership fee – " + thisMonth())}"></label>
        <label>Due date<input name="due_on" type="date" required value="${addDays(today, 14)}"></label>
        <p class="stat" id="bulk-preview"></p>
        <button class="btn" type="submit">Create invoices</button></form></details>
    <div class="list" id="p-list"></div>`;

  const list = document.getElementById("p-list"), bulk = document.getElementById("bulk");
  function plan() {
    const base = bulk.description.value.trim(), low = base.toLowerCase();
    const has = new Set(invs.filter(i => i.description.toLowerCase().startsWith(low)).map(i => payerOf(i).key));
    const r = { todo: [], autopay: 0, noPrice: [], zero: 0, dup: 0 };
    payers.forEach(p => {
      if (p.autopay) r.autopay++;
      else if (has.has(p.key)) r.dup++;
      else if (p.amount == null) r.noPrice.push(p.name);
      else if (p.amount <= 0) r.zero++;
      else r.todo.push({ ...p, description: p.family_id ? `${base} (${p.names.join(", ")})` : base });
    });
    return r;
  }
  function preview() {
    const r = plan();
    document.getElementById("bulk-preview").innerHTML = `Will create <b>${r.todo.length}</b> invoices totalling <b>${money(sum(r.todo))}</b>.`
      + (r.autopay ? ` ${r.autopay} on autopay skipped.` : "") + (r.dup ? ` ${r.dup} already billed skipped.` : "") + (r.zero ? ` ${r.zero} on free plans skipped.` : "")
      + (r.noPrice.length ? `<br><span style="color:var(--warn)">${r.noPrice.length} have no plan and there's no usual fee set: ${esc(r.noPrice.slice(0, 5).join(", "))}${r.noPrice.length > 5 ? "…" : ""}</span>` : "");
  }
  function draw() {
    const unpaid = invs.filter(i => !i.paid_on);
    const overdue = unpaid.filter(i => invStatus(i) === "overdue");
    const got = invs.filter(i => i.paid_on && i.paid_on >= monthStart);
    document.getElementById("p-stat").innerHTML =
      `Owing <b>${money(sum(unpaid))}</b> (${unpaid.length}) · Overdue <b>${money(sum(overdue))}</b> (${overdue.length}) · Received this month <b>${money(sum(got))}</b>`;
    document.querySelectorAll("#p-seg button").forEach(b => b.classList.toggle("on", b.dataset.f === filter));
    const t = term.toLowerCase();
    const rows = shown = invs.filter(match[filter]).filter(i => { const p = payerOf(i);
      return !t || (p.name + " " + p.sub).toLowerCase().includes(t) || invNo(i).toLowerCase().includes(t) || i.description.toLowerCase().includes(t); });
    document.getElementById("sel-slot").innerHTML = selectToggle(selecting);
    if (selecting) document.getElementById("p-stat").innerHTML += `<br><button type="button" class="linkbtn" id="sel-all">${rows.length && rows.every(x => sel.has(x.id)) ? "Unselect all shown" : `Select all ${rows.length} shown`}</button>`;
    bulkBar(selecting ? sel.size : 0, [["paid","Mark paid"],["due","Change due date"],["remind","Email reminder"],["delete","Delete"],["clear","Clear"]], guard(async k => bulkInvoices(k)));
    if (!invs.length) { list.innerHTML = `<div class="empty"><h2>No invoices yet</h2><p>Create one, or bill everyone at once above.</p><a class="btn" href="#/invoice/new">New invoice</a></div>`; return; }
    list.innerHTML = rows.map(i => {
      const p = payerOf(i);
      const sent = i.emailed_at ? `Emailed ${fmtDate(i.emailed_at)}` : "Not emailed";
      if (selecting) return `<label class="inv pick ${sel.has(i.id) ? "on" : ""}"><input type="checkbox" data-sel="${i.id}" ${sel.has(i.id) ? "checked" : ""}>
        <span style="flex:1"><span class="inv-top"><strong>${esc(p.name)}</strong><strong>${money(i.amount)}</strong></span>
        <span class="sub">${invNo(i)} · ${esc(i.description)}</span><span class="sub">${statusTag(i)}${i.paid_on ? "" : " · " + sent}</span></span></label>`;
      return `<div class="inv"><a href="#/invoice/${i.id}"><span class="inv-top"><strong>${esc(p.name)}</strong><strong>${money(i.amount)}</strong></span>
          <span class="sub">${invNo(i)} · ${esc(i.description)}</span>
          <span class="sub">${statusTag(i)}${i.paid_on ? ` ${fmtDate(i.paid_on)}${i.method ? ", " + esc(i.method) : ""}` : ` · ${sent}`}</span></a>
        ${i.paid_on ? "" : `<div class="actions">
          ${p.email ? `<a class="btn ghost small" href="${esc(invoiceMailto(i, p))}" data-mail="${i.id}">${i.emailed_at ? "Email again" : "Email"}</a>` : `<span class="note">No email on file</span>`}
          <button class="btn ghost small" data-paid="${i.id}">Mark paid</button></div>`}</div>`;
    }).join("") || `<p class="muted">Nothing here.</p>`;
  }
  document.getElementById("p-seg").onclick = e => { const b = e.target.closest("[data-f]"); if (b) { filter = b.dataset.f; draw(); } };
  document.getElementById("p-q").oninput = e => { term = e.target.value; draw(); };
  bulk.description.oninput = preview;
  list.onclick = guard(async e => {
    const m = e.target.closest("[data-mail]");
    if (m) { // the mail app opens; record that it was sent
      const i = invs.find(x => x.id === m.dataset.mail);
      const row = await q(sb.from("invoices").update({ emailed_at: new Date().toISOString() }).eq("id", i.id).select("emailed_at").single());
      i.emailed_at = row.emailed_at; setTimeout(draw, 300); return;
    }
    const pb = e.target.closest("[data-paid]"); if (!pb) return;
    const i = invs.find(x => x.id === pb.dataset.paid);
    const method = prompt(`Mark ${invNo(i)} (${money(i.amount)}) as paid today.\nHow was it paid? (${METHODS.join(", ")})`, METHODS[0]);
    if (method === null) return;
    await q(sb.from("invoices").update({ paid_on: todayIso(), method: nullIfEmpty(method) }).eq("id", i.id));
    i.paid_on = todayIso(); i.method = nullIfEmpty(method); toast("Marked as paid"); draw();
  });
  list.onchange = e => { const c = e.target.closest("[data-sel]"); if (!c) return; c.checked ? sel.add(c.dataset.sel) : sel.delete(c.dataset.sel); draw(); };
  v.addEventListener("click", e => {
    if (e.target.closest("#sel-toggle")) { selecting = !selecting; if (!selecting) sel.clear(); draw(); }
    if (e.target.closest("#sel-all")) { const all = shown.every(x => sel.has(x.id)); shown.forEach(x => all ? sel.delete(x.id) : sel.add(x.id)); draw(); }
  });
  async function bulkInvoices(k) {
    if (k === "clear") { sel.clear(); return draw(); }
    const picked = invs.filter(i => sel.has(i.id)), unpaid = picked.filter(i => !i.paid_on), ids = picked.map(i => i.id);
    const word = n => `${n} invoice${n === 1 ? "" : "s"}`;
    if (k === "paid") {
      if (!unpaid.length) { toast("Those are already paid", true); return; }
      return sheet(`Mark ${word(unpaid.length)} as paid`, `<p class="note" style="margin-top:0">Total ${money(sum(unpaid))}${unpaid.length < picked.length ? `. ${picked.length - unpaid.length} already paid are left as they are.` : ""}</p>
        <div class="grid2"><label>Date paid<input type="date" name="paid_on" required value="${todayIso()}"></label>
        <label>Method<select name="method">${METHODS.map(m => `<option>${m}</option>`).join("")}</select></label></div>`, async f => {
        await q(sb.from("invoices").update({ paid_on: f.paid_on.value, method: f.method.value }).in("id", unpaid.map(i => i.id)));
        toast(`${word(unpaid.length)} marked as paid`); route();
      }, "Mark paid");
    }
    if (k === "due") return sheet(`Change due date for ${word(picked.length)}`, `<label>New due date<input type="date" name="due_on" required value="${addDays(todayIso(), 7)}"></label>`, async f => {
      await q(sb.from("invoices").update({ due_on: f.due_on.value }).in("id", ids));
      toast("Due dates updated"); route();
    });
    if (k === "remind") {
      const emails = [...new Set(unpaid.map(i => payerOf(i).email).filter(Boolean))];
      if (!emails.length) { toast("No emails on file for the unpaid ones selected", true); return; }
      return sheet(`Payment reminder to ${emails.length} ${emails.length === 1 ? "person" : "people"}`, `<p class="note" style="margin-top:0">Opens your mail app with everyone in BCC. For each person's exact amount, use the Email button on their invoice instead.</p>
        <label>Subject<input name="subject" required value="${esc("Payment reminder – " + ctx.school.name)}"></label>
        <label>Message<textarea name="body" rows="7">${esc(`Hi,

This is a friendly reminder that you have an unpaid invoice with ${ctx.school.name}.${ctx.school.payment_details ? `

How to pay:
${ctx.school.payment_details}` : ""}

If you've already paid, thank you, and please ignore this email.

${ctx.school.name}`)}</textarea></label>`, async f => {
        location.href = `mailto:?bcc=${emails.map(encodeURIComponent).join(",")}&subject=${encodeURIComponent(f.subject.value)}&body=${encodeURIComponent(f.body.value.replace(/\n/g, "\r\n"))}`;
      }, "Open in mail app");
    }
    if (k === "delete") {
      if (!confirm(`Delete ${word(picked.length)}? This cannot be undone.`)) return;
      await q(sb.from("invoices").delete().in("id", ids));
      toast(`${word(picked.length)} deleted`); route();
    }
  }
  bulk.onsubmit = guard(async e => {
    e.preventDefault();
    const r = plan();
    if (!r.todo.length) { toast("Nobody to bill", true); return; }
    if (!confirm(`Create ${r.todo.length} invoices totalling ${money(sum(r.todo))}?`)) return;
    await q(sb.from("invoices").insert(r.todo.map(p => ({ student_id: p.student_id, family_id: p.family_id, description: p.description, amount: p.amount, due_on: bulk.due_on.value }))));
    toast(`${r.todo.length} invoices created. Use "Not emailed" to send them.`); route();
  });
  draw(); preview();
}

/* ---------- one invoice ---------- */
async function viewInvoice(id, payerKey) {
  const v = loading(), isNew = !id || id === "new";
  if (isNew) {
    const [students, families, plans] = await Promise.all([
      q(sb.from("students").select("id,first_name,last_name,email,active,family_id,plan_id,autopay").eq("active", true).order("first_name")),
      q(sb.from("families").select("id,name,plan_id,autopay,payer_email").order("name")),
      loadPlans()
    ]);
    if (!students.length) { v.innerHTML = `<div class="empty"><h2>No students yet</h2><a class="btn" href="#/student/new">Add student</a></div>`; return; }
    const { payers, indiv } = billingRun(students, families, plans);
    const famAmt = new Map(payers.filter(p => p.family_id).map(p => [p.family_id, p.amount]));
    v.innerHTML = `<a class="link" href="#/payments" style="margin-top:0">‹ Payments</a><h2>New invoice</h2>
      <form id="nf" class="card">
        <label>Bill to<select name="payer" required>
          ${families.length ? `<optgroup label="Families">${families.map(f => `<option value="f_${f.id}" data-amt="${famAmt.get(f.id) ?? ""}" ${payerKey === "f_" + f.id ? "selected" : ""}>${esc(f.name)}${f.payer_email ? "" : " (no email)"}</option>`).join("")}</optgroup>` : ""}
          <optgroup label="Students">${students.map(s => `<option value="s_${s.id}" data-amt="${indiv(s) ?? ""}" ${payerKey === "s_" + s.id ? "selected" : ""}>${esc(fullName(s))}${s.email ? "" : " (no email)"}</option>`).join("")}</optgroup></select></label>
        <label>Description<input name="description" required maxlength="120" value="${esc("Membership fee – " + thisMonth())}"></label>
        <div class="grid2"><label>Amount<input name="amount" type="number" min="0" step="0.01" required></label>
        <label>Due date<input name="due_on" type="date" required value="${addDays(todayIso(), 14)}"></label></div>
        <label>Note on invoice (optional)<input name="notes" maxlength="200"></label>
        <button class="btn" type="submit">Create invoice</button></form>`;
    const f = document.getElementById("nf");
    const fill = () => { f.amount.value = f.payer.selectedOptions[0]?.dataset.amt || ""; };
    f.payer.onchange = fill; fill();
    f.onsubmit = guard(async e => {
      e.preventDefault();
      const [kind, pid] = [f.payer.value.slice(0, 1), f.payer.value.slice(2)];
      const row = await q(sb.from("invoices").insert({ student_id: kind === "s" ? pid : null, family_id: kind === "f" ? pid : null,
        description: f.description.value.trim(), amount: Number(f.amount.value), due_on: f.due_on.value, notes: nullIfEmpty(f.notes.value) }).select("id").single());
      toast("Invoice created"); location.hash = "#/invoice/" + row.id;
    });
    return;
  }

  const i = await q(sb.from("invoices").select(INV_SEL).eq("id", id).maybeSingle());
  if (!i) { v.innerHTML = `<div class="empty"><h2>Invoice not found</h2><a class="btn" href="#/payments">Back</a></div>`; return; }
  const p = payerOf(i), school = ctx.school;

  v.innerHTML = `<a class="link no-print" href="#/payments" style="margin-top:0">‹ Payments</a>
    <div class="paper">
      <div class="paper-head"><div><h2>${esc(school.name)}</h2><p>Invoice</p></div>
        <div style="text-align:right"><strong>${invNo(i)}</strong><p>Issued ${fmtDate(i.issued_on)}</p><p>Due ${fmtDate(i.due_on)}</p></div></div>
      <p class="paper-label">Bill to</p><p><strong>${esc(p.name)}</strong>${p.sub ? `<br>${esc(p.sub)}` : ""}${p.email ? `<br>${esc(p.email)}` : ""}</p>
      <div class="paper-line"><span>${esc(i.description)}</span><strong>${money(i.amount)}</strong></div>
      <div class="paper-line total"><span>Total</span><strong>${money(i.amount)}</strong></div>
      ${i.notes ? `<p>${esc(i.notes)}</p>` : ""}
      ${i.paid_on ? `<p class="paid-stamp">PAID ${fmtDate(i.paid_on)}</p>`
        : (school.payment_details ? `<p class="paper-label">How to pay</p><p style="white-space:pre-line">${esc(school.payment_details)}</p><p>Reference: <strong>${invNo(i)}</strong></p>` : "")}
    </div>
    <div class="actions no-print" style="margin-bottom:6px">
      ${p.email ? `<a class="btn" id="mail" href="${esc(invoiceMailto(i, p))}">${i.emailed_at ? "Email again" : "Email invoice"}</a>` : `<a class="btn ghost" href="${p.href}">Add an email to send</a>`}
      <button class="btn ghost" id="print">Print / save PDF</button></div>
    <p class="note no-print">${i.emailed_at ? "Last emailed " + fmtDate(i.emailed_at) : "Not emailed yet"}. Emails open in your own mail app, ready to send.${i.stripe_invoice_id ? " Created by Stripe autopay." : ""}</p>
    <div class="no-print">
    <h3>Payment</h3>
    <div class="card">${i.paid_on
      ? `<p style="margin-bottom:12px">Paid on <b>${fmtDate(i.paid_on)}</b>${i.method ? ` by ${esc(i.method)}` : ""}.</p><button class="btn ghost small" id="unpay">Mark as unpaid</button>`
      : `<form id="pf"><div class="grid2"><label>Date paid<input type="date" name="paid_on" required value="${todayIso()}"></label>
          <label>Method<select name="method">${METHODS.map(m => `<option>${m}</option>`).join("")}</select></label></div>
          <button class="btn" type="submit">Record payment</button></form>`}</div>
    <p><a class="link" href="${p.href}">Open ${esc(p.sub || p.name)}</a></p>
    <details class="card"><summary><strong>Edit invoice</strong></summary>
      <form id="ef" style="margin-top:12px">
        <label>Description<input name="description" required maxlength="120" value="${esc(i.description)}"></label>
        <div class="grid2"><label>Amount<input name="amount" type="number" min="0" step="0.01" required value="${i.amount}"></label>
        <label>Due date<input name="due_on" type="date" required value="${i.due_on}"></label></div>
        <label>Note on invoice<input name="notes" maxlength="200" value="${esc(i.notes)}"></label>
        <div class="actions"><button class="btn" type="submit">Save changes</button><button class="btn danger" type="button" id="del">Delete invoice</button></div></form></details>
    </div>`;

  document.getElementById("print").onclick = () => window.print();
  const mail = document.getElementById("mail");
  if (mail) mail.onclick = guard(async () => {
    await q(sb.from("invoices").update({ emailed_at: new Date().toISOString() }).eq("id", id));
    setTimeout(route, 400);
  });
  const pf = document.getElementById("pf");
  if (pf) pf.onsubmit = guard(async e => {
    e.preventDefault();
    await q(sb.from("invoices").update({ paid_on: pf.paid_on.value, method: pf.method.value }).eq("id", id));
    toast("Payment recorded"); route();
  });
  const unpay = document.getElementById("unpay");
  if (unpay) unpay.onclick = guard(async () => {
    await q(sb.from("invoices").update({ paid_on: null, method: null }).eq("id", id));
    toast("Marked as unpaid"); route();
  });
  document.getElementById("ef").onsubmit = guard(async e => {
    e.preventDefault(); const f = e.target;
    await q(sb.from("invoices").update({ description: f.description.value.trim(), amount: Number(f.amount.value),
      due_on: f.due_on.value, notes: nullIfEmpty(f.notes.value) }).eq("id", id));
    toast("Saved"); route();
  });
  document.getElementById("del").onclick = guard(async () => {
    if (!confirm(`Delete ${invNo(i)}? This cannot be undone.`)) return;
    await q(sb.from("invoices").delete().eq("id", id));
    toast("Invoice deleted"); location.hash = "#/payments";
  });
}

/* ---------- settings ---------- */
async function viewSettings() {
  const v = loading(), school = ctx.school;
  const plans = await loadPlans();
  const base = location.origin + location.pathname;
  const signupUrl = `${base}#/signup/${school.id}`, trialUrl = `${base}#/trial/${school.id}`;
  const embed = `<iframe src="${trialUrl}" title="Book a free trial" style="width:100%;height:1100px;border:0"></iframe>`;

  const SECTIONS = [["school", "School"], ["grading", "Grading"], ["invoices", "Invoices"], ["waiver", "Waiver"], ["plans", "Plans"], ["online", "Online forms"], ["backup", "Back up"], ["members", "Members page"], ["subscription", "Subscription"], ["account", "Account"]];
  v.classList.add("wide");
  v.innerHTML = `<h2>Settings</h2><div class="settings-wrap">
    <nav class="toc" id="settings-toc" aria-label="Settings sections">${SECTIONS.map(([k, l]) => `<a href="#set-${k}" data-sec="${k}">${l}</a>`).join("")}</nav>
    <div class="settings-body">
    <form id="sf" class="card"><h3 id="set-school" class="sec" style="margin-top:0">School</h3><label>School name<input name="name" required maxlength="100" value="${esc(school.name)}"></label>
      <label>Belt ranks, one per line, lowest first<textarea name="belts" rows="7">${esc((school.belts || []).join("\n"))}</textarea></label>
      <h3 id="set-grading" class="sec">Grading readiness</h3>
      <div class="grid2"><label>Classes needed since last grading<input name="grading_min_classes" type="number" min="0" required value="${school.grading_min_classes ?? 30}"></label>
      <label>Months needed since last grading<input name="grading_min_months" type="number" min="0" required value="${school.grading_min_months ?? 3}"></label></div>
      <label>Grading fee (optional; offered whenever you record a grading)<input name="grading_fee" type="number" min="0" step="0.01" value="${school.grading_fee ?? ""}" placeholder="e.g. 40"></label>
      <h3 id="set-invoices" class="sec">Invoices</h3>
      <label>Usual fee, for students without a plan<input name="default_fee" type="number" min="0" step="0.01" value="${school.default_fee ?? ""}" placeholder="e.g. 90"></label>
      <label>How to pay (shown on every invoice: bank name, BSB, account, ABN if you have one)<textarea name="payment_details" rows="4" placeholder="Bank transfer to: Your Dojo Name&#10;BSB 000-000  Account 12345678">${esc(school.payment_details)}</textarea></label>
      <h3 id="set-waiver" class="sec">Waiver</h3>
      <label>Shown on the online sign-up form. Have it checked for your situation; this isn't legal advice.<textarea name="waiver_text" rows="8" required>${esc(school.waiver_text)}</textarea></label>
      <button class="btn" type="submit">Save settings</button></form>

    <h3 id="set-plans" class="sec">Plans</h3>
    <div class="card"><p class="note" style="margin:0 0 10px">Give each student or family a plan so invoices fill in the right amount. Add a Stripe payment link to a plan to offer autopay.</p>
      ${plans.map(p => `<details class="plan"><summary><strong>${esc(p.name)}</strong> ${money(p.amount)}${p.per_family ? ' <span class="tag">Whole family</span>' : ""}${p.stripe_link ? ' <span class="tag ok">Autopay</span>' : ""}</summary>
        <form data-plan="${p.id}" style="margin-top:10px">${planFields(p)}<div class="actions"><button class="btn small" type="submit">Save plan</button><button class="btn danger small" type="button" data-rmplan="${p.id}">Remove</button></div></form></details>`).join("") || `<p class="muted">No plans yet.</p>`}
      <details class="plan"><summary><strong>+ Add a plan</strong></summary><form data-plan="new" style="margin-top:10px">${planFields({})}<button class="btn small" type="submit">Add plan</button></form></details></div>

    <h3 id="set-online" class="sec">Online forms</h3>
    <div class="card">
      <p><strong>Sign-up form with waiver</strong></p><p class="note">New members fill in their details and sign. Their student record (and family) is created and shows under People › New sign-ups.</p>
      <div class="actions" style="margin-bottom:16px"><button class="btn ghost small" data-copy="${esc(signupUrl)}">Copy link</button><a class="btn ghost small" href="${esc(signupUrl)}" target="_blank" rel="noopener">Open</a></div>
      <p><strong>Free trial booking form</strong></p><p class="note">Enquiries land in People › Leads. Link to it from your website's "Book a trial" button, or paste the code below into a page.</p>
      <div class="actions"><button class="btn ghost small" data-copy="${esc(trialUrl)}">Copy link</button><a class="btn ghost small" href="${esc(trialUrl)}" target="_blank" rel="noopener">Open</a><button class="btn ghost small" data-copy="${esc(embed)}">Copy embed code</button></div></div>

    <h3 id="set-backup" class="sec">Back up your data</h3>
    <div class="card"><p class="muted" style="margin-bottom:12px">Download spreadsheets you can open in Excel or Google Sheets. Do this regularly.</p>
      <div class="actions"><button class="btn ghost" id="ex-s">Students</button><button class="btn ghost" id="ex-a">Attendance</button><button class="btn ghost" id="ex-p">Payments</button><button class="btn ghost" id="ex-l">Leads</button></div></div>
    <h3 id="set-members" class="sec">Members page for parents</h3>
    <div class="card"><p class="note" style="margin-top:0">Parents sign in at <b>${esc(appUrl())}</b> (tap <b>Parents</b>) with a code sent to their email or mobile. Give a parent access from their family's page (People › Families), or from a student's page if they're not in a family.</p>
      <div class="actions"><button class="btn ghost small" data-copy="${esc(appUrl())}">Copy sign-in link</button><a class="btn ghost small" href="#/members">Preview as a parent</a></div></div>
    <h3 id="set-subscription" class="sec">Subscription</h3>
    <div class="card" id="subcard">${subscriptionSummary(school)}</div>
    <h3 id="set-account" class="sec">Account</h3><p class="note" style="margin-top:0">Signed in as ${esc(ctx.email || "")}</p><button class="btn ghost" id="out">Sign out</button>
    </div></div>`;
  bindSettingsToc();
  const subBtn = document.getElementById("sub-go"), portalBtn = document.getElementById("sub-portal");
  if (subBtn) subBtn.onclick = guard(() => openBilling("checkout"));
  if (portalBtn) portalBtn.onclick = guard(() => openBilling("portal"));

  document.getElementById("sf").onsubmit = guard(async e => {
    e.preventDefault(); const f = e.target;
    const belts = f.belts.value.split("\n").map(b => b.trim()).filter(Boolean);
    if (!belts.length) { toast("Add at least one belt rank", true); return; }
    await q(sb.from("schools").update({ name: f.name.value.trim(), belts,
      grading_min_classes: Number(f.grading_min_classes.value), grading_min_months: Number(f.grading_min_months.value),
      default_fee: f.default_fee.value === "" ? null : Number(f.default_fee.value),
      grading_fee: f.grading_fee.value === "" ? null : Number(f.grading_fee.value),
      payment_details: nullIfEmpty(f.payment_details.value), waiver_text: f.waiver_text.value.trim() }).eq("id", school.id));
    ctx = null; toast("Settings saved"); route();
  });
  v.querySelectorAll("form[data-plan]").forEach(f => f.onsubmit = guard(async e => {
    e.preventDefault();
    const link = f.stripe_link ? nullIfEmpty(f.stripe_link.value) : (plans.find(x => x.id === f.dataset.plan)?.stripe_link ?? null);
    if (link && !/^https:\/\/(buy\.stripe\.com|checkout\.stripe\.com)\//.test(link)) { toast("That doesn't look like a Stripe payment link (https://buy.stripe.com/…)", true); return; }
    const rec = { name: f.pname.value.trim(), amount: Number(f.amount.value), per_family: f.per_family.checked, stripe_link: link };
    if (f.dataset.plan === "new") await q(sb.from("plans").insert(rec));
    else await q(sb.from("plans").update(rec).eq("id", f.dataset.plan));
    toast("Plan saved"); route();
  }));
  v.onclick = guard(async e => {
    const c = e.target.closest("[data-copy]"); if (c) return copy(c.dataset.copy);
    const r = e.target.closest("[data-rmplan]"); if (!r) return;
    if (!confirm("Remove this plan? Students on it keep their history but will use the usual fee until you pick a new plan.")) return;
    await q(sb.from("plans").update({ active: false }).eq("id", r.dataset.rmplan));
    await q(sb.from("students").update({ plan_id: null }).eq("plan_id", r.dataset.rmplan));
    await q(sb.from("families").update({ plan_id: null }).eq("plan_id", r.dataset.rmplan));
    toast("Plan removed"); route();
  });
  document.getElementById("out").onclick = () => sb.auth.signOut();
  document.getElementById("ex-s").onclick = guard(async () => {
    const rows = await fetchAll(() => sb.from("students").select("*, families(name), plans(name)").order("first_name").order("id"));
    download("students.csv", ["first_name","last_name","email","phone","dob","joined","belt","stripes","family","plan","emergency_name","emergency_phone","active","notes"],
      rows.map(r => ({ ...r, family: r.families?.name || "", plan: r.plans?.name || "" })));
  });
  document.getElementById("ex-a").onclick = guard(async () => {
    const rows = await fetchAll(() => sb.from("attendance").select("class_date, students(first_name,last_name), classes(name)").order("class_date", { ascending: false }).order("id"));
    download("attendance.csv", ["date","student","class"], rows.map(r => ({ date: r.class_date, student: r.students ? fullName(r.students) : "", class: r.classes?.name || "" })));
  });
  document.getElementById("ex-p").onclick = guard(async () => {
    const rows = await fetchAll(() => sb.from("invoices").select(INV_SEL).order("issued_on", { ascending: false }).order("number"));
    download("payments.csv", ["invoice","bill_to","email","description","amount","issued","due","status","paid_on","method","emailed"],
      rows.map(i => { const p = payerOf(i); return { invoice: invNo(i), bill_to: p.sub ? `${p.name} (${p.sub})` : p.name, email: p.email || "",
        description: i.description, amount: Number(i.amount).toFixed(2), issued: i.issued_on, due: i.due_on, status: invStatus(i),
        paid_on: i.paid_on || "", method: i.method || "", emailed: i.emailed_at ? i.emailed_at.slice(0, 10) : "" }; }));
  });
  document.getElementById("ex-l").onclick = guard(async () => {
    const rows = await fetchAll(() => sb.from("leads").select("*").order("created_at", { ascending: false }).order("id"));
    download("leads.csv", ["created","name","student_name","student_age","email","phone","source","interest","status","trial_date","notes"],
      rows.map(r => ({ ...r, created: r.created_at.slice(0, 10) })));
  });
}
function planFields(p) {
  return `<div class="grid2"><label>Name<input name="pname" required maxlength="60" value="${esc(p.name)}" placeholder="e.g. Kids 2x week"></label>
    <label>Amount per invoice<input name="amount" type="number" min="0" step="0.01" required value="${p.amount ?? ""}"></label></div>
    <label><input type="checkbox" name="per_family" ${p.per_family ? "checked" : ""}>One price covers the whole family</label>
    ${cfg.MEMBER_AUTOPAY ? `<label>Stripe payment link for autopay (optional)<input name="stripe_link" type="url" value="${esc(p.stripe_link)}" placeholder="https://buy.stripe.com/…"></label>` : ""}`;
}

function download(name, cols, rows) {
  const cell = v => { v = String(v ?? ""); if (/^[=+\-@]/.test(v)) v = "'" + v; return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const csv = [cols.join(","), ...rows.map(r => cols.map(c => cell(r[c])).join(","))].join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
}

/* ---------- public pages (no login) ---------- */
async function publicPage(schoolId, build) {
  root.innerHTML = `<div class="public"><p class="muted">Loading…</p></div>`;
  const { data, error } = await sb.rpc("public_school", { p_school: schoolId });
  const box = root.firstElementChild;
  if (error || !data) { box.innerHTML = `<h1>Form not found</h1><p class="muted">Please check the link with your dojo.</p>`; return; }
  build(box, data);
}
const honeypot = `<div class="hp" aria-hidden="true"><label>Leave this empty<input name="website" tabindex="-1" autocomplete="off"></label></div>`;
const publicError = (box, msg) => {
  const m = box.querySelector(".form-msg"); m.textContent = msg; m.scrollIntoView({ block: "center" });
  box.querySelector("form").addEventListener("input", () => { m.textContent = ""; }, { once: true });
};

function viewTrial(schoolId) {
  return publicPage(schoolId, (box, school) => {
    const classes = school.classes || [];
    box.innerHTML = `<h1>Book a free trial</h1><p class="muted" style="margin-bottom:18px">${esc(school.name)}</p>
      <form id="tf">
        <div class="grid2"><label>Your name<input name="name" required maxlength="100" autocomplete="name"></label>
        <label>Who's training? (if not you)<input name="student_name" maxlength="100" placeholder="e.g. your child's name"></label></div>
        <div class="grid2"><label>Email<input type="email" name="email" maxlength="200" autocomplete="email"></label>
        <label>Phone<input type="tel" name="phone" maxlength="40" autocomplete="tel"></label></div>
        <div class="grid2"><label>Their age<input name="student_age" maxlength="20" inputmode="numeric"></label>
        <label>Class you're interested in<select name="interest">${opt("", "Not sure yet")}${classes.map(c => { const t = `${c.name} – ${DAYS[c.weekday]} ${fmtTime(c.start_time)}`; return opt(t, t); }).join("")}</select></label></div>
        <div class="grid2"><label>Preferred trial date<input type="date" name="trial_date" min="${todayIso()}"></label>
        <label>How did you hear about us?<select name="source">${opt("", "Choose…")}${SOURCES.filter(s => s !== "Walk-in" && s !== "Phone").map(s => opt(s, s)).join("")}</select></label></div>
        <label>Anything we should know? (optional)<textarea name="notes" rows="3" maxlength="1000"></textarea></label>
        ${honeypot}
        <p class="form-msg"></p>
        <button class="btn" type="submit">Book my free trial</button></form>`;
    const f = document.getElementById("tf");
    f.onsubmit = async e => {
      e.preventDefault();
      if (!f.email.value.trim() && !f.phone.value.trim()) return publicError(box, "Please give us an email or phone number so we can confirm.");
      const btn = f.querySelector("button[type=submit]"); btn.disabled = true; btn.textContent = "Sending…";
      const p = Object.fromEntries(new FormData(f));
      if (p.source === "") p.source = "Website";
      const { error } = await sb.rpc("submit_lead", { p_school: schoolId, p });
      if (error) { btn.disabled = false; btn.textContent = "Book my free trial"; return publicError(box, error.message); }
      box.innerHTML = `<h1>Thanks, you're booked in!</h1><p class="muted">${esc(school.name)} will be in touch to confirm your trial. Wear comfortable clothes and bring a water bottle.</p>`;
      window.scrollTo(0, 0);
    };
  });
}

function viewSignup(schoolId) {
  return publicPage(schoolId, (box, school) => {
    const plans = school.plans || [];
    const personRow = n => `<div class="person card" data-n="${n}"><div class="grid2"><label>First name<input name="first_name" required maxlength="60"></label>
      <label>Last name<input name="last_name" maxlength="60"></label></div>
      <div class="grid2"><label>Date of birth<input type="date" name="dob" max="${todayIso()}"></label>${n ? `<div style="align-self:end;margin-bottom:12px"><button type="button" class="btn ghost small rm-person">Remove</button></div>` : ""}</div></div>`;
    box.innerHTML = `<h1>Join ${esc(school.name)}</h1><p class="muted" style="margin-bottom:18px">Takes about 3 minutes. Parents: you can sign up all your children at once.</p>
      <form id="jf" novalidate>
        <h3>Who's training?</h3>
        <label><input type="checkbox" name="self">I'm an adult signing up myself only</label>
        <div id="people">${personRow(0)}</div>
        <button type="button" class="btn ghost small" id="add-person">+ Add another person</button>
        <h3 id="payer-h">Parent or guardian</h3>
        <label>Full name<input name="payer_name" required maxlength="100" autocomplete="name"></label>
        <div class="grid2"><label>Email<input type="email" name="email" required maxlength="200" autocomplete="email"></label>
        <label>Mobile<input type="tel" name="phone" maxlength="40" autocomplete="tel"></label></div>
        <h3>Emergency contact</h3>
        <div class="grid2"><label>Name<input name="emergency_name" maxlength="100"></label><label>Phone<input type="tel" name="emergency_phone" maxlength="40"></label></div>
        <label>Injuries or medical conditions we should know about<textarea name="medical" rows="3" maxlength="1000"></textarea></label>
        ${plans.length ? `<label>Membership plan<select name="plan_id">${opt("", "Not sure yet")}${plans.map(p => opt(p.id, planLabel(p))).join("")}</select></label>` : ""}
        <h3>Waiver</h3>
        <div class="waiver">${esc(school.waiver_text)}</div>
        <p class="note">Sign with your finger or mouse</p>
        <canvas id="sig" class="sigpad" aria-label="Signature box"></canvas>
        <button type="button" class="btn ghost small" id="sig-clear">Clear signature</button>
        <label style="margin-top:12px">Type your full name<input name="signed_name" required maxlength="100"></label>
        <label><input type="checkbox" name="agree">I have read and agree to the waiver above</label>
        ${honeypot}
        <p class="form-msg"></p>
        <button class="btn" type="submit">Sign up</button></form>`;
    const f = document.getElementById("jf"), people = document.getElementById("people");
    const pad = sigPad(document.getElementById("sig"));
    let n = 1;
    const sync = () => {
      const self = f.self.checked;
      document.getElementById("payer-h").textContent = self ? "Your details" : "Parent or guardian";
      document.getElementById("add-person").hidden = self;
      if (self) people.querySelectorAll(".person:not(:first-child)").forEach(p => p.remove());
    };
    f.self.onchange = sync;
    document.getElementById("add-person").onclick = () => {
      if (people.children.length >= 6) return;
      people.insertAdjacentHTML("beforeend", personRow(n++));
    };
    people.onclick = e => { const b = e.target.closest(".rm-person"); if (b) b.closest(".person").remove(); };
    document.getElementById("sig-clear").onclick = () => pad.clear();
    f.onsubmit = async e => {
      e.preventDefault();
      const rows = [...people.querySelectorAll(".person")].map(p => ({
        first_name: p.querySelector("[name=first_name]").value.trim(), last_name: p.querySelector("[name=last_name]").value.trim(), dob: p.querySelector("[name=dob]").value }));
      if (rows.some(r => !r.first_name)) return publicError(box, "Please enter a first name for everyone training.");
      if (!f.payer_name.value.trim()) return publicError(box, "Please enter your full name.");
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.value.trim())) return publicError(box, "Please enter a valid email address.");
      if (!pad.has()) return publicError(box, "Please sign in the signature box.");
      if (!f.signed_name.value.trim()) return publicError(box, "Please type your full name under your signature.");
      if (!f.agree.checked) return publicError(box, "Please tick the box to agree to the waiver.");
      const btn = f.querySelector("button[type=submit]"); btn.disabled = true; btn.textContent = "Sending…";
      const p = {
        people: rows, self: f.self.checked, payer_name: f.payer_name.value, email: f.email.value, phone: f.phone.value,
        emergency_name: f.emergency_name.value, emergency_phone: f.emergency_phone.value, medical: f.medical.value,
        plan_id: f.plan_id ? f.plan_id.value : "", signed_name: f.signed_name.value, agree: true, signature: pad.data(), website: f.website.value
      };
      const { error } = await sb.rpc("submit_signup", { p_school: schoolId, p });
      if (error) { btn.disabled = false; btn.textContent = "Sign up"; return publicError(box, error.message); }
      box.innerHTML = `<h1>Welcome to ${esc(school.name)}!</h1><p class="muted">You're signed up. We'll be in touch with anything else we need. See you on the mat!</p>`;
      window.scrollTo(0, 0);
    };
  });
}

// Simple finger/mouse signature box.
function sigPad(canvas) {
  const c = canvas.getContext("2d");
  let drawing = false, has = false, last = null;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const r = canvas.getBoundingClientRect();
  canvas.width = Math.round(r.width * ratio); canvas.height = Math.round(r.height * ratio);
  c.scale(ratio, ratio); c.lineWidth = 2.5; c.lineCap = "round"; c.lineJoin = "round"; c.strokeStyle = "#111";
  const pos = e => { const b = canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  canvas.onpointerdown = e => { drawing = true; last = pos(e); canvas.setPointerCapture(e.pointerId); };
  canvas.onpointermove = e => {
    if (!drawing) return;
    const p = pos(e); c.beginPath(); c.moveTo(last[0], last[1]); c.lineTo(p[0], p[1]); c.stroke(); last = p; has = true;
  };
  canvas.onpointerup = canvas.onpointercancel = () => { drawing = false; };
  return { clear() { c.clearRect(0, 0, canvas.width, canvas.height); has = false; }, has: () => has, data: () => canvas.toDataURL("image/png") };
}

init();
})();
