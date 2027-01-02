(() => {
"use strict";

const cfg = window.APP_CONFIG || {};
// ---------- light or dark colours: light unless the person picks otherwise ----------
const themePref = () => { try { return localStorage.getItem("kc-theme") || "light"; } catch { return "light"; } };
function applyTheme(pref = themePref()) {
  let dark = pref === "dark";
  if (pref === "auto") { try { dark = matchMedia("(prefers-color-scheme: dark)").matches; } catch { dark = false; } }
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  const m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = dark ? "#14161c" : "#ffffff";
}
function setTheme(pref) { try { localStorage.setItem("kc-theme", pref); } catch { /* ignore */ } applyTheme(pref); }
applyTheme();
try { matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { if (themePref() === "auto") applyTheme(); }); } catch { /* ignore */ }
const themePicker = () => `<div class="theme-pick" role="radiogroup" aria-label="Colours">${[["light", "Light"], ["dark", "Dark"], ["auto", "Match my phone"]].map(([k, l]) =>
  `<label><input type="radio" name="kc-theme" value="${k}" ${themePref() === k ? "checked" : ""}><span>${l}</span></label>`).join("")}</div>`;
document.addEventListener("change", e => { if (e.target.name === "kc-theme") setTheme(e.target.value); });
// ---------- club types: the words the app uses, and sensible examples ----------
const CLUB_TYPES = {
  dojo:    { label: "Dojo (karate, judo, aikido…)", word: "dojo", title: "Sensei", style: "karate", sample: "Kids Karate", drill: "Front kick and block combination" },
  dojang:  { label: "Dojang (taekwondo, hapkido…)", word: "dojang", title: "Master", style: "taekwondo", sample: "Kids Taekwondo", drill: "Turning kick and pattern" },
  academy: { label: "Academy (Brazilian jiu-jitsu, MMA…)", word: "academy", title: "Coach", style: "bjj", sample: "Kids BJJ", drill: "Guard pass drill" },
  gym:     { label: "Gym (Muay Thai, boxing, kickboxing…)", word: "gym", title: "Coach", style: "muaythai", sample: "Kids Muay Thai", drill: "Jab, cross, hook combination" },
  kwoon:   { label: "Kwoon (kung fu, wing chun…)", word: "kwoon", title: "Sifu", style: "kungfu", sample: "Kids Kung Fu", drill: "First form" },
  club:    { label: "Club (any other martial art)", word: "club", title: "Coach", style: "custom", sample: "Kids class", drill: "A technique you're practising" }
};
let parentClub = "dojo";
function clubType() { let t = null; try { t = ctx?.school?.club_type; } catch { /* not ready yet */ } return CLUB_TYPES[t] || CLUB_TYPES[parentClub] || CLUB_TYPES.dojo; }
function clubWord() { return clubType().word; }
function ClubWord() { return clubWord()[0].toUpperCase() + clubWord().slice(1); }
function egInstructor() { return `${clubType().title} John Smith`; }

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
const beltText = (s, sc = s?.school || ctx?.school) => (s.belt ? rankLabel(s.belt, s, sc) : "No belt") + (s.stripes ? ` (${s.stripes} stripe${s.stripes > 1 ? "s" : ""})` : "");
// "Loading…", and after a couple of seconds (or straight away on the first visit) a note that the first time can be slow.
let firstLoad = true;
try { firstLoad = !sessionStorage.getItem("kc-warm"); sessionStorage.setItem("kc-warm", "1"); } catch { /* ignore */ }
const slowNote = "The first time you open a page it can take a few seconds while everything loads. Thanks for waiting.";
const loading = () => {
  view().innerHTML = `<div class="loading" role="status"><span class="spinner" aria-hidden="true"></span><span>Loading…</span><p class="note slow-note" ${firstLoad ? "" : "hidden"}>${slowNote}</p></div>`;
  const el = view().querySelector(".slow-note");
  setTimeout(() => { if (el && el.isConnected) el.hidden = false; }, 2500);
  firstLoad = false;
  return view();
};
const opt = (value, label, sel) => `<option value="${esc(value)}" ${String(value) === String(sel ?? "") ? "selected" : ""}>${esc(label)}</option>`;
const SUPPORT = cfg.SUPPORT_EMAIL || "kyusupport@gmail.com";
const isOwner = () => !!ctx && ctx.role !== "instructor";
// Membership holds (injury, holidays): billing skips them and they're left out of "missing students".
const onHold = (s, d = todayIso()) => !!s && !!s.hold_until && s.hold_until >= d && (!s.hold_from || s.hold_from <= d);
const holdTag = s => onHold(s) ? ` <span class="tag off">On hold until ${fmtDate(s.hold_until)}</span>`
  : (s && s.hold_from && s.hold_until && s.hold_from > todayIso() ? ` <span class="tag">Hold from ${fmtDate(s.hold_from)}</span>` : "");
const nextBelt = (belt, belts) => { const i = (belts || []).indexOf(belt); return i >= 0 && i < belts.length - 1 ? belts[i + 1] : null; };
const maxStripes = () => ctx?.school?.max_stripes ?? 4;
const stripeOpts = sel => Array.from({ length: Math.max(maxStripes(), Number(sel) || 0) + 1 }, (_, n) => `<option ${n === (Number(sel) || 0) ? "selected" : ""}>${n}</option>`).join("");

/* ---------- help: a short line under each feature, and a ? button that explains how to use it ---------- */
const HELP = {
  allowance: ["Classes allowed", `<p>Limit how many classes a student can come to, for plans like "1 class a week" or a 10-class pass.</p>
    <ul><li><b>On a plan:</b> Settings › Membership plans › open a plan › Classes allowed (e.g. 1 a week, 10 a school term).</li>
    <li><b>Just for one student:</b> on their page under Classes allowed, e.g. 5 classes between the start and end of Term 1 2027. This wins over their plan.</li></ul>
    <p>Check-in shows what's left (e.g. <b>0/1 left this week</b>), counting every class they've been checked in to in that period. You can still check someone in when they've used them all: they'll show as over.</p>`],
  ranks: ["Belt ranks", `<p>List your grades from lowest to highest. Each grade has:</p>
    <ul><li>a <b>grade name</b>, e.g. 10th Kyu (used in gradings and the syllabus)</li><li>a <b>belt name</b> students and parents see, e.g. Orange, or White & orange</li>
    <li>its <b>colours</b>: one colour, or two (half and half, or a stripe down the middle)</li><li><b>stripes</b> that are part of the belt, e.g. a black stripe for level 2, in any colour</li></ul>
    <p>Turn on <b>separate kids ranks</b> to give children their own grades. Each student uses the kids ranks until the age you set, then the adult ranks. You can also choose for one student on their page.</p>
    <p>Stripes awarded between gradings are drawn in the colour you choose here.</p>`],
  certdesign: ["Certificates", `<p>Use the <b>standard design</b>, or upload your own certificate (a PDF, JPG or PNG, e.g. exported from Canva or Word, or scanned) with blank spaces for the name and grade.</p><p><b>Text boxes</b>: tap <b>+ Add text box</b> to put your own wording anywhere, on either design. Drag it into place on the preview, and choose its size, colour, font and bold or italic. Write {first}, {name}, {grade}, {belt}, {date}, {year}, {dojo} or {instructor} and it fills in for each student.</p>
    <p>For your own design, drag each field (Name, Grade, Date…) to where it should print, and set its size. Choose how it's signed: a line to sign by hand, a signature you draw on screen, a typed name, or no signature, with the instructor's name and rank underneath.</p>
    <p>Certificates fill in each student's name, grade and date by themselves. Download them as pictures, or print them (choose "Save as PDF" to email them).</p>`],

  home: ["Home", `<p>Home shows what needs your attention today: the next class, students who've gone quiet, birthdays and milestones, and your announcements.</p><p>Tap any <b>?</b> button in the app for a quick explanation of that feature.</p>`],
  missing: ["Missing students", `<p>Students who haven't trained for <b>14 days or more</b>. People usually drift away quietly before they quit, and a friendly message brings many of them back.</p>
    <ol><li>Tap <b>Email</b> to send a "we miss you" message. You can change the words before it sends.</li><li>Tap <b>Text</b> to open your phone's messages with the text already written.</li>
    <li><b>Email everyone</b> sends one message to each person on the list who hasn't been messaged in the last week.</li></ol>
    <p>Students on hold aren't listed. After you message someone it shows "Messaged 3 days ago" so you don't double up.</p>`],
  celebrate: ["Birthdays and milestones", `<p>Birthdays in the next 7 days, and students who've just reached (or are about to reach) a milestone like their 50th or 100th class.</p>
    <p>Tap <b>Send wishes</b> or <b>Congratulate</b> to email them or their parent. Milestones also pop up on the Check-in screen when they arrive, and parents see them on the members page.</p>`],
  announce: ["Announcements", `<p>Tell everyone about closures, gradings, holiday timetables or events.</p>
    <ol><li>Tap <b>New announcement</b> and write a short title and message.</li><li>Choose <b>Everyone</b>, or <b>one class</b> (students who've come to that class in the last 8 weeks).</li>
    <li>Pick how long it shows on the parents' members page, and tick <b>Also email it</b> to send it now.</li></ol><p>Delete it any time to take it down.</p>`],
  reports: ["Reports", `<p>A one-page summary of how your dojo is going, month by month.</p><ul>
    <li><b>Active members</b>: students on your books at the end of the month.</li><li><b>New</b> and <b>Left</b>: students who joined, and who were archived.</li>
    <li><b>Classes per week</b>: on average, how often each student who trained that month came.</li><li><b>Collected</b>: payments marked as paid that month. <b>Owing</b> is everything not paid yet.</li></ul>
    <p>Pick a month at the top. Tap <b>Print or save as PDF</b> for a copy to keep.</p>`],
  kiosk: ["Self check-in", `<p>Two ways for students to check themselves in, so you don't have to tap names:</p>
    <p><b>Tablet at the door.</b> On a tablet signed in to KyuConnect, tap <b>Self check-in mode</b>. Students find their name and tap it. To stop kids wandering into the rest of the app, set a 4-digit PIN; you'll need it to leave.</p>
    <p><b>QR code poster.</b> In Settings › Self check-in, print the poster. Parents (or adult students) scan it with their phone, sign in to the members page and tap <b>Check in</b>. It works from 45 minutes before class until 15 minutes after it finishes.</p>`],
  syllabus: ["Syllabus", `<p>Your syllabus is what a student must know before they can grade to each belt: forms or patterns, techniques, sparring, terminology and so on.</p>
    <ol><li>Pick a belt, then add items. Paste several at once, one per line. Start a line with a category and a colon to group it, e.g. <i>Forms: First form</i>.</li>
    <li>To tick items off, tap an item and tick the students who've passed it, or open a student's page and tick items there.</li></ol>
    <p>Students see the syllabus for their <b>next</b> belt. Parents see their progress on the members page. In Settings › Grading you can make a finished syllabus part of "Ready for grading".</p>`],
  beltcheck: ["Belt check", `<p>Every active student, grouped by the belt they're on. Students on a belt that isn't in your list (often after an import) show at the top.</p>
    <ol><li>Tick the students on the wrong belt. <b>Tick all</b> ticks a whole group.</li><li>Tap <b>Move to a belt</b>, pick the belt and stripes, then <b>Move</b>.</li></ol>
    <p>This only fixes their belt. Add the date they last graded if you know it: it's saved as a grading so grading readiness counts from then.</p>`],
  stripes: ["Stripes", `<p>Stripes (or tips) are small steps between belts, great for keeping kids motivated between gradings.</p>
    <p>Tap <b>+1 stripe</b> on a student's page, or select several students in People and use <b>Record grading › Add one stripe</b>. Set the most stripes a belt can have in Settings › Grading (0 turns stripes off). Recording a new belt resets stripes.</p>`],
  readiness: ["Grading readiness", `<p>Shows how close each student is to their next grading, using your rules in Settings › Grading: classes attended and months since their last grading${""}, plus the syllabus if you've switched that on.</p>
    <p>Tap <b>Select</b>, tick everyone who passed, then <b>Record grading</b>. For a whole grading event with invitations, fees and certificates, use <b>Grading days</b>.</p>`],
  gradingdays: ["Grading days", `<p>Run a whole grading in one place.</p><ol><li><b>New grading day</b>: set the date, fee and the name to print on certificates.</li>
    <li><b>Add students</b>: those who are ready are ticked for you.</li><li><b>Email invitations</b> and <b>invoice the fee</b> (owners only) in one tap each.</li>
    <li>On the day, mark each student <b>Pass</b>, <b>Fail</b> or <b>Absent</b> and tap <b>Save results</b>. Belts update automatically.</li><li><b>Print certificates</b> for everyone who passed.</li></ol>`],
  certificates: ["Certificates", `<p>Certificates are made for every student marked <b>Pass</b>. Tap <b>Print</b> and choose your printer, or "Save as PDF" to email them. Each certificate prints on its own landscape A4 page.</p>
    <p>The name under the signature line comes from the grading day's "Signed by" field. You can also print a single certificate from any grading in a student's history.</p>`],
  hold: ["Membership holds", `<p>Pause a membership for an injury, holidays or a break. While someone is on hold:</p><ul><li>automatic billing and "Create invoices" skip them</li><li>they don't show as a missing student</li><li>they can still be checked in if they come</li></ul>
    <p>Set the dates and a reason. The hold ends by itself on the last day, or tap <b>End hold</b>. To hold several students at once, use <b>Select › Hold</b> in People.</p>`],
  staff: ["Staff logins", `<p>Give instructors their own login instead of sharing yours.</p><ol><li>Type their email and tap <b>Invite</b>.</li><li>Tap <b>Send invite</b> to email them the steps.</li>
    <li>They open the link, create a password with that same email, and they're in.</li></ol>
    <p><b>Instructors</b> can check people in, manage students, classes, gradings, the syllabus and announcements. They can't see payments, reports or change settings. <b>Owners</b> can do everything.</p>`],
  xero: ["Xero export", `<p>Download your invoices as a file Xero can import, so your bookkeeper doesn't retype them.</p>
    <ol><li>Choose the dates, whether you're registered for GST, and your sales account code (usually 200).</li><li>Tap <b>Invoices for Xero</b>.</li>
    <li>In Xero, go to <b>Sales › Invoices › Import</b> and upload the file.</li></ol>
    <p>Payments are matched in Xero when they show up from your bank. KyuConnect puts the invoice number in each invoice's reference to make that easy. <b>Payments received</b> gives your bookkeeper a list to check against.</p>`],
  payboard: ["Who's paid", `<p>Pick a billing period (a month, a term, or the weeks or classes you billed) to see every active student as Paid, Not paid, Overdue or Not invoiced.</p>
    <p>Tap <b>Not invoiced</b> then <b>Invoice these</b> to bill anyone you missed, or <b>Not paid</b> then <b>Email a reminder</b>.</p>`],
  bill: ["Create invoices", `<ol><li>Choose what you're billing for: a <b>month</b>, a <b>school term</b> (NSW or QLD), a number of <b>weeks</b>, or a number of <b>classes</b>. Holidays can be skipped.</li>
    <li>Type the amount, or use each student's plan. You can change anyone's amount in the list.</li><li>Untick anyone you don't want to bill. People already invoiced for this period, on autopay or on hold are unticked for you.</li>
    <li>Tap <b>Create and email</b>, or create them now and email later.</li></ol>`],
  automation: ["Automatic billing", `<p>KyuConnect can make invoices for you each month or before each school term.</p><ul><li><b>Drafts</b>: invoices are prepared and wait in Payments for you to check and send.</li>
    <li><b>Fully automatic</b>: they're created and emailed with no action from you.</li></ul><p>Amounts come from each student's plan (or your usual fee), one invoice per family. Students on hold are skipped.</p>`],
  paymethods: ["Payment methods", `<p>Tick every way members can pay you. These print on invoices, go in invoice emails and appear on the parents' members page.</p>
    <p>For card payments, paste a payment link from Square, PayPal, Stripe or your bank. If it can include the amount, type <b>{amount}</b> where it goes.</p>`],
  library: ["Library", `<p>Put your syllabus, grading information, forms and videos where parents can find them.</p><ol>
    <li><b>Upload files</b>: photos, videos, PDFs or Word documents. Pick a category and, if it's for one grading, the belt.</li>
    <li><b>Add a video link</b>: for long videos, upload to YouTube as "Unlisted" and paste the link. It plays inside the app.</li>
    <li>Untick <b>Parents can see this</b> for staff-only files.</li></ol>
    <p>On the members page, parents see everything for their child's next belt first. Files are private: only your dojo's families and staff can open them.</p>`],
  messages: ["Messages", `<p><b>Private messages:</b> parents tap <b>Messages</b> on the members page to ask the dojo a question. You reply here, and they get an email (at most one every 30 minutes, so a back-and-forth isn't a flood).</p>
    <p><b>Dojo chat:</b> one group conversation for all your families. Choose in Settings › Members page: <b>Off</b>, <b>Only staff can post</b> (like a noticeboard parents can read), or <b>Everyone can chat</b>. You can remove any message.</p>
    <p>New messages show on Home. Parents aren't emailed for dojo chat posts, so use announcements for anything important.</p>`],
  docs: ["Documents", `<p>Keep files on a student's record: a scanned paper membership form, a medical clearance, a doctor's letter.</p>
    <p>Their parents can see these on the members page, and can add their own (for example a filled-in form). Files are private to your dojo and that family.</p>`],
  notify: ["Notifications", `<p>Parents are emailed for:</p><ul><li><b>Invoices and payment reminders</b> (always)</li><li><b>Announcements</b> you choose to email</li>
    <li><b>Replies</b> to their messages</li><li><b>Progress</b>: grading invitations and results, milestones and birthday wishes</li></ul>
    <p>Parents can turn off announcements, messages or progress emails on the members page (Me › Notifications). Everything still shows in the app.</p>`],
  import: ["Import from another app", `<ol><li>Export your members from your old app (we show you where for Gymdesk, Spark, Kicksite and others). CSV and Excel both work, or paste rows from a spreadsheet.</li>
    <li>Check the columns we matched, then match your old ranks to your belts.</li><li>Check the preview: duplicates are skipped, former members are archived, leads go to People › Leads.</li>
    <li>Import, then email parents their login steps in one tap. Bring attendance history across too, so grading readiness is right from day one.</li></ol>
    <p>Made a mistake? <b>Undo</b> removes everything that import added (for two weeks).</p>
    <p><b>Free setup:</b> rather we did it? Tap <b>Ask for free setup</b>, send us your export, and invite <b>${SUPPORT}</b> as an Owner in Settings › Staff logins. We'll import everything, then remove ourselves.</p>`],
  account: ["Your login", `<p><b>Change email</b>: we send a confirmation link to the new address. Your login changes once you tap it.</p><p><b>Change password</b>: at least 8 characters. You stay signed in on this device.</p>`]
};
const helpBtn = k => HELP[k] ? `<button type="button" class="help" data-help="${k}" aria-label="How to use ${esc(HELP[k][0])}">?</button>` : "";
const desc = t => `<p class="desc">${t}</p>`;
// Heading with a help button and a one-line description underneath.
const head = (tag, title, key, line, id = "") => `<${tag} class="hrow"${id ? ` id="${id}"` : ""}><span>${title}</span>${helpBtn(key)}</${tag}>${line ? desc(line) : ""}`;
function infoSheet(title, html) {
  const wrap = document.createElement("div");
  wrap.className = "sheet-wrap";
  wrap.innerHTML = `<div class="sheet helpsheet" role="dialog" aria-modal="true" aria-label="${esc(title)}"><h2>${esc(title)}</h2>${html}
    <p class="note" style="margin-top:14px">Still stuck? <a href="${esc(mailHref(SUPPORT, `${APP} help: ${title}`, ""))}">Email support</a></p>
    <div class="actions" style="margin-top:14px"><button class="btn" type="button" data-close>Got it</button></div></div>`;
  document.body.appendChild(wrap);
  const close = () => wrap.remove();
  wrap.addEventListener("click", e => { if (e.target === wrap || e.target.closest("[data-close]")) close(); });
  wrap.addEventListener("keydown", e => { if (e.key === "Escape") close(); });
  setTimeout(() => wrap.querySelector("[data-close]").focus(), 50);
}
document.addEventListener("click", e => {
  const b = e.target.closest("[data-help]"); if (!b) return;
  e.preventDefault(); e.stopPropagation();
  const [t, h] = HELP[b.dataset.help]; infoSheet(t, h);
}, true);

function toast(msg, bad) {
  const t = document.createElement("div");
  t.className = "toast" + (bad ? " bad" : "");
  t.setAttribute("role", "status");
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), Math.max(3500, String(msg).length * 80));   // longer messages stay up longer
}
// Runs a Supabase query, shows errors, returns the data.
async function q(promise) {
  const { data, error } = await promise;
  if (error) { if (!String(error.message).includes("PLAN_LIMIT")) toast(error.message, true); throw error; }
  return data;
}
// Runs a handler, shows errors as a message, and if it takes a moment the button that was pressed says "Loading…".
const guard = fn => async (...a) => {
  const ev = a[0] instanceof Event ? a[0] : null;
  const btn = ev && (ev.submitter || (ev.type === "click" ? ev.target?.closest?.("button, a.btn") : null) || (ev.type === "submit" ? ev.target?.querySelector?.("[type=submit]") : null));
  let busy = null, slow = null;
  if (btn && !btn.dataset.busy) busy = setTimeout(() => { if (!btn.isConnected) return; btn.dataset.busy = btn.innerHTML; btn.classList.add("is-busy"); btn.setAttribute("aria-busy", "true");
    btn.innerHTML = `<span class="spinner sm" aria-hidden="true"></span>Loading…`; slow = setTimeout(() => { if (btn.isConnected && btn.dataset.busy) btn.title = slowNote; }, 3000); }, 300);
  try { await fn(...a); } catch (e) {
  console.error(e); const m = e && e.message ? e.message : String(e);
  if (m.includes("PLAN_LIMIT")) return planLimitSheet(m.replace(/^.*PLAN_LIMIT:\s*/, ""));
  if (!(e && e.message && document.querySelector(".toast.bad"))) toast("Error: " + m, true); }
  finally { clearTimeout(busy); clearTimeout(slow); if (btn && btn.dataset.busy != null && btn.isConnected) { btn.innerHTML = btn.dataset.busy; delete btn.dataset.busy; btn.classList.remove("is-busy"); btn.removeAttribute("aria-busy"); btn.removeAttribute("title"); } } };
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

// How this ${clubWord()} accepts payment (Settings › Payment methods), as lines of text plus an optional "Pay online" link.
function payLines(school, inv) {
  const m = school.payment_methods || {}, out = [];
  let link = null;
  if (m.payid?.on) out.push(`PayID: ${m.payid.id || ""}${m.payid.name ? " (" + m.payid.name + ")" : ""}`);
  if (m.bank?.on) out.push(`Bank transfer: ${[m.bank.name, m.bank.bsb && "BSB " + m.bank.bsb, m.bank.account && "Account " + m.bank.account].filter(Boolean).join(", ")}`);
  if (m.card?.on) out.push(`Card or EFTPOS at the ${clubWord()}`);
  if (m.cash?.on) out.push(`Cash at the ${clubWord()}`);
  if (m.link?.on && /^https:\/\//.test(m.link.url || "")) {
    link = String(m.link.url).replace(/\{amount\}/g, inv ? Number(inv.amount).toFixed(2) : "").replace(/\{invoice\}/g, inv ? invNo(inv) : "");
    out.push(`${m.link.label || "Pay online"}: ${link}`);
  }
  if (m.notes) out.push(String(m.notes));
  if (!out.length && school.payment_details) out.push(String(school.payment_details));
  return { lines: out, link, label: m.link?.label || "Pay online" };
}
// Bank transfer and PayID: the free way to pay. Shown with copy buttons and the invoice's reference.
const hasBankPay = school => { const m = school?.payment_methods || {}; return !!((m.payid?.on && m.payid.id) || (m.bank?.on && (m.bank.bsb || m.bank.account))); };
function payBoxHtml(school, inv) {
  const m = school?.payment_methods || {};
  const row = (label, val) => `<div class="pb-row"><span>${label}</span><b>${esc(val)}</b><button type="button" class="pb-copy" data-copy="${esc(val)}" aria-label="Copy ${label}">Copy</button></div>`;
  const ways = [];
  if (m.payid?.on && m.payid.id) ways.push(`<div class="pb-way"><p class="pb-h">PayID <span class="tag ok">Instant</span></p>${row("PayID", m.payid.id)}${m.payid.name ? `<p class="pb-note">Your bank should show the name <b>${esc(m.payid.name)}</b>.</p>` : ""}</div>`);
  if (m.bank?.on && (m.bank.bsb || m.bank.account)) ways.push(`<div class="pb-way"><p class="pb-h">${ways.length ? "Or bank transfer" : "Bank transfer"}</p>${m.bank.name ? row("Name", m.bank.name) : ""}${m.bank.bsb ? row("BSB", m.bank.bsb) : ""}${m.bank.account ? row("Account", m.bank.account) : ""}</div>`);
  if (!ways.length) return "";
  return `<div class="paybox">${inv ? `<div class="pb-ref">${row("Reference", invNo(inv))}${row("Amount", Number(inv.amount).toFixed(2))}</div>` : ""}${ways.join("")}
    <p class="pb-note">${inv ? `Please use <b>${invNo(inv)}</b> as the reference so the ${clubWord()} knows it's you.` : "Please use your invoice number as the reference."}</p></div>`;
}
const otherPayLines = (school, inv) => payLines(school, inv).lines.filter(l => !/^(PayID|Bank transfer):/.test(l) && !/https?:\/\//.test(l));
const payHtml = (school, inv) => {
  const p = payLines(school, inv);
  if (!p.lines.length) return "";
  const box = payBoxHtml(school, inv), other = box ? otherPayLines(school, inv) : p.lines.filter(l => !p.link || !l.endsWith(p.link));
  return `<p class="paper-label">How to pay</p>${box}${p.link ? `<p><a class="btn small" href="${esc(p.link)}" target="_blank" rel="noopener">${esc(p.label)}</a></p>` : ""}
    ${other.length ? `${box ? `<p class="flabel">Other ways to pay</p>` : ""}<p style="white-space:pre-line">${other.map(esc).join("\n")}</p>` : ""}`;
};
// Copy buttons anywhere in the app.
document.addEventListener("click", e => {
  const b = e.target.closest?.("[data-copy]"); if (!b) return;
  const t = b.dataset.copy, done = () => { const old = b.textContent; b.textContent = "Copied ✓"; b.classList.add("done"); setTimeout(() => { b.textContent = old; b.classList.remove("done"); }, 1400); };
  (navigator.clipboard?.writeText(t) || Promise.reject()).then(done).catch(() => { const ta = document.createElement("textarea"); ta.value = t; document.body.append(ta); ta.select(); try { document.execCommand("copy"); done(); } catch { /* ignore */ } ta.remove(); });
});

// Emails through KyuConnect (the send-email function). Each returns {sent, failed, skipped} or {error}.
async function sendEmailFn(body) {
  const { data, error } = await sb.functions.invoke("send-email", { body });
  if (error) {
    let msg; try { msg = (await error.context.json()).error; } catch { msg = error.message; }
    return { error: msg || "Email sending isn't set up yet" };
  }
  return data;
}
const emailInvoices = (ids, reminder = false) => sendEmailFn({ invoice_ids: ids, reminder });
// {first} = the reader's first name, {student} = who it's about ("you" when it's the student's own email).
// kind: "messages" (from the ${clubWord()}) or "progress" (gradings, milestones, birthdays). Parents can turn either off.
const sendMessage = (ids, subject, text, markContacted = false, kind = "messages") => sendEmailFn({ message: { subject, text }, student_ids: ids, mark_contacted: markContacted, kind });
// A panel to check (and change) a message before it's emailed. fallback = {email, ...} opens the mail app if sending isn't set up.
function messageSheet({ title, ids, subject, text, markContacted = false, fallback = null, onSent = null, note = "", kind = "messages" }) {
  const n = ids.length;
  return sheet(title, `${note ? `<p class="note" style="margin-top:0">${note}</p>` : ""}
    <label>Subject<input name="subject" required maxlength="150" value="${esc(subject)}"></label>
    <label>Message<textarea name="text" rows="8" required maxlength="5000">${esc(text)}</textarea></label>
    ${n > 1 ? `<p class="note">${n} students. Brothers and sisters share one email. <b>{first}</b> becomes each reader's first name and <b>{student}</b> the student's name.</p>` : ""}`, async f => {
    const r = await sendMessage(ids, f.subject.value.trim(), f.text.value.trim(), markContacted, kind);
    if (r.error && fallback?.email && confirm(`Couldn't send through ${APP} (${r.error}). Open it in your mail app instead?`)) {
      location.href = mailHref(fallback.email, f.subject.value, f.text.value.replace(/\{first\}/g, fallback.first || "").replace(/\{student\}/g, fallback.student || ""));
      if (markContacted) await Promise.all(ids.map(markContacted_));
      if (onSent) setTimeout(onSent, 400);
      return;
    }
    if (!reportSend(r)) return false;
    if (onSent) onSent();
  }, n > 1 ? `Email ${n}` : "Send email");
}
const markContacted_ = id => sb.from("students").update({ last_contacted: todayIso() }).eq("id", id);
function reportSend(r) {
  if (r.error) { toast("Couldn't send: " + r.error, true); return false; }
  const sk = r.skipped?.length || 0;
  if (!r.sent && !sk && !r.failed) { toast("Nobody to send to: no email on file", true); return true; }
  toast(`Sent ${r.sent} email${r.sent === 1 ? "" : "s"}${sk ? `, ${sk} skipped (no email on file or already paid)` : ""}${r.failed ? `, ${r.failed} failed` : ""}`, !!r.failed);
  return true;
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
  const pay = payLines(school, inv);
  if (pay.lines.length) lines.push("", "How to pay:", ...pay.lines);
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
const PLAN_PER = { month: " a month", quarter: " a quarter", term: " a term", week: " a week", fortnight: " a fortnight" };
const planPer = p => p.billing_period === "days" ? ` every ${p.billing_days || 7} days` : PLAN_PER[p.billing_period] || "";
const planLabel = p => `${p.name} – ${money(p.amount)}${planPer(p)}${p.per_family ? " (whole family)" : ""}`;
// The ways a plan (or the club's usual billing) can repeat.
const BILL_EVERY = [["month", "Month"], ["quarter", "Quarter (Jan, Apr, Jul, Oct)"], ["term", "School term"], ["week", "Week"], ["fortnight", "Fortnight"], ["days", "Custom number of days"]];
const nextMonday = () => { const d = new Date(todayIso() + "T00:00:00"); d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7)); return iso(d); };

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
// syl = {done, total} for the student's next belt (optional).
function gradingProgress(s, st, rules = ctx.school, syl = null) {
  const since = st?.last_graded || s.joined;
  const classes = st?.classes_since_grading ?? 0;
  const months = Math.floor(daysAgo(since) / 30.44);
  const needC = rules.grading_min_classes ?? 30, needM = rules.grading_min_months ?? 3;
  const needS = !!rules.grading_need_syllabus && !!syl && syl.total > 0;
  const ready = classes >= needC && months >= needM && (!needS || syl.done >= syl.total);
  const pct = Math.min(1, needC ? classes / needC : 1) * 0.7 + Math.min(1, needM ? months / needM : 1) * 0.3;
  return { since, classes, months, needC, needM, ready, pct, syl, needS };
}
// Syllabus progress for each student's next belt: Map(studentId -> {done, total}).
async function loadSyllabusProgress(students) {
  const [items, skills] = await Promise.all([
    q(sb.from("syllabus_items").select("id,belt")),
    fetchAll(() => sb.from("student_skills").select("student_id,item_id").order("student_id").order("item_id"))
  ]);
  const byBelt = new Map(), done = new Map();
  items.forEach(i => { if (!byBelt.has(i.belt)) byBelt.set(i.belt, new Set()); byBelt.get(i.belt).add(i.id); });
  skills.forEach(k => { if (!done.has(k.student_id)) done.set(k.student_id, new Set()); done.get(k.student_id).add(k.item_id); });
  return new Map(students.map(s => { const set = byBelt.get(nextRank(s)) || new Set(), mine = done.get(s.id) || new Set();
    return [s.id, { total: set.size, done: [...set].filter(x => mine.has(x)).length }]; }));
}

/* ---------- class times ---------- */
const mins = t => { const [h, m] = String(t).split(":").map(Number); return h * 60 + m; };
const classLength = c => c && c.end_time ? Math.max(0, mins(c.end_time) - mins(c.start_time)) : 0;
const classWhen = c => `${c.starts_on && c.starts_on === c.ends_on ? new Date(c.starts_on + "T00:00:00").toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" }) : DAYS[c.weekday].slice(0,3)} ${fmtTime(c.start_time)}${c.end_time ? "–" + fmtTime(c.end_time) : ""}`;
// The closest date this class runs (for a one-off or short course, a date within its run).
const classDay = c => { let d = nearestDay(c.weekday); if (c.starts_on && d < c.starts_on) d = c.starts_on; if (c.ends_on && d > c.ends_on) d = c.ends_on; return d; };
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
// Tips: a short hint about a feature that's easy to miss. Tap × and it doesn't come back (Help › Show the tips again).
const tipSeen = k => { try { return localStorage.getItem("kc-tip-" + k) === "1"; } catch { return false; } };
const tipHtml = (k, html) => tipSeen(k) ? "" : `<div class="tip" data-tip="${k}"><span class="tip-i" aria-hidden="true">💡</span><span class="tip-t">${html}</span><button type="button" class="tip-x" data-tip-x="${k}" aria-label="Hide this tip">×</button></div>`;
document.addEventListener("click", e => { const b = e.target.closest("[data-tip-x]"); if (!b) return;
  try { localStorage.setItem("kc-tip-" + b.dataset.tipX, "1"); } catch { /* fine */ } b.closest(".tip")?.remove(); });
const selectToggle = on => `<button type="button" class="btn ghost" id="sel-toggle" aria-pressed="${on}">${on ? "Done" : "Select"}</button>`;

/* ---------- bulk actions on students ---------- */
const STUDENT_BULK = [["text","💬 Text"],["email","✉️ Email"],["access","👪 Give parent access"],["form","Send form"],["bill","Create invoice"],["grade","Record grading"],["cert","🏅 Certificates"],["plan","Set plan"],["autoinv","🔁 Automatic invoicing"],["family","Family"],["attend","Add attendance"],["hold","Hold / resume"],["archive","Archive / restore"],["merge","Merge two"],["delete","🗑 Delete"],["clear","Clear"]];
const studentBulk = () => STUDENT_BULK.filter(([k]) => isOwner() || !["bill", "plan", "delete", "merge", "autoinv"].includes(k));

async function bulkStudents(action, list) {
  const n = list.length, ids = list.map(s => s.id), who = `${n} student${n > 1 ? "s" : ""}`;
  if (action === "grade") return bulkGrading(list);
  if (action === "cert") return certsFor(ids);
  if (action === "access") return bulkParentAccess(list);
  if (action === "bill") return bulkBilling(ids);
  if (action === "autoinv") {
    const b = ctx.school.billing || {}, on = (b.mode || "off") !== "off";
    return sheet(`Automatic invoicing for ${who}`, `<div class="checks"><label><input type="radio" name="ai" value="on" checked><span><b>Invoice automatically</b><span class="sub muted">Each new ${({ term: "term", quarter: "quarter" })[b.cycle] || "billing period"}, using their plan or the usual fee</span></span></label>
      <label><input type="radio" name="ai" value="off"><span><b>Don't invoice automatically</b><span class="sub muted">You can still invoice them yourself in Payments</span></span></label></div>
      ${on ? (b.who === "all" ? `<p class="note">Right now your club invoices every active member. To invoice only the people you choose, change it in <a href="#/settings/fees">Settings › Fees and payments › Automatic billing</a>.</p>` : "")
        : `<p class="note">Automatic billing is off. Turn it on in <a href="#/settings/fees">Settings › Fees and payments › Automatic billing</a> and choose when invoices go out.</p>`}`, async f => {
      const val = f.querySelector("[name=ai]:checked").value === "on";
      await q(sb.from("students").update({ auto_invoice: val }).in("id", ids));
      toast(`${who}: automatic invoicing ${val ? "on" : "off"}`); route();
    }, "Save");
  }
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
  if (action === "hold") return sheet(`Hold or resume ${who}`, `<div class="checks"><label><input type="radio" name="hmode" value="hold" checked>Put on hold</label><label><input type="radio" name="hmode" value="end">End their hold (resume)</label></div>
    <div class="grid2"><label>From<input type="date" name="hold_from" value="${todayIso()}"></label><label>Until<input type="date" name="hold_until" value="${addDays(todayIso(), 28)}"></label></div>
    <label>Reason (optional)<input name="hold_reason" maxlength="100" placeholder="e.g. Injury, school holidays"></label>`, async f => {
    const end = f.hmode.value === "end";
    if (!end && (!f.hold_until.value || f.hold_until.value < f.hold_from.value)) { toast("Choose an end date after the start date", true); return false; }
    await q(sb.from("students").update(end ? { hold_from: null, hold_until: null, hold_reason: null }
      : { hold_from: f.hold_from.value, hold_until: f.hold_until.value, hold_reason: nullIfEmpty(f.hold_reason.value) }).in("id", ids));
    toast(end ? `${who} resumed` : `${who} on hold until ${fmtDate(f.hold_until.value)}`); route();
  }, "Apply");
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
  if (action === "text") return bulkText(list);
  if (action === "merge") {
    if (n !== 2) return toast("Tick exactly two students to merge (two copies of the same person)", true);
    const st = await loadStats(ids);
    const line = x => `${fullName(x)}${x.dob ? `, born ${fmtDate(x.dob)}` : ""} · ${st.get(x.id)?.total_classes || 0} classes · ${x.active ? "active" : "archived"}${x.email || x.families ? " · has contact details" : ""}`;
    const keep0 = (st.get(list[1].id)?.total_classes || 0) > (st.get(list[0].id)?.total_classes || 0) && list[1].active ? 1 : list[0].active ? 0 : list[1].active ? 1 : 0;
    sheet("Merge into one student", `<p style="margin-top:0">For two copies of the same person. Classes, gradings, invoices, forms, parent logins and everything else move onto the one you keep. Then the other copy is deleted.</p>
      <p class="flabel">Keep</p><div class="checks">${list.map((x, i) => `<label><input type="radio" name="keep" value="${x.id}" ${i === keep0 ? "checked" : ""}><span>${esc(line(x))}</span></label>`).join("")}</div>
      <p class="note">Blank details on the one you keep (birthday, email, phone, emergency contact) are filled from the other.</p>`, async f => {
      const keep = f.querySelector("[name=keep]:checked").value, drop = ids.find(x => x !== keep);
      await q(sb.rpc("merge_students", { p_keep: keep, p_drop: drop }));
      toast("Merged"); route();
    }, "Merge");
    return;
  }
  if (action === "delete") {
    if (!isOwner()) return toast("Only the owner can delete students", true);
    const names = list.slice(0, 12).map(fullName).join(", ") + (n > 12 ? ` and ${n - 12} more` : "");
    sheet(`Delete ${who} permanently?`, `<p style="margin-top:0">This deletes ${n === 1 ? "this student" : "these students"} and everything recorded for them: attendance, gradings, invoices, forms and notes. <b>It can't be undone.</b></p>
      <p class="note">${esc(names)}</p>
      <p class="note">Want to keep their history? Use <b>Archive / restore</b> instead.</p>
      <label class="inline-check"><input type="checkbox" name="ok" required> I understand ${n === 1 ? "this student is" : `these ${n} students are`} deleted for good</label>`, async () => {
      for (let i = 0; i < ids.length; i += 100) await q(sb.from("students").delete().in("id", ids.slice(i, i + 100)));
      toast(`${who} deleted`); route();
    }, `Delete ${who}`);
    const btn = document.querySelector(".sheet-wrap:last-child .sheet [type=submit]"); if (btn) btn.classList.add("danger");
    return;
  }
  if (action === "archive") {
    const allArchived = list.every(s => !s.active);
    if (!confirm(`${allArchived ? "Restore" : "Archive"} ${who}?`)) return;
    await q(sb.from("students").update({ active: allArchived }).in("id", ids));
    toast(`${who} ${allArchived ? "restored" : "archived"}`); route();
  }
}

// Text the selected students' phone numbers (the student's own, or their family payer's), one message for everyone.
// Uses the phone's Messages app, so it costs nothing and sends from the instructor's own number.
function groupSmsHref(nums, body) {
  const b = encodeURIComponent(body);
  if (isIos()) return `sms:/open?addresses=${nums.join(",")}&body=${b}`;
  return `sms:${nums.join(",")}?body=${b}`;
}
async function bulkText(list) {
  const ids = list.map(s => s.id);
  const full = await q(sb.from("students").select("id,first_name,phone,families(name,payer_name,payer_phone)").in("id", ids));
  const byNum = new Map(), missing = [];
  full.forEach(s => {
    const d = normPhone(s.phone || s.families?.payer_phone);
    if (!d) { missing.push(s.first_name); return; }
    if (!byNum.has(d)) byNum.set(d, { d, names: [], viaParent: !s.phone });
    byNum.get(d).names.push(s.first_name);
  });
  const R = [...byNum.values()].sort((a, b) => a.names[0].localeCompare(b.names[0]));
  if (!R.length) { toast("None of them have a phone number on file", true); return; }
  const school = ctx.school.name, dial = d => "+" + d;
  const nameList = r => r.names.length > 2 ? `${r.names.slice(0, -1).join(", ")} and ${r.names.at(-1)}` : r.names.join(" and ");
  const f = sheet(`Text ${R.length} number${R.length > 1 ? "s" : ""}`, `<p class="note" style="margin-top:0">Sends from your own phone's Messages app, so there's no cost. Brothers and sisters sharing a parent's number get one text.${missing.length ? ` <b>No phone number for:</b> ${esc(missing.join(", "))}.` : ""}</p>
    <label>Message<textarea name="body" rows="6" maxlength="1200">Hi,\n\n\n\nThanks,\n${esc(school)}</textarea></label>
    <p class="note" id="tx-len" style="margin-top:-6px"></p>
    <p class="flabel">Send one at a time (numbers stay private)</p>
    <div class="tx-list">${R.map((r, i) => `<div class="hist" style="align-items:center"><span><b>${esc(nameList(r))}</b><span class="sub muted">${esc(showPhone(r.d))}${r.viaParent ? " · parent" : ""}</span></span>
      <button type="button" class="btn ghost small" data-tx-one="${i}">Text</button></div>`).join("")}</div>
    <p class="flabel" style="margin-top:14px">Or all at once</p>
    <div class="actions" style="margin-top:0"><button type="button" class="btn ghost small" data-tx-all>Text everyone together</button><button type="button" class="btn ghost small" data-tx-copy>Copy all numbers</button></div>
    <p class="note">Texting everyone together opens one message to all ${R.length} numbers. On iPhones it becomes a group chat, so everyone can see each other's numbers and replies go to the whole group. Use it for adults who already know each other.</p>`, async () => { route(); }, "Done");
  const msg = () => f.body.value.trim();
  const len = () => { const n = f.body.value.length, parts = n <= 160 ? 1 : Math.ceil(n / 153);
    document.getElementById("tx-len").textContent = `${n} characters${parts > 1 ? ` · sends as ${parts} texts each` : ""}`; };
  f.body.addEventListener("input", len); len();
  f.addEventListener("click", guard(async e => {
    const one = e.target.closest("[data-tx-one]"), all = e.target.closest("[data-tx-all]"), cp = e.target.closest("[data-tx-copy]");
    if ((one || all) && (!msg() || msg() === `Hi,\n\n\n\nThanks,\n${school}`)) { toast("Write your message first", true); f.body.focus(); return; }
    if (one) { const r = R[+one.dataset.txOne]; location.href = smsHref(dial(r.d), msg()); one.textContent = "Sent ✓"; one.classList.add("done"); }
    if (all) {
      if (R.length > 1 && !confirm(`Open one text to all ${R.length} numbers? On iPhones everyone will see each other's numbers.`)) return;
      location.href = groupSmsHref(R.map(r => dial(r.d)), msg());
    }
    if (cp) { await copy(R.map(r => showPhone(r.d)).join(", ")); toast(`${R.length} numbers copied`); }
  }));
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
const gradingFeeField = () => !isOwner() ? "" : `<label class="inline-check fee"><input type="checkbox" name="charge_fee">Also invoice a grading fee of
  <input name="fee" type="number" min="0" step="0.01" value="${ctx.school.grading_fee ?? ""}" placeholder="0.00" aria-label="Grading fee amount" class="fee-input"></label>`;
const gradingFeeValue = f => f.charge_fee?.checked && Number(f.fee.value) > 0 ? Number(f.fee.value) : 0;
// Bills each graded student (their family if they have one) for the grading fee.
async function invoiceGradingFees(items, fee, date) {
  await q(sb.from("invoices").insert(items.map(({ s, belt }) => ({
    student_id: s.family_id ? null : s.id, family_id: s.family_id || null,
    description: `Grading fee – ${s.first_name}, ${belt} (${fmtDate(date)})`, amount: fee, due_on: addDays(todayIso(), 14) }))));
}

// Before the first student: pick a belt system, or say the club doesn't use belts.
function beltsFirst(v, then) {
  v.innerHTML = `<a class="link" href="#/students" style="margin-top:0">‹ People</a><h2>First, your belts</h2>
    <p class="stat">Every student needs a belt or grade so ${esc(APP)} can track gradings and who's ready. Pick your martial art and style. You can change any grade later in Settings › Grading.</p>
    <div class="card">${styleFieldsHtml("bf-art", "bf-sys", "bf-prev")}
      <div class="actions"><button type="button" class="btn" id="bf-use">Use these belts</button><a class="btn ghost" href="#/settings/grading">Build my own</a></div></div>
    <p class="note">No belts or grades in your club (e.g. fitness or boxing classes)? <button type="button" class="linkbtn" id="bf-none">We don't use belts</button></p>`;
  bindStyleFields(document.getElementById("bf-art-sel"), document.getElementById("bf-sys-sel"), document.getElementById("bf-prev"));
  document.getElementById("bf-use").onclick = guard(async () => {
    const a = document.getElementById("bf-art-sel").value, y = document.getElementById("bf-sys-sel").value;
    if (!a || !y) return toast("Choose your martial art and style first", true);
    const res = await saveStyleRanks(ctx.school.id, ctx.school.ranks, a, y);
    ctx.school.ranks = res.ranks; ctx.school.belts = res.belts; try { localStorage.removeItem("kc-set-index"); } catch { /* ignore */ }
    toast("Belts set up"); then();
  });
  document.getElementById("bf-none").onclick = guard(async () => {
    const ranks = { ...(ctx.school.ranks || {}), none: true };
    await q(sb.from("schools").update({ ranks }).eq("id", ctx.school.id)); ctx.school.ranks = ranks; then();
  });
}

/* ---------- People › Belt check: everyone grouped by belt; fix belts in a few taps without recording a grading ---------- */
async function viewBeltCheck() {
  const v = loading();
  const students = await fetchAll(() => sb.from("students").select("id,first_name,last_name,belt,stripes,dob,rank_system,family_id").eq("active", true).order("first_name").order("id"));
  const order = allBelts(), sel = new Set();
  let groups = [];
  function draw() {
    const by = new Map(order.map(b => [b, []])), other = new Map(), none = [];
    students.forEach(s => { if (!s.belt) none.push(s); else if (by.has(s.belt)) by.get(s.belt).push(s); else { if (!other.has(s.belt)) other.set(s.belt, []); other.get(s.belt).push(s); } });
    groups = [...[...other].map(([b, l]) => ({ t: b, note: "Not in your belt list", list: l, warn: true })), { t: "No belt", list: none, warn: true },
      ...order.map(b => ({ t: b, pic: beltSvg(rankOf(b), 0, null, 44), list: by.get(b) }))].filter(g => g.list.length);
    const fix = groups.filter(g => g.warn).reduce((n, g) => n + g.list.length, 0);
    v.innerHTML = `<a class="link" href="#/students">‹ People</a>${head("h2", "Belt check", "beltcheck", "")}
      <p class="muted page-sub" style="margin-top:4px">Everyone grouped by their belt. Tick anyone on the wrong belt, then tap <b>Move to a belt</b>. This doesn't record a grading unless you add the date they last graded.</p>
      ${!order.length ? `<div class="card notice"><p style="margin:0">You haven't set up your belts yet. <a href="#/settings/grading">Set up your belts</a> first.</p></div>` : ""}
      ${fix ? `<p class="stat bc-warn"><b>${fix}</b> student${fix === 1 ? " needs" : "s need"} a belt from your list.</p>` : order.length ? `<p class="stat">✓ Everyone is on a belt from your list.</p>` : ""}
      ${groups.map((g, i) => `<section class="bc-g${g.warn ? " warn" : ""}"><div class="bc-h">${g.pic || ""}<span class="bc-t"><b>${esc(g.t)}</b>${g.note ? `<small>${esc(g.note)}</small>` : ""}</span>
          <span class="muted bc-n">${g.list.length}</span><button type="button" class="linkbtn" data-gall="${i}">${g.list.every(s => sel.has(s.id)) ? "Untick all" : "Tick all"}</button></div>
        <div class="card bc-list">${g.list.map(s => `<label class="bc-row"><input type="checkbox" data-sid="${s.id}" ${sel.has(s.id) ? "checked" : ""}><span><b>${esc(fullName(s))}</b>${s.stripes ? ` <span class="muted">· ${s.stripes} stripe${s.stripes > 1 ? "s" : ""}</span>` : ""}</span></label>`).join("")}</div></section>`).join("")}
      ${!students.length ? `<div class="empty"><h2>No students yet</h2><p>Add or import students first.</p></div>` : ""}`;
    bulkBar(sel.size, [["move", "Move to a belt"], ["clear", "Clear"]], guard(async k => {
      if (k === "clear") { sel.clear(); return draw(); }
      const list = students.filter(s => sel.has(s.id)), n = list.length;
      sheet(`Move ${n} student${n > 1 ? "s" : ""}`, `<div class="grid2"><label>Belt<select name="belt">${order.map(b => opt(b, b)).join("")}</select></label>
        <label>Stripes<select name="stripes">${stripeOpts(0)}</select></label></div>
        <label>Date they last graded (optional)<input type="date" name="graded_on" max="${todayIso()}"></label>
        <p class="note">Leave the date empty to just fix their belt. With a date, it's saved as their last grading, so grading readiness counts from then.</p>`, async f => {
        const belt = f.belt.value, stripes = Number(f.stripes.value) || 0, date = f.graded_on.value;
        if (!belt) throw new Error("Set up your belts first");
        if (date) await q(sb.from("gradings").insert(list.map(s => ({ student_id: s.id, belt, stripes, graded_on: date, notes: "Set in Belt check", prev_belt: s.belt, prev_stripes: s.stripes || 0 }))));
        const ids = list.map(s => s.id);
        for (let i = 0; i < ids.length; i += 200) await q(sb.from("students").update({ belt, stripes }).in("id", ids.slice(i, i + 200)));
        list.forEach(s => { s.belt = belt; s.stripes = stripes; });
        sel.clear(); toast(`${n} student${n > 1 ? "s" : ""} moved to ${belt}`); draw();
      }, "Move");
    }));
  }
  v.addEventListener("change", e => { const c = e.target.closest("[data-sid]"); if (!c) return; c.checked ? sel.add(c.dataset.sid) : sel.delete(c.dataset.sid); draw(); });
  v.addEventListener("click", e => { const b = e.target.closest("[data-gall]"); if (!b) return; const g = groups[+b.dataset.gall], all = g.list.every(s => sel.has(s.id));
    g.list.forEach(s => all ? sel.delete(s.id) : sel.add(s.id)); draw(); });
  draw();
}

// Record a grading for many students at once: next belt, one more stripe, or a chosen belt.
function bulkGrading(list) {
  const belts = allBelts(), n = list.length;
  const nextOf = s => nextRank(s);
  return sheet(`Record grading for ${n} student${n > 1 ? "s" : ""}`, `
    <div class="checks">
      <label><input type="radio" name="mode" value="next" checked>Move each up to their next belt</label>
      <label><input type="radio" name="mode" value="stripe">Add one stripe to each</label>
      <label><input type="radio" name="mode" value="set">Set everyone to one belt</label></div>
    <div class="grid2"><label>Belt<select name="belt" disabled>${belts.map(b => `<option>${esc(b)}</option>`).join("")}</select></label>
    <label>Stripes<select name="stripes">${stripeOpts(0)}</select></label></div>
    <div class="grid2"><label>Date<input type="date" name="graded_on" required value="${todayIso()}"></label><label>Note<input name="notes" placeholder="optional"></label></div>
    ${gradingFeeField()}
    <p class="note preview">Each student moves to the next grade in their own ranks (kids or adults). Anyone on the top grade is skipped.</p>`, async f => {
    const mode = f.mode.value, rows = [], top = [], lost = [];
    for (const s of list) {
      let belt = s.belt, stripes = Number(f.stripes.value);
      if (mode === "next") { belt = nextOf(s); if (!belt) { (s.belt && !beltsFor(s).includes(s.belt) ? lost : top).push(s); continue; } }
      if (mode === "stripe") { stripes = Math.min(Math.max(maxStripes(), 1), (s.stripes || 0) + 1); }
      if (mode === "set") belt = f.belt.value;
      rows.push({ student_id: s.id, belt: belt || beltsFor(s)[0], stripes, graded_on: f.graded_on.value, notes: nullIfEmpty(f.notes.value), prev_belt: s.belt, prev_stripes: s.stripes || 0 });
    }
    const names = l => l.map(s => s.first_name).join(", ");
    const why = [lost.length ? `${names(lost)}: belt isn't in your belt list. Fix it in Grading › Belt check` : "", top.length ? `${names(top)}: already on the top belt` : ""].filter(Boolean).join(". ");
    if (!rows.length) { toast(`Nobody graded. ${why}`, true); return false; }
    await q(sb.from("gradings").insert(rows));
    await Promise.all(rows.map(r => q(sb.from("students").update({ belt: r.belt, stripes: r.stripes }).eq("id", r.student_id))));
    const fee = gradingFeeValue(f);
    if (fee) await invoiceGradingFees(rows.map(r => ({ s: list.find(x => x.id === r.student_id), belt: r.belt })), fee, f.graded_on.value);
    toast(`Grading recorded for ${rows.length} student${rows.length > 1 ? "s" : ""}${fee ? ", fees invoiced" : ""}${why ? `. Skipped: ${why}` : ""}`, !!why); route();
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
    <label>Date<input type="date" name="class_date" required value="${classDay(classes[0])}"></label></div>`;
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

/* ---------- plans: priced by active students and locations; every feature and unlimited logins on all of them ---------- */
// The real list lives in the database (Supabase › Table Editor › subscription_plans); this is only the fallback
// until it loads. Prices show on the web only.
let PLANS = [
  { id: "starter", name: "Starter", limit: 50, locations: 1, price: "$29", priceYear: "$290", active: true },
  { id: "club", name: "Club", limit: 150, locations: 2, price: "$69", priceYear: "$690", active: true },
  { id: "academy", name: "Academy", limit: null, locations: null, price: "$119", priceYear: "$1,190", active: true }];
let subPlansLoaded = null;
const loadSubPlans = () => subPlansLoaded || (subPlansLoaded = sb.from("subscription_plans").select("*").order("sort").then(r => {
  if (!r.error && r.data?.length) PLANS = r.data.map(p => ({ id: p.id, name: p.name, limit: p.students, locations: p.locations, price: p.price_month, priceYear: p.price_year, active: p.active }));
  return PLANS;
}, () => PLANS));
const planOf = id => PLANS.find(p => p.id === id);
const planLimitText = p => !p.limit && !p.locations ? "Unlimited students and locations"
  : `${p.limit ? `Up to ${p.limit} active students` : "Unlimited students"}${p.locations ? ` · ${p.locations} location${p.locations === 1 ? "" : "s"}` : " · unlimited locations"}`;
const loadUsage = () => Promise.all([sb.rpc("plan_usage").then(r => r.data || null, () => null), loadSubPlans()]).then(([u]) => u);
const dollars = t => { const m = String(t || "").replace(/,/g, "").match(/\d+(\.\d+)?/); return m ? Number(m[0]) : null; };
// How much the yearly price saves, e.g. "2 months free".
const yearSaving = p => { const m = dollars(p.price), y = dollars(p.priceYear); if (!m || !y || y >= m * 12) return "";
  const months = Math.round((m * 12 - y) / m); return months >= 1 ? `${months} month${months === 1 ? "" : "s"} free` : `save $${Math.round(m * 12 - y)}`; };
let planInterval = "month";
// Plan cards with Choose / Switch buttons (web only). usage = plan_usage().
function planCards(sc, usage) {
  const subscribed = ["active", "past_due"].includes(sc.subscription_status) && !!sc.stripe_subscription;
  const curInt = sc.billing_interval || "month", hasYear = PLANS.some(p => p.priceYear);
  if (!hasYear) planInterval = "month";
  const yr = planInterval === "year";
  const shown = PLANS.filter(p => p.active !== false || (subscribed && sc.plan === p.id));
  return `${hasYear && !IN_ANDROID_APP ? `<div class="seg plan-seg" role="group" aria-label="Billing"><button type="button" data-int="month" class="${yr ? "" : "on"}">Monthly</button><button type="button" data-int="year" class="${yr ? "on" : ""}">Yearly${yearSaving(PLANS.find(p => p.priceYear) || {}) ? ` <small>${esc(yearSaving(PLANS.find(p => p.priceYear)))}</small>` : ""}</button></div>` : ""}
  <div class="plans">${shown.map(p => {
    const current = subscribed && sc.plan === p.id && (curInt === planInterval || IN_ANDROID_APP);
    const tooSmall = usage && ((p.limit && usage.used > p.limit) || (p.locations && (usage.locations || 0) > p.locations));
    const noYear = yr && !p.priceYear;
    return `<div class="plan-card ${current ? "on" : ""}"><strong>${esc(p.name)}</strong>
      ${IN_ANDROID_APP ? "" : noYear ? `<span class="muted">Monthly only</span>` : `<b class="plan-price">${esc(yr ? p.priceYear : p.price)}<small>/${yr ? "year" : "month"}</small></b>${yr && yearSaving(p) ? `<span class="tag new">${esc(yearSaving(p))}</span>` : ""}`}
      <span>${planLimitText(p)}</span><span class="muted">Every feature, unlimited staff logins</span>
      ${IN_ANDROID_APP ? "" : current ? `<span class="tag ok">Your plan</span>`
        : noYear ? ""
        : tooSmall ? `<span class="note">Too small for your ${usage.limit !== undefined && p.limit && usage.used > p.limit ? `${usage.used} students` : `${usage.locations} locations`}</span>`
        : `<button type="button" class="btn small ${subscribed ? "ghost" : ""}" data-plan-go="${subscribed ? "change" : "checkout"}" data-plan="${p.id}">${subscribed ? (sc.plan === p.id ? `Switch to ${yr ? "yearly" : "monthly"}` : `Switch to ${esc(p.name)}`) : `Choose ${esc(p.name)}`}</button>`}</div>`;
  }).join("")}</div>
  ${yr && !subscribed && !IN_ANDROID_APP ? `<label class="code-box">Founding member code (optional)<input name="plan-code" maxlength="40" autocomplete="off" placeholder="e.g. FOUNDER" style="text-transform:uppercase"></label>
    <p class="note">Founding member codes are for yearly plans. Your discounted price stays locked in for as long as you stay subscribed.</p>` : ""}
  <p class="note">🎁 Every plan includes free setup: we'll bring your members across from your old app.</p>`;
}
function bindPlanCards(el, sc = ctx?.school, usage = null) {
  if (usage) el._usage = usage;
  el.onclick = guard(async e => {
    const t = e.target.closest("[data-int]");
    if (t) { planInterval = t.dataset.int; el.innerHTML = planCards(sc, el._usage); return; }
    const b = e.target.closest("[data-plan-go]"); if (!b) return;
    const p = planOf(b.dataset.plan), yr = planInterval === "year", price = yr ? p.priceYear : p.price;
    const extra = { interval: planInterval };
    if (b.dataset.planGo === "change") {
      const intChange = (sc.billing_interval || "month") !== planInterval;
      if (!confirm(`Switch to ${p.name}, ${yr ? "yearly" : "monthly"} (${price} a ${yr ? "year" : "month"})? ${intChange ? "Your billing period restarts today, and Stripe credits what's left of your current one." : "Stripe adjusts your next bill for the time that's left."}`)) return;
    } else {
      const code = el.querySelector("[name=plan-code]")?.value.trim();
      if (code) extra.code = code;
    }
    b.disabled = true; b.textContent = "Loading…";
    await openBilling(b.dataset.planGo, p.id, extra);
    b.disabled = false;
  });
}
// How many students the plan covers, shown when it's getting full.
function planBanner(usage) {
  if (!usage || !usage.limit || usage.used < usage.limit * 0.9) return "";
  const p = planOf(usage.plan) || { name: "current" }, over = usage.used >= usage.limit;
  return `<div class="card ${over ? "notice warnbox" : "notice"}"><p>${over ? `<strong>Your ${esc(p.name)} plan is full.</strong> You have ${usage.used} active students and it covers ${usage.limit}, so you can't add more until you move up a plan.`
    : `You're using <b>${usage.used} of ${usage.limit}</b> students on your ${esc(p.name)} plan.`} Students on hold or archived don't count.</p>
    ${isOwner() ? `<a class="btn small" href="#/settings/subscription" style="margin-top:10px">See plans</a>` : ""}</div>`;
}
function planLimitSheet(msg) {
  const wrap = document.createElement("div"); wrap.className = "sheet-wrap";
  wrap.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="Plan is full"><h2>Your plan is full</h2><p>${esc(msg)}</p>
    <p class="note">Archived students and students on hold don't count towards your plan.</p>
    <div class="actions" style="margin-top:14px">${isOwner() ? `<a class="btn" href="#/settings/subscription" data-close>See plans</a>` : ""}<button type="button" class="btn ghost" data-close>OK</button></div></div>`;
  document.body.appendChild(wrap);
  wrap.addEventListener("click", e => { if (e.target === wrap || e.target.closest("[data-close]")) wrap.remove(); });
}

// Opens Stripe (web only): "checkout" to subscribe, "portal" to manage billing, "change" to switch plans.
async function openBilling(action, plan, extra = {}) {
  if (IN_ANDROID_APP) return;
  const { data, error } = await sb.functions.invoke("billing", { body: { action, plan, ...extra, return_url: appUrl() + "#/settings" } });
  let msg = data?.error;
  if (error) {
    // Show Supabase's or the function's own reason, so problems can be fixed.
    let status = "";
    try { status = error.context?.status ? ` (${error.context.status})` : ""; const j = await error.context.json(); msg = j.error || j.message || j.msg || JSON.stringify(j);
      if (j.needs_confirm === "drop_discount") {
        if (confirm(`${j.error}\n\nIf you switch to monthly, your founding member discount ends for good, even if you go back to yearly later.\n\nSwitch anyway?`)) return openBilling(action, plan, { ...extra, drop_discount: true });
        return;
      } }
    catch { msg = msg || error.message || "Billing isn't set up yet. See the launch guide."; }
    msg = "Billing: " + msg + status;
    console.error("Billing error", error, msg);
  }
  if (data?.ok && data.plan) { toast(`You're now on ${planOf(data.plan)?.name || data.plan}${data.interval === "year" ? ", paid yearly" : ""}`); ctx = null; return route(); }
  if (!data?.url) { toast(msg || "Couldn't open billing", true); return; }
  location.href = data.url;
}

/* ---------- offline: show saved data and queue changes until the connection is back ---------- */
// Every database call goes through kcFetch. Reads (and read-only functions) are saved on this device as they happen,
// so a page you've opened before still shows when you're offline. Changes made offline (adding, editing or deleting
// records) wait in a queue on this device and are sent in order as soon as the connection is back.
// Things that need the server to decide (sending emails, payments, sign-ups, uploads) still need a connection.
const OFF = (() => {
  const READ_RPCS = new Set(["staff_list", "school_report", "org_overview", "plan_usage", "kc_class_now", "kc_billing_preview", "kc_allowances", "guardian_timetable",
    "guardian_threads", "guardian_messages", "guardian_paid_flags", "guardian_org_announcements", "guardian_health", "guardian_files", "guardian_events",
    "invoice_claim_info", "instructor_report", "public_school", "get_form_request", "org_session_people"]);
  // Tables whose "id" is made by the database; offline we make it here instead, so the record keeps the same id when it's sent.
  const UUID_ID = new Set(["announcements", "app_feedback", "attendance", "bank_lines", "cert_designs", "class_bookings", "class_cancellations", "classes", "event_interest",
    "events", "families", "file_comments", "files", "form_requests", "forms", "grading_entries", "grading_events", "gradings", "guardians", "instructors", "invoices",
    "leads", "locations", "messages", "onboard_invites", "org_announcements", "org_sessions", "org_standards", "organisations", "plans", "products", "syllabus_items",
    "threads", "waivers", "students", "staff_invites", "push_subscriptions", "schools"]);
  const NO_QUEUE = new Set(["push_subscriptions", "schools", "staff", "staff_invites", "organisations"]);   // account-level changes: only online
  const realFetch = window.fetch.bind(window);
  const REST = () => String(cfg.SUPABASE_URL || "").replace(/\/+$/, "") + "/rest/v1/";
  const STORE_KEY = () => { try { return "sb-" + new URL(cfg.SUPABASE_URL).hostname.split(".")[0] + "-auth-token"; } catch { return ""; } };
  const storedSession = () => { try { const v = JSON.parse(localStorage.getItem(STORE_KEY()) || "null"); return v?.user?.id ? v : null; } catch { return null; } };
  const who = () => storedSession()?.user?.id || "anon";
  // --- a tiny IndexedDB wrapper ---
  let dbp = null;
  const db = () => dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open("kc-offline", 1);
    r.onupgradeneeded = () => { r.result.createObjectStore("cache"); r.result.createObjectStore("queue", { keyPath: "n", autoIncrement: true }); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  const tx = async (store, mode, fn) => { const d = await db(); return new Promise((res, rej) => {
    const t = d.transaction(store, mode), st = t.objectStore(store); let out; const r = fn(st); if (r) r.onsuccess = () => { out = r.result; };
    t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); };
  const cacheGet = k => tx("cache", "readonly", st => st.get(k)).catch(() => null);
  const cachePut = (k, v) => tx("cache", "readwrite", st => st.put(v, k)).catch(() => null);
  const queueAll = () => tx("queue", "readonly", st => st.getAll()).then(a => a || []).catch(() => []);
  const queueAdd = v => tx("queue", "readwrite", st => st.add(v));
  const queuePut = v => tx("queue", "readwrite", st => st.put(v)).catch(() => null);
  const queueDel = n => tx("queue", "readwrite", st => st.delete(n)).catch(() => null);
  let puts = 0;
  const prune = () => tx("cache", "readwrite", st => {   // keep the 800 most recently saved reads
    const all = []; const c = st.openCursor();
    c.onsuccess = () => { const cur = c.result; if (cur) { all.push([cur.key, cur.value.t || 0]); cur.continue(); }
      else if (all.length > 800) all.sort((a, b) => a[1] - b[1]).slice(0, all.length - 800).forEach(([k]) => st.delete(k)); };
  }).catch(() => null);
  // --- reading PostgREST filters, so changes waiting in the queue show straight away on saved pages ---
  const SKIP = new Set(["select", "order", "limit", "offset", "on_conflict", "columns", "and", "or"]);
  const filtersOf = url => { const f = []; new URL(url).searchParams.forEach((v, k) => { if (!SKIP.has(k)) { const i = v.indexOf("."); f.push([k, v.slice(0, i), v.slice(i + 1)]); } }); return f; };
  const cmp = (a, b) => (a !== "" && b !== "" && !isNaN(a) && !isNaN(b)) ? Number(a) - Number(b) : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
  const test = (row, [k, op, v]) => { const x = row?.[k], xs = x == null ? null : String(x);
    if (op === "eq") return xs === v; if (op === "neq") return xs !== v;
    if (op === "is") return v === "null" ? x == null : v === "true" ? x === true : v === "false" ? x === false : null;
    if (op === "in") return v.replace(/^\(|\)$/g, "").split(",").map(s => s.replace(/^"|"$/g, "")).includes(xs);
    if (["gt", "gte", "lt", "lte"].includes(op)) { if (xs == null) return false; const c = cmp(xs, v); return op === "gt" ? c > 0 : op === "gte" ? c >= 0 : op === "lt" ? c < 0 : c <= 0; }
    return null; };   // a filter we can't check here
  const matches = (row, fs, unknown) => fs.every(f => { const r = test(row, f); return r == null ? unknown : r; });
  const tableOf = url => decodeURIComponent(new URL(url).pathname.split("/rest/v1/")[1] || "").split("/")[0];
  async function overlay(url, hit) {
    const table = tableOf(url); if (!table || table === "rpc") return hit;
    const ops = (await queueAll()).filter(o => o.user === who() && o.table === table && !o.failed);
    if (!ops.length) return hit;
    let rows; try { rows = JSON.parse(hit.body); } catch { return hit; }
    const single = !Array.isArray(rows); let list = single ? [rows] : rows;
    const fs = filtersOf(url), sel = new URL(url).searchParams.get("select") || "*", embeds = sel.includes("(");
    for (const o of ops) {
      const of = filtersOf(o.url);
      if (o.method === "DELETE") list = list.filter(r => !matches(r, of, false));
      else if (o.method === "PATCH") list = list.map(r => matches(r, of, false) ? { ...r, ...o.body } : r);
      else if (o.method === "POST" && !single && !embeds) {
        const conflict = (new URL(o.url).searchParams.get("on_conflict") || "").split(",").filter(Boolean);
        for (const nr of [].concat(o.body)) {
          if (!matches(nr, fs, true)) continue;
          const i = conflict.length ? list.findIndex(r => conflict.every(c => String(r[c]) === String(nr[c]))) : -1;
          if (i >= 0) { if (!o.ignoreDup) list[i] = { ...list[i], ...nr }; } else list.push(nr);
        }
      }
    }
    return { ...hit, body: JSON.stringify(single ? (list[0] ?? null) : list) };
  }
  const respond = (body, status, headers) => new Response(body == null ? null : body, { status, headers: { "Content-Type": "application/json", ...(headers || {}) } });
  const hdr = (init, name) => { const h = init?.headers; if (!h) return ""; if (h instanceof Headers) return h.get(name) || ""; const k = Object.keys(h).find(x => x.toLowerCase() === name.toLowerCase()); return k ? String(h[k]) : ""; };
  const netErr = e => e instanceof TypeError || /failed to fetch|networkerror|network request|load failed/i.test(String(e?.message || e));
  let pending = 0, failed = 0, flushing = null;
  // --- the fetch every Supabase call uses ---
  async function kcFetch(input, init = {}) {
    const url = typeof input === "string" ? input : input.url, method = String(init.method || (typeof input === "string" ? "GET" : input.method) || "GET").toUpperCase();
    if (!url.startsWith(REST())) return realFetch(input, init);
    const rpc = url.startsWith(REST() + "rpc/") ? url.slice((REST() + "rpc/").length).split("?")[0] : null;
    const isRead = method === "GET" || method === "HEAD" || (rpc && READ_RPCS.has(rpc));
    if (isRead) {
      const key = [who(), method, url, hdr(init, "Range"), hdr(init, "Accept"), hdr(init, "Prefer"), method === "POST" ? String(init.body || "") : ""].join("|");
      try {
        if (pending && navigator.onLine) await flush();
        // On a weak connection don't wait forever: after 9 seconds show the saved copy (the request carries on and updates it).
        const live = realFetch(input, init).then(res => {
          if (res.ok) res.clone().text().then(body => { cachePut(key, { t: Date.now(), status: res.status, body, range: res.headers.get("content-range") || "" }); if (++puts % 50 === 0) prune(); }).catch(() => {});
          return res; });
        live.catch(() => {});
        const res = await Promise.race([live, new Promise((_, rej) => setTimeout(() => cacheGet(key).then(h => h ? rej(new TypeError("network timeout")) : null), 9000))]);
        if (offline && navigator.onLine) setOffline(false);
        return res;
      } catch (e) {
        if (!netErr(e)) throw e;
        const hit = await cacheGet(key);
        if (!hit) throw e;
        const h = await overlay(url, hit); setOffline(true);
        return respond(method === "HEAD" ? null : h.body, hit.status, h.range ? { "Content-Range": h.range } : {});
      }
    }
    // A change. Online with nothing waiting: send it as normal.
    const table = rpc ? null : tableOf(url);
    const queueable = !rpc && table && !NO_QUEUE.has(table) && ["POST", "PATCH", "DELETE"].includes(method);
    if (navigator.onLine) {
      if (pending) await flush();
      if (!pending) {
        try { return await realFetch(input, init); }
        catch (e) { if (!netErr(e) || !queueable) throw e; }
      }
    }
    if (!queueable) throw new TypeError("Failed to fetch: this needs an internet connection");
    // Offline: keep the change on this device and answer as the database would.
    let body = null; try { body = init.body ? JSON.parse(init.body) : null; } catch { body = null; }
    const u = new URL(url), conflict = u.searchParams.get("on_conflict"), prefer = hdr(init, "Prefer");
    if (method === "POST" && body && !conflict && UUID_ID.has(table)) body = Array.isArray(body) ? body.map(r => r.id ? r : { ...r, id: crypto.randomUUID() }) : (body.id ? body : { ...body, id: crypto.randomUUID() });
    await queueAdd({ user: who(), t: Date.now(), url, method, table, body, prefer, ignoreDup: /ignore-duplicates/.test(prefer) });
    pending++; setOffline(true);
    if (!/return=representation/.test(prefer)) return respond(null, method === "POST" ? 201 : 204);
    const idEq = u.searchParams.get("id"), rows = method === "POST" ? [].concat(body || []) : method === "PATCH" ? [{ ...(idEq?.startsWith("eq.") ? { id: idEq.slice(3) } : {}), ...(body || {}) }] : [];
    const one = /vnd\.pgrst\.object/.test(hdr(init, "Accept"));
    return respond(JSON.stringify(one ? (rows[0] ?? null) : rows), method === "POST" ? 201 : 200);
  }
  // --- sending the queue once the connection is back ---
  function flush() {
    if (flushing) return flushing;
    flushing = (async () => {
      const mine = (await queueAll()).filter(o => o.user === who() && !o.failed);
      if (!mine.length) { pending = 0; return; }
      let sent = 0;
      for (const o of mine) {
        const { data } = await sb.auth.getSession();
        const token = data?.session?.access_token; if (!token) break;
        const prefer = String(o.prefer || "").split(",").map(x => x.trim()).filter(x => x && !/^return=/.test(x)).concat("return=minimal").join(",");
        let res;
        try { res = await realFetch(o.url, { method: o.method, headers: { apikey: cfg.SUPABASE_ANON_KEY, Authorization: "Bearer " + token, "Content-Type": "application/json", Prefer: prefer },
          body: o.body == null ? undefined : JSON.stringify(o.body) }); }
        catch { break; }   // still offline: try again later
        if (res.ok) { await queueDel(o.n); sent++; }
        else { let m = ""; try { const j = await res.json(); m = j.message || j.hint || ""; } catch { /* ignore */ } await queuePut({ ...o, failed: true, error: (m || "Error " + res.status).slice(0, 300) }); }
      }
      await count();
      if (sent) { toast(pending ? `Saved ${sent} change${sent > 1 ? "s" : ""} made offline. ${pending} still waiting.` : failed || sent === 1 ? `Saved ${sent} change${sent > 1 ? "s" : ""} made offline.` : `All ${sent} changes made offline are now saved.`); if (!document.querySelector(".sheet-wrap")) setTimeout(route, 200); }
      if (failed) toast(`${failed} change${failed > 1 ? "s" : ""} made offline couldn't be saved. Tap the bar at the top to see ${failed > 1 ? "them" : "it"}.`, true);
    })().finally(() => { flushing = null; });
    return flushing;
  }
  async function count() { const all = (await queueAll()).filter(o => o.user === who()); pending = all.filter(o => !o.failed).length; failed = all.filter(o => o.failed).length; paint(); }
  // --- the bar at the top: offline / waiting / couldn't save ---
  let offline = !navigator.onLine;
  function setOffline(v) { offline = v; paint(); }
  function paint() {
    let bar = document.getElementById("offbar");
    const show = offline || pending || failed;
    if (!show) { if (bar) bar.remove(); document.body.classList.remove("has-offbar"); return; }
    if (!bar) { bar = document.createElement("button"); bar.type = "button"; bar.id = "offbar"; bar.className = "offbar"; bar.onclick = showQueue; document.body.appendChild(bar); }
    document.body.classList.add("has-offbar");
    bar.classList.toggle("bad", !!failed && !offline);
    bar.textContent = offline
      ? `Offline · showing saved info${pending ? ` · ${pending} change${pending > 1 ? "s" : ""} waiting to save` : " · changes save when you're back"}`
      : failed ? `${failed} offline change${failed > 1 ? "s" : ""} couldn't be saved · tap to see` : `Saving ${pending} change${pending > 1 ? "s" : ""} made offline…`;
    document.documentElement.style.setProperty("--offbar-h", bar.offsetHeight + "px");
  }
  const NAMES = { attendance: "Attendance", students: "Student", families: "Family", invoices: "Invoice", gradings: "Grading", leads: "Enquiry", classes: "Class", messages: "Message",
    announcements: "Announcement", guardians: "Parent details", student_profiles: "Student profile", student_skills: "Syllabus progress", class_bookings: "Booking", events: "Event" };
  async function showQueue() {
    const all = (await queueAll()).filter(o => o.user === who());
    if (!all.length) { toast(offline ? "You're offline. Anything you change will save when you're back online." : "Everything's saved."); return; }
    const verb = { POST: "Added", PATCH: "Changed", DELETE: "Deleted" };
    sheet("Changes made offline", `<p class="note">${offline ? "These are saved on this device and will be sent as soon as you're back online." : ""}</p>
      <ul class="offq">${all.map(o => `<li><b>${esc(verb[o.method] || o.method)}: ${esc(NAMES[o.table] || o.table.replace(/_/g, " "))}</b> <span class="muted">${esc(new Date(o.t).toLocaleString("en-AU", { dateStyle: "medium", timeStyle: "short" }))}</span>
        ${o.failed ? `<br><span class="bad-t">Couldn't be saved: ${esc(o.error || "")}</span> <button type="button" class="btn ghost small" data-offdrop="${o.n}">Discard</button> <button type="button" class="btn ghost small" data-offretry="${o.n}">Try again</button>` : ""}</li>`).join("")}</ul>`,
      async () => { if (navigator.onLine) await flush(); }, navigator.onLine ? "Send now" : "OK");
    document.querySelectorAll("[data-offdrop]").forEach(b => b.onclick = async () => { if (!confirm("Discard this change? It won't be saved.")) return; await queueDel(Number(b.dataset.offdrop)); b.closest("li").remove(); count(); });
    document.querySelectorAll("[data-offretry]").forEach(b => b.onclick = async () => { const o = all.find(x => x.n === Number(b.dataset.offretry)); if (o) { delete o.failed; delete o.error; await queuePut(o); } document.querySelector(".sheet-wrap")?.remove(); await count(); flush(); });
  }
  function start() {
    window.addEventListener("online", () => { setOffline(false); flush(); });
    window.addEventListener("offline", () => setOffline(true));
    document.addEventListener("visibilitychange", () => { if (!document.hidden && navigator.onLine && pending) flush(); });
    setInterval(() => { if (navigator.onLine && pending) flush(); }, 30000);
    count().then(() => { if (navigator.onLine && pending) flush(); });
  }
  // Offline, an expired login can't be refreshed; keep using the saved one so saved pages still open.
  function keepSession(client) {
    const real = client.auth.getSession.bind(client.auth);
    client.auth.getSession = async () => {
      const r = await real();
      if (!r?.data?.session && (r?.error || !navigator.onLine)) { const s = storedSession(); if (s) return { data: { session: s }, error: null }; }
      return r;
    };
  }
  const clearCache = () => tx("cache", "readwrite", st => st.clear()).catch(() => null);
  return { fetch: kcFetch, start, keepSession, clearCache, flush, count, waiting: () => pending };
})();

/* ---------- start ---------- */
function init() {
  const bad = !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY || /PASTE_/.test(cfg.SUPABASE_URL + cfg.SUPABASE_ANON_KEY);
  if (bad || !window.supabase) {
    root.innerHTML = `<div class="auth"><h1>Almost there</h1><p class="muted">Open <b>config.js</b> and paste in your Supabase project URL and anon key, then upload it again.</p></div>`;
    return;
  }
  // A password reset link lands here with "type=recovery" (or our own ?reset=1). Show "Choose a new password"
  // straight away, even if you were logged out, instead of the login screen.
  recovering = /type=recovery/.test(location.hash + location.search) || /[?&]reset=1/.test(location.search);
  sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, { global: { fetch: (...a) => OFF.fetch(...a) } });
  OFF.keepSession(sb); OFF.start();
  sb.auth.onAuthStateChange((event, session) => {
    const id = session?.user?.id || null;
    if (event === "PASSWORD_RECOVERY") recovering = true;
    if (recovering) { uid = id; ctx = null; setTimeout(viewNewPassword, 0); return; }
    if (id !== uid) { uid = id; ctx = null; setTimeout(route, 0); }
  });
  window.addEventListener("hashchange", route);
  // Closing the app or tab with changes not saved: the browser asks "Leave site?".
  window.addEventListener("beforeunload", e => { if (unsaved().length) { e.preventDefault(); e.returnValue = ""; } });
  // Tapping anywhere on a date or time field opens the calendar/clock, not just the little icon.
  document.addEventListener("click", e => {
    const i = e.target.closest('input[type="date"], input[type="time"]');
    if (i && !i.disabled && !i.readOnly && typeof i.showPicker === "function") { try { i.showPicker(); } catch { /* some browsers only allow it on direct taps */ } }
  });
  // Every password box gets a "Show" button so people can check what they typed before signing up.
  const addEyes = () => document.querySelectorAll('input[type="password"]:not([data-eye]), input[data-eye-shown]:not([data-eye])').forEach(i => {
    if (i.id === "k-pin") return;   // the kiosk exit PIN stays hidden
    i.setAttribute("data-eye", "1");
    const w = document.createElement("span"); w.className = "pw-wrap"; i.parentNode.insertBefore(w, i); w.appendChild(i);
    const b = document.createElement("button"); b.type = "button"; b.className = "pw-eye"; b.textContent = "Show"; b.setAttribute("aria-label", "Show password");
    b.onclick = () => { const show = i.type === "password"; i.type = show ? "text" : "password"; b.textContent = show ? "Hide" : "Show"; b.setAttribute("aria-label", show ? "Hide password" : "Show password"); i.focus(); };
    w.appendChild(b);
  });
  try { new MutationObserver(addEyes).observe(document.body, { childList: true, subtree: true }); } catch { /* ignore */ }
  // Things pinned under the top bar (settings search, page contents) sit just below it, whatever its height.
  const syncTopH = () => { const t = document.querySelector("header.top"); document.documentElement.style.setProperty("--top-h", (t ? Math.round(t.getBoundingClientRect().height) : 0) + "px"); };
  try { new ResizeObserver(syncTopH).observe(document.body); } catch { /* old browsers: things just scroll */ }
  window.__syncTopH = syncTopH; syncTopH();
  window.addEventListener("hashchange", () => setTimeout(syncTopH, 50));
  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => { /* optional */ });
  watchForUpdates();
  route();
}

// ---------- back links go back to where you came from ----------
// Pages used to have a fixed back link (e.g. Follow-ups always said "‹ Home", even when opened from More).
// We remember the pages visited in this tab; a page's back link then returns to the one you came from.
const navTrail = [];
function trackNav(h) {
  const n = navTrail.length;
  if (n >= 2 && navTrail[n - 2] === h) navTrail.pop();          // went back
  else if (navTrail[n - 1] !== h) { navTrail.push(h); if (navTrail.length > 40) navTrail.shift(); }
}
const BACK_LABELS = { home: "Home", more: "More", settings: "Settings", students: "People", checkin: "Check-in", classes: "Training", payments: "Payments",
  inbox: "Messages", "belt-check": "Belt check", families: "Families", leads: "Leads", forms: "Forms", gradings: "Grading", "grading-day": "Grading day", setup: "Setup guide", alerts: "Notifications",
  reports: "Reports", "parent-access": "Give parents access", emails: "Emails sent", news: "Announcements", "follow-ups": "Follow-ups", onboard: "New student", bill: "Create invoices",
  student: "Student", family: "Family", invoice: "Invoice", lead: "Lead", library: "Library", events: "Events", syllabus: "Syllabus", shop: "Shop", help: "Help" };
const pageOfHash = h => String(h || "").replace(/^#\//, "").split(/[/?#]/)[0] || "home";
// Every page that isn't on the tab bar gets one clear Back button at the top. It returns to the page you came from,
// or to the page above it if you arrived from somewhere else (a link in an email, a bookmark).
const TOP_PAGES = new Set(["home", "checkin", "students", "classes", "more", "leads", "families", "forms", "grading", "gradings", "events", "syllabus", "homework", "library", "kiosk", "poster", "certificate", "join", "signup", "trial", "form", "paid", "p", "members"]);
const BACK_PARENT = { student: "#/students", family: "#/families", lead: "#/leads", "form-edit": "#/forms", response: "#/forms", onboard: "#/home", invoice: "#/payments", bill: "#/payments",
  shop: "#/payments", "grading-day": "#/gradings", "belt-check": "#/students", "follow-ups": "#/home", news: "#/home", alerts: "#/home", setup: "#/home", inbox: "#/more",
  "org-session": "#/org", org: "#/more/club", "cert-design": "#/settings/certs", import: "#/settings/data" };
function backParent(h) {
  const [pg, id] = String(h || "").replace(/^#\//, "").split(/[/?#]/);
  if (pg === "settings" && id && id !== "subscribed") return `#/more/${hubOfSetting(id)}`;
  if (pg === "more" && id) return "#/more";
  return BACK_PARENT[pg] || "#/more";
}
function fixBackLinks() {
  const v = document.getElementById("view"); if (!v || !v.firstElementChild) return;
  const h = location.hash || "#/home", pg = pageOfHash(h);
  // a More bundle (#/more/money) isn't a tab page, so it gets a Back button
  if (TOP_PAGES.has(pg) && !(pg === "more" && /^#\/more\/./.test(h))) { v.querySelector(":scope > .backbtn[data-auto]")?.remove(); return; }
  let a = v.querySelector(".backbtn") || [...v.querySelectorAll("a.back, a.link, a.backlink, button.backlink")].slice(0, 3).find(x => x.classList.contains("back") || /^\s*‹/.test(x.textContent));
  if (!a) {   // pages with no back link of their own
    a = document.createElement("a"); a.dataset.auto = "1"; v.prepend(a);
  }
  if (a.dataset.done === h) return;
  a.dataset.done = h;
  const prev = navTrail[navTrail.length - 2], cur = navTrail[navTrail.length - 1];
  const target = prev && prev !== cur && pageOfHash(prev) !== "login" ? prev : backParent(h);
  if (a.tagName === "A") { a.setAttribute("href", target); if (target === prev) a.dataset.came = "1"; else delete a.dataset.came; }
  a.className = "backbtn" + (a.classList.contains("no-print") ? " no-print" : "");
  a.removeAttribute("style");
  a.innerHTML = `${ico("back")}<span>Back</span>`;
  a.setAttribute("aria-label", "Back");
  // a page-heading back link sits above the heading on its own line
  if (a.parentElement?.classList.contains("page-h")) a.parentElement.before(a);
}
// Tapping such a back link steps back in history (no new page in the history, scroll position kept).
document.addEventListener("click", e => {
  const a = e.target.closest?.("a[data-came]"); if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey) return;
  if (navTrail[navTrail.length - 2] === a.getAttribute("href")) { e.preventDefault(); history.back(); }
});
new MutationObserver(() => { cancelAnimationFrame(fixBackLinks._r); fixBackLinks._r = requestAnimationFrame(() => { fixBackLinks(); window.__syncTopH?.(); }); }).observe(document.documentElement, { childList: true, subtree: true });

let recovering = false, mfaPassed = null;
async function route() {
  if (recovering) return viewNewPassword();
  try {
    if (leaveGuard && location.hash !== leaveGuard.hash) {
      // Leaving a page with changes not saved: stay put and ask first.
      const items = unsaved(), to = location.hash || "#/home";
      if (items.length) { history.replaceState(null, "", leaveGuard.hash); askLeave(items, () => { location.hash = to; }); return; }
      leaveGuard = null;
    }
    trackNav(location.hash || "#/home");
    setTimeout(feedbackButton, 300);
    const [page, id, extra] = (location.hash || "#/home").split("?")[0].split("#").slice(0, 2).join("#").slice(2).split("/");
    const anchor = (location.hash.split("?")[0].split("#")[2] || "").replace(/[^\w-]/g, "");
    if (anchor) setTimeout(() => document.getElementById(anchor)?.scrollIntoView({ behavior: "smooth", block: "start" }), 600);
    const hq = new URLSearchParams(location.hash.split("?")[1] || "");
    document.querySelectorAll(".sheet-wrap").forEach(x => x.remove());   // close any open panel when the page changes
    // Public pages: no login needed.
    if (page === "signup") return viewSignup(id, extra);
    if (page === "form") return viewFillForm(id);
    if (page === "paid") return viewPaidClaim(id, extra);
    if (page === "trial") return viewTrial(id);
    if (page === "join" && !(await sb.auth.getSession()).data.session) return viewJoin();
    if (page === "push-keys") return viewPushKeys();

    const { data: { session } } = await sb.auth.getSession();
    uid = session?.user?.id || null;
    if (!session) return viewAuth(page === "here" ? "parent" : undefined);
    if (mfaPassed !== uid) {
      const a = await sb.auth.mfa.getAuthenticatorAssuranceLevel().catch(() => ({ data: null }));
      if (a.data && a.data.nextLevel === "aal2" && a.data.currentLevel !== "aal2") return viewMfaCode();
      mfaPassed = uid;
    }
    if (!ctx || ctx.uid !== uid) {
      const staffQ = () => sb.from("staff").select("school_id, role, schools(*)").eq("user_id", uid).maybeSingle();
      let { data, error } = await staffQ();
      if (error && /role/.test(error.message)) ({ data, error } = await sb.from("staff").select("school_id, schools(*)").maybeSingle());   // database not upgraded yet
      if (error) {
        if (isAuthError(error)) return signInAgain();
        if (isNetError(error)) throw new Error("Failed to fetch");
        return viewAuth(undefined, "Could not load your account: " + error.message);
      }
      if (!data) {
        // Invited as an instructor? Join that dojo now.
        const inv = await sb.rpc("accept_staff_invite");
        if (!inv.error && inv.data) { ({ data } = await staffQ()); if (data) toast(`Welcome to ${data.schools?.name || "the team"}!`); }
      }
      const who = session.user.email || (session.user.phone ? showPhone(normPhone("+" + session.user.phone)) : "");
      if (data && data.schools) ctx = { uid, email: who, school: data.schools, role: data.role || "owner" };
      else {
        // Not dojo staff: a parent, or someone about to set up a dojo.
        const pd = await loadOverview();   // falls back to older versions if the database isn't upgraded yet
        if (pd.error) {
          if (isAuthError(pd.error)) return signInAgain("parent");
          if (isNetError(pd.error)) throw new Error("Failed to fetch");
          if (/PGRST202|Could not find the function/i.test((pd.error.code || "") + " " + pd.error.message)) return viewNeedUpgrade();
          return viewLoadProblem(pd.error.message);
        }
        ctx = { uid, email: who, parent: pd.data }; parentClub = (pd.data?.students || []).find(k => k.school?.club_type)?.school?.club_type || "dojo";
      }
    }
    if (hq.get("paid")) toast("Thank you! Your payment went through. It can take a minute to show as paid.");
    if (hq.get("autopay")) toast("Automatic payments are set up. Invoices will be paid on their due date.");
    if (ctx.parent) {
      if (hq.get("paid") || hq.get("autopay")) { const pd = await loadOverview(); if (!pd.error) ctx.parent = pd.data; }
      if (page === "new-dojo") return viewSetup();
      if (page === "join") return viewWelcome("join");
      setTimeout(maybeA2hs, 2500);
      return ctx.parent.students.length || ctx.parent.invoices.length ? viewParent(ctx.parent, page === "p" ? id : page === "here" ? "home" : null, extra) : viewWelcome();
    }
    if ((ctx.school.schema_version || 0) < 18) return viewNeedUpgrade();
    await ensureHols().catch(() => { kcHols = kcHols || []; });
    if (page === "members") return viewParent(null, id);
    if (!schoolActive(ctx.school)) return viewPaywall();
    if (page === "form-preview") return viewFillForm(null, id);
    if (page === "kiosk") return viewKiosk();
    if (page === "poster") return viewPoster();
    if (page === "certificate") return viewCertificate(id, extra);
    if (page === "join" || page === "here") { location.replace("#/home"); return; }
    // Instructors don't see money.
    if (!isOwner() && ["payments", "invoice", "bill", "reports", "import", "shop"].includes(page)) { location.replace("#/home"); return; }
    const area = { student: "students", families: "students", family: "students", leads: "students", lead: "students",
      forms: "students", onboard: "students", "form-edit": "students", response: "students", invoice: "more", bill: "more", "org-session": "more", shop: "more", payments: "more", settings: "more", homework: "classes", events: "classes", org: "more", "follow-ups": "home", news: "home", "parent-access": "more", emails: "more",
      grading: "classes", "belt-check": "students", gradings: "classes", "grading-day": "classes", syllabus: "classes", library: "classes", reports: "more", inbox: "more", import: "more", "cert-design": "more", alerts: "home", setup: "home", help: "more" }[page] || page;
    shell(area); setTimeout(updateStaffBell, 1200); setTimeout(maybeA2hs, 2500);
    if (page === "settings" && id === "subscribed") toast("Thanks for subscribing! It can take a minute to show as active.");
    ({ home: () => viewHome(), "follow-ups": () => viewHome("follow"), news: () => viewHome("news"), more: () => id ? viewHub(id) : viewMore(), "org-session": () => viewOrgSession(id), "parent-access": viewParentAccess, emails: viewEmails, reports: viewReports, gradings: viewGradingDays, "grading-day": () => viewGradingDay(id), syllabus: () => viewSyllabus(id),
       checkin: viewCheckin, students: () => viewStudents(id), student: () => viewStudent(id, extra), families: viewFamilies, family: () => viewFamily(id),
       grading: viewGrading, "belt-check": viewBeltCheck, leads: viewLeads, lead: () => viewLead(id), classes: viewClasses, payments: viewPayments,
       forms: viewForms, "form-edit": () => viewFormEdit(id), response: () => viewResponse(id), onboard: viewOnboard,
       bill: viewBill, library: () => viewLibrary(id), inbox: () => viewInbox(id), import: viewImport,
       invoice: () => viewInvoice(id, extra), settings: () => viewSettings(id), "cert-design": viewCertDesign, alerts: viewAlerts, setup: viewSetupGuide, help: viewHelp, homework: viewHomework, shop: viewShop, events: viewEvents, org: viewOrg }[page] || viewHome)();
  } catch (e) {
    console.error(e);
    const offline = !navigator.onLine || /fetch|network/i.test(String(e.message || e));
    root.innerHTML = offline
      ? `<div class="auth"><h1>You're offline</h1><p class="muted">This page hasn't been opened on this device yet, so there's nothing saved to show. Pages you've opened before work offline, and changes you make save when you're back online. Check your Wi-Fi or mobile data, then try again.</p><p style="margin-top:10px"><a class="btn ghost" href="#/home">Home</a></p><p style="margin-top:14px"><button class="btn" onclick="location.reload()">Try again</button></p></div>`
      : `<div class="auth"><h1>Something went wrong</h1><p class="muted">${esc(e.message || e)}</p><p style="margin-top:14px"><button class="btn ghost" onclick="location.reload()">Reload</button></p></div>`;
  }
}



// ---------- updates: an app left open in the background picks up a new build when it's opened again ----------
let kcBuild = null, kcBuildChecked = 0;
async function currentBuild() {
  try { const t = await fetch("sw.js?check=" + Date.now(), { cache: "no-store" }).then(r => r.ok ? r.text() : ""); return (t.match(/kyuconnect-shell-v\d+/) || [])[0] || null; } catch { return null; }
}
async function checkForUpdate() {
  if (Date.now() - kcBuildChecked < 60000) return;
  kcBuildChecked = Date.now();
  const b = await currentBuild();
  if (!b) return;
  if (!kcBuild) { kcBuild = b; return; }
  if (b === kcBuild) return;
  kcBuild = b;
  let dirty = []; try { dirty = typeof unsaved === "function" ? unsaved() : []; } catch { dirty = []; }
  if (!dirty.length) { location.reload(); return; }
  toast("A new version of " + APP + " is ready. Save your changes, then pull down or reopen the app to get it.");
}
function watchForUpdates() {
  if (location.protocol !== "https:") return;
  checkForUpdate();
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") checkForUpdate(); });
  setInterval(() => { if (document.visibilityState === "visible") checkForUpdate(); }, 15 * 60 * 1000);
}


/* ---------- two-step login (authenticator app) ---------- */
function viewMfaCode(msg = "") {
  root.innerHTML = `<div class="auth"><img src="icon-192.png" alt="" width="64" height="64" class="logo"><h1>Two-step login</h1>
    <p class="muted">Open your authenticator app (Google Authenticator, Microsoft Authenticator, 1Password…) and enter the 6-digit code for <b>${esc(APP)}</b>.</p>
    <form id="mfa-f"><label>6-digit code<input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength="7" required placeholder="123 456" autofocus></label>
      <div class="actions"><button class="btn" type="submit">Continue</button><button type="button" class="btn ghost" id="mfa-out">Sign out</button></div></form>
    <p id="msg" class="form-msg" role="alert">${esc(msg)}</p>
    <p class="note" style="margin-top:18px">Lost your phone or changed apps? Email <a href="mailto:${esc(SUPPORT)}">${esc(SUPPORT)}</a> from your account's email address and we'll reset it after checking it's you.</p></div>`;
  document.getElementById("mfa-out").onclick = () => signOutNow();
  const f = document.getElementById("mfa-f");
  f.onsubmit = guard(async e => {
    e.preventDefault();
    const code = f.code.value.replace(/\D/g, "");
    if (code.length !== 6) { document.getElementById("msg").textContent = "Enter all 6 digits."; return; }
    const { data } = await sb.auth.mfa.listFactors();
    const factor = (data?.totp || []).find(x => x.status === "verified");
    if (!factor) { mfaPassed = uid; return route(); }
    const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
    if (error) { document.getElementById("msg").textContent = /invalid|expired/i.test(error.message) ? "That code didn't work. Codes change every 30 seconds: try the newest one." : error.message; f.code.value = ""; f.code.focus(); return; }
    mfaPassed = uid; ctx = null; route();
  });
}

async function fillMfaBox() {
  const box = document.getElementById("mfa-box"); if (!box) return;
  const { data, error } = await sb.auth.mfa.listFactors();
  if (error) { box.innerHTML = `<p class="sub-h">Two-step login</p><p class="note">Couldn't check two-step login: ${esc(error.message)}</p>`; return; }
  const all = data?.all || [], on = all.find(x => x.factor_type === "totp" && x.status === "verified");
  if (on) {
    box.innerHTML = `<p class="sub-h">Two-step login <span class="tag ok">On</span></p>
      <p class="note">Signing in needs your password <b>and</b> a code from your authenticator app. Added ${fmtDate((on.created_at || "").slice(0, 10))}.</p>
      <div class="actions"><button type="button" class="btn ghost small" id="mfa-off">Turn off two-step login</button></div>`;
    document.getElementById("mfa-off").onclick = guard(async () => {
      if (!confirm("Turn off two-step login? Anyone with your password could then sign in without your phone.")) return;
      const r = await sb.auth.mfa.unenroll({ factorId: on.id });
      if (r.error) { toast(/aal2|AAL2/i.test(r.error.message) ? "Sign out and back in with your code first, then try again." : r.error.message, true); return; }
      await sb.auth.refreshSession().catch(() => {});
      toast("Two-step login is off"); fillMfaBox();
    });
    return;
  }
  box.innerHTML = `<p class="sub-h">Two-step login <span class="tag">Off</span></p>
    <p class="note">Recommended for owners. Signing in will need your password <b>and</b> a 6-digit code from a free authenticator app on your phone, so a stolen password alone can't get into your club. Free, and takes about a minute.</p>
    <div class="actions"><button type="button" class="btn small" id="mfa-on">Turn on two-step login</button></div>`;
  document.getElementById("mfa-on").onclick = guard(async () => {
    // clear any half-finished set-up first
    for (const x of all.filter(x => x.status !== "verified")) await sb.auth.mfa.unenroll({ factorId: x.id }).catch(() => {});
    const { data: en, error: e1 } = await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: `${APP} ${new Date().toISOString().slice(0, 16)}`, issuer: APP });
    if (e1) { toast(e1.message, true); return; }
    box.innerHTML = `<p class="sub-h">Set up two-step login</p>
      <ol class="mfa-steps">
        <li>Install a free authenticator app if you don't have one: <b>Google Authenticator</b> or <b>Microsoft Authenticator</b>.</li>
        <li>In the app, tap <b>+</b> and scan this code. On this phone? Copy the key instead and choose “Enter a setup key”.</li>
      </ol>
      <div class="mfa-qr"><img src="${esc(en.totp.qr_code)}" alt="QR code for your authenticator app" width="180" height="180"></div>
      <p class="note" style="text-align:center">Setup key: <code class="mfa-key">${esc((en.totp.secret || "").replace(/(.{4})/g, "$1 ").trim())}</code> <button type="button" class="linkbtn" id="mfa-copy">Copy</button></p>
      <p class="note" style="margin:10px 0 0">3. Type the 6-digit code the app shows to finish.</p>
      <form id="mfa-verify" class="bar" style="margin-top:8px"><input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required placeholder="6-digit code from the app" aria-label="6-digit code from your authenticator app" style="margin-top:0"><button class="btn small" type="submit">Turn on</button></form>
      <p class="note"><button type="button" class="linkbtn" id="mfa-cancel">Cancel set-up</button></p>`;
    document.getElementById("mfa-copy").onclick = () => copy(en.totp.secret || "");
    document.getElementById("mfa-cancel").onclick = guard(async () => { await sb.auth.mfa.unenroll({ factorId: en.id }).catch(() => {}); fillMfaBox(); });
    const vf = document.getElementById("mfa-verify");
    vf.onsubmit = guard(async ev => {
      ev.preventDefault();
      const code = vf.code.value.replace(/\D/g, "");
      if (code.length !== 6) { toast("Enter the 6 digits from the app.", true); return; }
      const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: en.id, code });
      if (error) { toast(/invalid|expired/i.test(error.message) ? "That code didn't work. Try the newest code in the app." : error.message, true); vf.code.value = ""; return; }
      mfaPassed = uid;
      toast("Two-step login is on. Next time you sign in, have your phone handy.");
      fillMfaBox();
    });
  });
}

/* ---------- icons: simple line drawings, coloured by the text around them ---------- */
const VIDEOS_URL = cfg.VIDEOS_URL || "https://www.youtube.com/channel/UCWXDnOPw5Tgxy--036z7rvA";
const ICONS = {
  video: '<path d="M3.5 6.5a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/><path d="M10 9v6l5-3z" fill="currentColor"/>',
  home: '<path d="M3.5 10.5 12 3.5l8.5 7V20a1 1 0 0 1-1 1H15v-6H9v6H4.5a1 1 0 0 1-1-1z"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12.4 2.7 2.7L16.2 9.4"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20.5a6.5 6.5 0 0 1 13 0M16 4.7a3.5 3.5 0 0 1 0 6.6M18 14.2a6.5 6.5 0 0 1 3.5 6.3"/>',
  calendar: '<rect x="3" y="4.5" width="18" height="16.5" rx="2.5"/><path d="M3 10h18M8 2.5v4M16 2.5v4"/>',
  grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.8"/>',
  card: '<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 10h19M6.5 15h4"/>',
  invoice: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  sliders: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
  chat: '<path d="M20.5 12a8.5 8.5 0 0 1-12.2 7.6L3.5 21l1.4-4.5A8.5 8.5 0 1 1 20.5 12z"/>',
  chart: '<path d="M3.5 20.5h17M6.5 17v-5M11.5 17V7M16.5 17v-8"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.2a2.5 2.5 0 1 1 3.4 2.3c-.6.3-1 .8-1 1.5v.5"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
  bell: '<path d="M6 16v-5a6 6 0 1 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  out: '<path d="M14.5 4H18a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3.5M10 16l-4-4 4-4M6 12h10"/>',
  megaphone: '<path d="M3.5 10v4a1 1 0 0 0 1 1H7l6 4.5v-15L7 9H4.5a1 1 0 0 0-1 1zM17 9a4 4 0 0 1 0 6"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20.5h7M10 17h4"/>',
  belt: '<path d="M2.5 9h19v5h-19zM10 14l-2 6.5M14 14l2 6.5"/><rect x="10" y="8" width="4" height="7" rx="1"/>',
  book: '<path d="M4.5 5.5a2.5 2.5 0 0 1 2.5-2.5h12.5v15H7a2.5 2.5 0 0 0-2.5 2.5zM4.5 20V5.5M8.5 7.5h7"/>',
  clipboard: '<rect x="5" y="4.5" width="14" height="16.5" rx="2"/><path d="M9 3h6v3H9zM9 11h6M9 15h4"/>',
  bag: '<path d="M5 8h14l-1.2 12.5H6.2zM9 8V6.5a3 3 0 0 1 6 0V8"/>',
  userplus: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20.5a6.5 6.5 0 0 1 13 0M19 8v6M16 11h6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  forms: '<path d="M6 3h8l4 4v14H6zM14 3v4h4M9 13h6M9 17h6"/>',
  leads: '<path d="M4 6.5h16v11H4z"/><path d="m4 7 8 6 8-6"/>',
  building: '<path d="M4.5 21V5a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v16M14.5 9h4a1 1 0 0 1 1 1v11M2.5 21h19M8 8h3M8 12h3M8 16h3"/>',
  tablet: '<rect x="5" y="2.5" width="14" height="19" rx="2.5"/><path d="M11 18h2"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  alert: '<path d="M12 3.5 2.5 20h19z"/><path d="M12 10v4.5"/><circle cx="12" cy="17.3" r=".6" fill="currentColor"/>',
  star: '<path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z"/>',
  upload: '<path d="M12 15.5V4M7.5 8.5 12 4l4.5 4.5M4 15v4.5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V15"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  chev: '<path d="m9.5 6 6 6-6 6"/>',
  back: '<path d="m14.5 6-6 6 6 6"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 7 8.5 6 8.5-6"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20.5 20.5-4.5-4.5"/>',
  pin: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 8.5-8.5M16 7l2.5 2.5M14 9l2 2"/>'
};
const ico = n => `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n] || ""}</svg>`;


/* ---------- a plain-words guide to giving parents access, with live counts ---------- */
async function viewParentAccess() {
  const v = loading(), url = appUrl();
  const [studs, gs] = await Promise.all([
    fetchAll(() => sb.from("students").select("id,family_id").eq("active", true).order("id")).catch(() => []),
    q(sb.from("guardians").select("family_id,student_id")).catch(() => [])]);
  const famOk = new Set(gs.filter(g => g.family_id).map(g => g.family_id)), stuOk = new Set(gs.filter(g => g.student_id).map(g => g.student_id));
  const linked = studs.filter(x => (x.family_id && famOk.has(x.family_id)) || stuOk.has(x.id)).length, total = studs.length;
  const step = (n, t, body) => `<li class="pa-step"><span class="pa-n">${n}</span><div><b>${t}</b>${body}</div></li>`;
  v.innerHTML = `<div class="page-h"><a class="back" href="#/more">${ico("back")}More</a><h1>Give parents access</h1></div>
    <p class="muted page-sub">Parents get their own members page: belt progress, attendance, the timetable, invoices and messages to you. They sign in with a code sent to their email. There's no password to forget.</p>
    ${total ? `<section class="card pa-status${linked < total ? " todo" : ""}"><span class="trow-ic${linked >= total ? " ok" : ""}">${ico(linked >= total ? "check" : "users")}</span>
      <span><b>${linked} of ${total} active students</b> have a parent who can sign in.${linked < total ? ` <a href="#/students">Give the rest access</a>` : " Everyone's set up."}</span></section>` : ""}

    <h3 class="sec-h">Fastest: many families at once</h3>
    <ol class="card pa-steps">
      ${step(1, "Open People", `<p>Tap <b>People</b> at the bottom of the screen.</p>`)}
      ${step(2, "Tap Select", `<p>It's next to the search box. Tick the students whose parents should get access, or tap <b>Select all</b>.</p>`)}
      ${step(3, "Tap 👪 Give parent access", `<p>In the bar at the bottom. It uses the parent email already on each family or student, and shows you who has no email yet.</p>`)}
      ${step(4, "Tick “Email them the sign-in steps”", `<p>Then tap the button. Each parent gets an email explaining how to sign in.</p>`)}
    </ol>
    <a class="btn" href="#/students">${ico("users")}Go to People</a>

    <h3 class="sec-h">One student or family</h3>
    <ol class="card pa-steps">
      ${step(1, "Open the student or family", `<p>Tap the student in <b>People</b>, or open their family under <b>People › Families</b>.</p>`)}
      ${step(2, "Find Parent access near the top", `<p>Type the parent's email and tap <b>Give access</b>. To add both parents, separate the emails with a comma. A family shares one members page.</p>`)}
      ${step(3, "Tap Send login steps", `<p>It opens an email to the parent with the steps below, ready to send.</p>`)}
    </ol>
    <a class="btn ghost" href="#/families">Open Families</a>

    <h3 class="sec-h">What the parent does</h3>
    <ol class="card pa-steps">
      ${step(1, "Open the app", `<p>Go to <b>${esc(url)}</b>${cfg.ANDROID_APP_URL ? `, or install the ${esc(APP)} app from Google Play` : ""}.</p>`)}
      ${step(2, "Tap Parents", `<p>Then enter the email address you added for them.</p>`)}
      ${step(3, "Enter the code", `<p>We email them a 6-digit code. They type it in and they're in.</p>`)}
    </ol>
    <div class="actions"><button type="button" class="btn ghost" data-copy="${esc(url)}">Copy the sign-in link</button><a class="btn ghost" href="#/members">${ico("eye")}See what parents see</a></div>

    <h3 class="sec-h">If something goes wrong</h3>
    <div class="card pa-faq">
      <p><b>“That email isn't set up”:</b> the email they typed doesn't match the one you added. Check the spelling on the family's page.</p>
      <p><b>The code didn't arrive:</b> ask them to check junk, spam or Promotions, and wait a minute before asking for another.</p>
      <p><b>They see the wrong children:</b> check which family the students are in. Parents see every child in their family.</p>
      <p><b>Take access away:</b> open the student or family, then tap <b>Remove</b> next to that email under Parent access.</p>
    </div>`;
  v.onclick = e => { const c = e.target.closest("[data-copy]"); if (c) copy(c.dataset.copy); };
}


/* ---------- a record of every email the app has sent for the club ---------- */
const EMAIL_KINDS = { invite: "Staff invite", invoice: "Invoice", reminder: "Reminder", message: "Message", announcement: "Announcement", progress: "Progress",
  cancellation: "Cancellation", chat: "Chat alert", "trial follow-up": "Trial follow-up" };
async function viewEmails() {
  if (!isOwner()) { location.replace("#/more"); return; }
  const v = loading();
  let rows = [], done = false, kind = "", text = "";
  const PAGE = 200;
  async function more() {
    let qy = sb.from("email_log").select("*").order("sent_at", { ascending: false }).order("id", { ascending: false }).range(rows.length, rows.length + PAGE - 1);
    const got = await q(qy);
    rows = rows.concat(got); done = got.length < PAGE;
  }
  try { await more(); } catch (e) {
    v.innerHTML = `<div class="page-h"><a class="back" href="#/more">${ico("back")}More</a><h1>Emails sent</h1></div><div class="card"><p class="muted">The email record isn't set up yet${/email_log/.test(e.message || "") ? " (the database needs the Build 34 update)" : ": " + esc(e.message)}.</p></div>`;
    return;
  }
  const draw = () => {
    const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const shown = rows.filter(r => (!kind || (kind === "failed" ? r.status === "failed" : r.kind === kind)) && words.every(w => (r.to_email + " " + r.subject).toLowerCase().includes(w)));
    const days = new Map(); shown.forEach(r => { const d = r.sent_at.slice(0, 10); if (!days.has(d)) days.set(d, []); days.get(d).push(r); });
    const kinds = [...new Set(rows.map(r => r.kind))];
    const failedN = rows.filter(r => r.status === "failed").length;
    v.querySelector("#em-chips").innerHTML = [["", "All"], ...kinds.map(k => [k, EMAIL_KINDS[k] || k]), ...(failedN ? [["failed", `Didn't send (${failedN})`]] : [])]
      .map(([k, l]) => `<button type="button" data-k="${esc(k)}" class="${k === kind ? "on" : ""}">${esc(l)}</button>`).join("");
    v.querySelector("#em-list").innerHTML = shown.length ? [...days.entries()].map(([d, list]) => `<h3 class="sec-h">${esc(fmtDate(d))}<span class="sec-link muted" style="color:var(--muted)">${list.length}</span></h3>
      <div class="card tlist">${list.map(r => `<div class="trow em-row${r.status === "failed" ? " warn" : ""}"><span class="trow-ic">${ico(r.kind === "invoice" || r.kind === "reminder" ? "invoice" : r.kind === "announcement" ? "megaphone" : r.kind === "chat" ? "chat" : "mail")}</span>
        <span class="trow-t"><b>${esc(r.subject || "(no subject)")}</b><small>${esc(r.to_email)} · ${esc(EMAIL_KINDS[r.kind] || r.kind)} · ${new Date(r.sent_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}${r.status === "failed" ? ` · <span class="em-fail">Didn't send</span>` : ""}</small></span></div>`).join("")}</div>`).join("")
      : `<div class="card"><p class="muted">${rows.length ? "No emails match." : "No emails sent yet. Invoices, reminders, messages and announcements you send by email will be listed here."}</p></div>`;
    v.querySelector("#em-more").hidden = done || !!words.length || !!kind;
  };
  v.innerHTML = `<div class="page-h"><a class="back" href="#/more">${ico("back")}More</a><h1>Emails sent</h1></div>
    <p class="muted page-sub">Every email ${esc(APP)} has sent for ${esc(ctx.school.name)}: invoices, reminders, messages, announcements and more. Emails you send from your own mail app aren't included.</p>
    <div class="set-search"><span class="set-search-ic">${ico("search")}</span><input type="search" id="em-q" placeholder="Search by email address or subject" aria-label="Search emails sent"></div>
    <div class="seg em-chips" id="em-chips" role="group" aria-label="Show"></div>
    <div id="em-list"></div>
    <div class="actions" style="justify-content:center"><button type="button" class="btn ghost" id="em-more">Show older emails</button></div>`;
  v.querySelector("#em-q").oninput = e => { text = e.target.value; draw(); };
  v.querySelector("#em-chips").onclick = e => { const b = e.target.closest("[data-k]"); if (b) { kind = b.dataset.k; draw(); } };
  v.querySelector("#em-more").onclick = guard(async () => { await more(); draw(); });
  draw();
}

/* ---------- the More page: everything that isn't on the tab bar ---------- */
// The More page's items, shared with the Settings search so each page can find the other's things.
function moreItems() {
  const owner = isOwner();
  // Most used first. "Top" items are the big tiles at the top of More.
  return [
    ["Top", "chat h-purple", "#/inbox", "Messages", "Parents' questions and the dojo chat", "messages message chat inbox parents reply"],
    owner && ["Top", "card h-green", "#/payments", "Payments", "Invoices, who owes what, and payments in", "invoice invoices paid unpaid overdue owe owing money payments received"],
    ["Top", "clock h-amber", "#/follow-ups", "Follow-ups", "Missing students, birthdays and milestones", "follow ups followups missing absent birthdays milestones retention"],
    ["Top", "megaphone h-red", "#/news", "Announcements", "News for parents on the members page", "announcements announce news post notice"],
    ["Top", "belt h-amber", "#/belt-check", "Belt check", "Everyone grouped by belt; fix belts in a few taps", "belt belts rank ranks check fix move wrong import grade kyu"],
    owner && ["Top", "chart h-teal", "#/reports", "Reports", "Members, attendance and money over time", "reports report statistics stats attendance income revenue members growth"],
    owner && ["Money", "invoice h-green", "#/bill", "Create invoices", "Bill everyone on a plan in one go", "bill billing invoice invoices term fees charge"],
    owner && ["Money", "bag h-green", "#/shop", "Shop", "Uniforms, gear and grading fees", "shop store uniform gi gear gloves pads sell products"],
    ["Club", "key h-blue", "#/parent-access", "Give parents access", "How parents sign in to see their child's progress", "parents parent access login invite emails members page"],
    owner && ["Club", "mail h-blue", "#/emails", "Emails sent", "A record of invoices, reminders and messages emailed", "emails email sent log record reminders delivered bounced"],
    ["Help", "video h-red", VIDEOS_URL, "Video guides", "Step-by-step videos for every part of the app, on YouTube", "videos video youtube guides tutorials how to help watch learn"]
  ].filter(Boolean).map(([grp, ic, href, t, sub, k]) => ({ grp, ic, href, t, sub, ext: /^https?:/.test(href), text: `${t} ${sub} ${k}`.toLowerCase() }));
}
// Settings sections for searching from the More page. Settings saves what it actually shows for this login; this is the fallback.
const SET_INDEX = { school: ["Club details & statistics", "Your dojo's name and numbers at a glance"], grading: ["Grading", "When students are ready, stripes and the grading fee"],
  certs: ["Certificates", "Your certificate design and who signs it"], locations: ["Locations", "More than one hall or dojo"], org: ["Organisation", "Linked clubs and shared announcements"],
  social: ["Social media", "Your pages, for Post to socials"], fees: ["Fees and payments", "Usual fee, how members pay, and automatic invoices"], plans: ["Membership plans", "A price for each kind of membership"],
  payonline: ["Online payments", "Parents pay by card or direct debit, and autopay"], subscription: ["Subscription", "Your plan and student limit"], members: ["Parents and dojo chat", "How parents sign in, and the dojo chat"],
  online: ["Sign-up form and waiver", "Online sign-ups, free trial bookings and your waiver"], trials: ["Free trial follow-ups", "Automatic emails after someone tries a class"], checkin: ["Self check-in", "A tablet at the door, or a QR code poster"],
  staff: ["Staff logins", "Give instructors their own login"], instructors: ["Instructors and pay", "Who teaches each class, and their rate"], look: ["Appearance", "Light or dark colours"],
  notify: ["Notifications", "What shows under the bell, and which emails go out"], account: ["Your login", "Your name, email, password and two-step login"], data: ["Import, Xero and backups", "Bring members across, export for your accountant, download backups"],
  support: ["Help and support", "Contact us, or read the privacy policy"] };
const SET_KEYS = { school: "name club dojo statistics stats numbers students families ages", grading: "belts belt ranks rank kyu dan colours colors stripes kids adults grades grading fee syllabus ready",
  fees: "fee fees payment pay bank payid cash card eftpos invoice invoices automatic billing", plans: "membership plans plan price prices classes allowed limit per week fortnight month term pass upgrade",
  online: "signup sign-up sign up waiver trial booking form website embed link", members: "parents parent members page chat messages notifications login",
  checkin: "self check-in checkin kiosk tablet qr poster", staff: "instructors instructor staff logins invite team roles", data: "import export xero backup backups csv gymdesk revolutionise spreadsheet accountant",
  certs: "certificate certificates template design signature sign print download",
  payonline: "online payments pay now card direct debit autopay automatic payments stripe connect", trials: "trial trials follow up followup emails convert conversion leads",
  locations: "location locations hall halls venue address branch", instructors: "instructor instructors pay rate hours wages cover covers", subscription: "subscription kyuconnect plan billing stripe price limit upgrade",
  account: "password email login name sign out signout logout delete account remove two-step 2fa authenticator", notify: "notifications notification bell alerts emails email messages",
  social: "social media socials facebook instagram tiktok twitter x youtube post hashtags share", support: "help contact support privacy policy feedback setup guide video videos youtube tutorials", org: "organisation organization branches affiliated head club linked",
  look: "appearance theme dark light colours colors mode" };
const SET_ICONS = { school: "home h-red", grading: "belt h-amber", certs: "trophy h-amber", locations: "pin h-red", org: "building h-red", social: "megaphone h-red", fees: "card h-green", plans: "clipboard h-green", payonline: "invoice h-green", subscription: "star h-green",
  members: "users h-blue", online: "forms h-blue", trials: "leads h-blue", checkin: "tablet h-blue", staff: "userplus h-purple", instructors: "user h-purple", look: "moon h-slate", notify: "bell h-slate", account: "key h-slate", data: "upload h-teal", support: "help h-slate" };
function settingsIndex() {
  try { const c = JSON.parse(localStorage.getItem("kc-set-index") || "null"); if (c && c.sid === ctx.school.id && c.role === (ctx.role || "owner") && c.items?.length) return c.items; } catch { /* ignore */ }
  const keys = isOwner() ? Object.keys(SET_INDEX) : ["members", "org", "notify", "look", "account", "support"];
  return keys.map(k => ({ k, t: SET_INDEX[k][0], l: SET_INDEX[k][1], text: `${SET_INDEX[k].join(" ")} ${SET_KEYS[k] || ""}`.toLowerCase() }));
}
const searchHit = (text, q) => { const w = q.trim().toLowerCase().split(/\s+/).filter(Boolean); return !w.length || w.every(x => text.includes(x)); };
const icHue = ic => { const [n, h] = String(ic).split(" "); return [n, h ? " " + h : ""]; };
const tRow = (ic, href, t, sub, extra = "") => `<a class="trow" href="${href}"${/^https?:/.test(href) ? ' target="_blank" rel="noopener"' : ""}${extra}><span class="trow-ic${icHue(ic)[1]}">${ico(icHue(ic)[0])}</span><span class="trow-t"><b>${esc(t)}</b>${sub ? `<small>${esc(sub)}</small>` : ""}</span><span class="chev">${ico("chev")}</span></a>`;

// Little counts on the More tiles: unread messages, overdue invoices, students missing.
async function moreBadges(v) {
  const set = (href, n, warn) => { const b = v.querySelector(`[data-badge="${href}"]`); if (b && n) { b.textContent = n > 99 ? "99+" : n; b.hidden = false; b.classList.toggle("warn", !!warn); } };
  const [threads, reads] = await Promise.all([sb.from("threads").select("id,kind,last_at,last_from_staff").order("last_at", { ascending: false }).limit(50).then(r => r.data || []),
    sb.from("thread_reads").select("*").then(r => r.data || [])]);
  set("#/inbox", threads.filter(t => unreadOf(t, reads)).length);
  if (isOwner()) set("#/payments", await sb.from("invoices").select("id", { count: "exact", head: true }).is("paid_on", null).eq("draft", false).lt("due_on", todayIso()).then(r => r.count || 0), true);
}
// More is split into a few bundles ("hubs"). Each opens a page with the everyday pages for that area first, then its settings.
const HUBS = [
  { k: "money", t: "Money", ic: "card h-green", sub: "Payments, invoices, plans, fees and your subscription", pages: ["#/payments", "#/bill", "#/shop", "#/emails"], set: ["fees", "plans", "payonline", "subscription"] },
  { k: "members", t: "Members and sign-ups", ic: "users h-blue", sub: "New students, sign-up form, parent access, self check-in", pages: ["#/onboard", "#/parent-access", "#/follow-ups"], set: ["online", "trials", "members", "checkin"] },
  { k: "grading", t: "Belts and grading", ic: "belt h-amber", sub: "Belt ranks, stripes, grading fee and certificates", pages: ["#/belt-check"], set: ["grading", "certs"] },
  { k: "club", t: "Club and staff", ic: "home h-red", sub: "Club details, locations, organisation, staff and socials", pages: ["#/reports", "#/org"], set: ["school", "locations", "org", "staff", "instructors", "social"] },
  { k: "you", t: "You and the app", ic: "sliders h-slate", sub: "Your login, notifications, import and backups, help", pages: [VIDEOS_URL, "#/setup"], set: ["account", "notify", "look", "data", "support"] }];
const hubOfSetting = k => (HUBS.find(h => h.set.includes(k)) || HUBS[HUBS.length - 1]).k;
const EXTRA_PAGES = { "#/onboard": ["userplus h-blue", "New student", "Send a joining link or show the QR code"], "#/org": ["building h-red", "Organisation", "Linked clubs, announcements and combined sessions"],
  "#/setup": ["clipboard h-slate", "Setup guide", "The steps to get your club running"] };
function hubRows(hub) {
  const items = moreItems(), set = settingsIndex();
  const pages = hub.pages.map(href => { const m = items.find(i => i.href === href); if (m) return tRow(m.ic, m.href, m.t, m.sub);
    const x = EXTRA_PAGES[href]; return x && (href !== "#/setup" || isOwner()) ? tRow(x[0], href, x[1], x[2]) : ""; }).filter(Boolean);
  const sets = hub.set.map(k => set.find(i => i.k === k)).filter(Boolean).map(i => tRow(SET_ICONS[i.k] || "sliders h-slate", `#/settings/${i.k}`, i.t, i.l));
  return { pages, sets };
}
function viewHub(k) {
  const v = document.getElementById("view"), hub = HUBS.find(h => h.k === k);
  if (!hub) { location.replace("#/more"); return; }
  const { pages, sets } = hubRows(hub), [n, hh] = icHue(hub.ic);
  v.innerHTML = `<div class="page-h"><h1 class="hub-h"><span class="trow-ic${hh}" aria-hidden="true">${ico(n)}</span>${esc(hub.t)}</h1><p class="muted page-sub">${esc(hub.sub)}</p></div>
    ${pages.length ? `<div class="card tlist">${pages.join("")}</div>` : ""}
    ${sets.length ? `<h3 class="sec-h">Settings</h3><div class="card tlist">${sets.join("")}</div>` : ""}
    ${k === "you" ? `<div class="card tlist" style="margin-top:18px"><button type="button" class="trow danger-row" id="hub-out"><span class="trow-ic">${ico("out")}</span><span class="trow-t"><b>Sign out</b><small>${esc(ctx.email || "")}</small></span></button></div>` : ""}`;
  document.getElementById("hub-out")?.addEventListener("click", () => { const it = unsaved(); if (it.length) askLeave(it, signOutNow); else signOutNow(); });
}
function viewMore() {
  const v = document.getElementById("view"), items = moreItems();
  const group = (title, rows) => rows.length ? `<h3 class="sec-h">${title}</h3><div class="card tlist">${rows.join("")}</div>` : "";
  v.innerHTML = `<div class="page-h"><h1>More</h1></div>
    <div class="set-search"><span class="set-search-ic">${ico("search")}</span><input type="search" id="more-q" placeholder="Search, e.g. invoices, belts, password" aria-label="Search More and Settings" autocomplete="off"></div>
    <div id="more-res" hidden></div>
    <div id="more-main">
    <div class="mtiles">${items.filter(i => i.grp === "Top").map(i => { const [n, h] = icHue(i.ic);
      return `<a class="mtile" href="${i.href}"><span class="mtile-ic${h}">${ico(n)}<em class="mbadge" data-badge="${i.href}" hidden></em></span><b>${esc(i.t)}</b><small>${esc(i.sub)}</small></a>`; }).join("")}</div>
    <h3 class="sec-h">Everything else</h3>
    <div class="hubs">${HUBS.filter(h => { const r = hubRows(h); return r.pages.length || r.sets.length; }).map(h => { const [n, hh] = icHue(h.ic);
      return `<a class="hub" href="#/more/${h.k}"><span class="hub-ic${hh}">${ico(n)}</span><span class="hub-t"><b>${esc(h.t)}</b><small>${esc(h.sub)}</small></span><span class="trow-chev" aria-hidden="true">›</span></a>`; }).join("")}</div>
    <div class="card tlist" style="margin-top:18px">${tRow("sliders h-slate", "#/settings", "All settings", "Every setting on one list, with search")}</div>
    <div class="card tlist"><button type="button" class="trow danger-row" id="more-out"><span class="trow-ic">${ico("out")}</span><span class="trow-t"><b>Sign out</b><small>${esc(ctx.email || "")}</small></span></button></div>
    <p class="note" style="text-align:center">${esc(APP)} · Build 63 · <a href="#" data-feedback>Send feedback</a></p></div>`;
  document.getElementById("more-out").onclick = () => { const it = unsaved(); if (it.length) askLeave(it, signOutNow); else signOutNow(); };
  moreBadges(v).catch(() => null);
  const mq = document.getElementById("more-q"), res = document.getElementById("more-res"), main = document.getElementById("more-main");
  const run = () => {
    const q = mq.value.trim();
    main.hidden = !!q; res.hidden = !q;
    if (!q) { res.innerHTML = ""; return; }
    const m = items.filter(i => searchHit(i.text, q)), s = settingsIndex().filter(i => searchHit(i.text, q));
    res.innerHTML = (m.length ? group("More", m.map(i => tRow(i.ic, i.href, i.t, i.sub))) : "")
      + (s.length ? group("Settings", s.map(i => tRow(SET_ICONS[i.k] || "sliders", `#/settings/${i.k}`, i.t, i.l))) : "")
      + (m.length || s.length ? "" : `<p class="muted set-none">Nothing matches that. Try another word, like "invoice", "belts" or "password".</p>`);
  };
  mq.oninput = run;
  mq.onkeydown = e => { if (e.key === "Escape") { mq.value = ""; run(); } if (e.key === "Enter") { const r = res.querySelector(".trow"); if (r) location.hash = r.getAttribute("href"); } };
}

function shell(active) {
  const tabs = [["home", "Home", "home"], ["checkin", "Check-in", "check"], ["students", "People", "users"], ["classes", "Training", "calendar"], ["more", "More", "grid"]];
  const left = trialDaysLeft(ctx.school);
  const banner = left == null ? "" : `<div class="trialbar">Free trial: <b>${left} day${left === 1 ? "" : "s"} left</b>${IN_ANDROID_APP ? "" : ` · <a href="#/settings">Subscribe</a>`}</div>`;
  const pastDue = ctx.school.subscription_status === "past_due" && !ctx.school.comped
    ? `<div class="trialbar warn">Your last subscription payment didn't go through.${IN_ANDROID_APP ? "" : ` <a href="#/settings">Update billing</a>`}</div>` : "";
  root.innerHTML = `<header class="top"><strong>${esc(ctx.school.name)}</strong><span class="hdr-r"><a class="hdr-help" href="#/help" aria-label="How ${esc(APP)} works" title="How it works">${ico("help")}</a>${bellHtml("#/alerts")}</span></header>${banner}${pastDue}
    <main id="view"></main>
    <nav class="tabs t${tabs.length}" aria-label="Main">${tabs.map(([k, l, ic]) => `<a href="#/${k}" class="${k === active ? "on" : ""}" ${k === active ? 'aria-current="page"' : ""}><span class="tab-ic" aria-hidden="true">${ico(ic)}</span>${l}</a>`).join("")}</nav>`;
}
const navRow = (label, items, active) => `<nav class="seg" aria-label="${label}">${items
  .map(([k,l]) => `<a href="#/${k}" class="${k===active?"on":""}" ${k===active?'aria-current="page"':""}>${l}</a>`).join("")}</nav>`;
const subnav = active => navRow("People", [["students","Students"],["leads","Leads"],["families","Families"],["forms","Forms"]], active);
const trainNav = active => navRow("Training", [["classes","Classes"],["grading","Grading"],["gradings","Grading days"],["events","Events"],["syllabus","Syllabus"],["homework","Homework"],["library","Library"]], active);
// The members page data, newest version the database has.
async function loadOverview() {
  let r;
  for (const n of ["guardian_overview_v14", "guardian_overview_v11", "guardian_overview_v10", "guardian_overview"]) { r = await sb.rpc(n); if (!r.error) return r; }
  return r;
}

function viewNeedUpgrade() {
  root.innerHTML = `<div class="auth"><h1>One more step</h1><p class="muted">This version needs a database update. In Supabase open SQL Editor &gt; New query, paste in all of <b>upgrade.sql</b> and press Run. Then reload this page.</p>
    <div class="actions" style="margin-top:16px"><button class="btn" onclick="location.reload()">Reload</button><button class="btn ghost" id="out">Sign out</button></div></div>`;
  document.getElementById("out").onclick = signOutNow;
}

// Sign-in problems, in plain words.
const isAuthError = e => /jwt|token|session|not authenticated|401|PGRST301|PGRST303/i.test(`${e?.code || ""} ${e?.message || ""} ${e?.status || ""}`);
const isNetError = e => !navigator.onLine || /failed to fetch|networkerror|network request|load failed/i.test(String(e?.message || e));
function otpMessage(e, step) {
  const t = String(e?.message || e || ""), secs = (t.match(/after (\d+) seconds?/i) || [])[1];
  if (isNetError(e)) return "You seem to be offline. Check your internet connection and try again.";
  if (secs || /security purposes|rate limit|too many/i.test(t)) return secs
    ? `We've just sent you a code. You can ask for another in ${secs} seconds. Check your spam folder too.`
    : "Too many tries for now. Please wait a few minutes and try again.";
  if (/invalid.*email|unable to validate email|email address.*invalid/i.test(t)) return "That email address doesn't look right. Check it and try again.";
  if (/signups? not allowed|not allowed for otp/i.test(t)) return `That email isn't set up yet. Ask your ${clubWord()} to add it under Parent access.`;
  if (step === "verify") return /expired/i.test(t) ? "That code has expired. Tap Start again to get a new one." : "That code didn't work. Check it (it's the newest email), or tap Start again for a new one.";
  return "We couldn't send the code just now. Please try again in a minute.";
}
// A saved sign-in that no longer works: clear it and ask to sign in again (no scary error).
var authNotice = null;
async function signInAgain(mode) {
  authNotice = { mode, msg: "For your security, please sign in again.", until: Date.now() + 8000 };
  if (mode) { try { localStorage.setItem("login-mode", mode); } catch { /* ignore */ } }
  try { await Promise.race([sb.auth.signOut({ scope: "local" }), new Promise(r => setTimeout(r, 3000))]); } catch { /* ignore */ }
  try { Object.keys(localStorage).filter(k => /^sb-.*-auth-token/.test(k)).forEach(k => localStorage.removeItem(k)); } catch { /* ignore */ }
  ctx = null; uid = null;
  viewAuth(mode);
}
function viewLoadProblem(detail) {
  root.innerHTML = `<div class="auth"><h1>We couldn't load your page</h1><p class="muted">Please try again in a moment. If it keeps happening, let your ${clubWord()} know.</p>
    <p class="note">${esc(detail || "")}</p>
    <div class="actions" style="margin-top:16px"><button class="btn" onclick="location.reload()">Try again</button><button class="btn ghost" id="out">Sign out</button></div></div>`;
  document.getElementById("out").onclick = signOutNow;
}

/* ---------- sign in ---------- */
// Two doors: dojo staff (email + password) and parents (emailed 6-digit code, no password).
function viewAuth(mode, msg) {
  if (authNotice && Date.now() < authNotice.until) { mode = mode || authNotice.mode; msg = msg || authNotice.msg; }
  try { mode = mode || localStorage.getItem("login-mode") || "staff"; } catch { mode = mode || "staff"; }
  const trialLine = IN_ANDROID_APP ? `<p class="note">🎁 Switching from another app? Setup is free: we'll bring your members across.</p>`
    : `<p class="note">${cfg.TRIAL_DAYS || 14} days free, then from ${esc(PLANS[0].price)} a month. No card needed to start.<br>🎁 <b>Free setup:</b> switching from Gymdesk, Revolutionise Sport, Clubworx or a spreadsheet? We'll bring your members across for you.</p>`;
  root.innerHTML = `<div class="auth"><img src="icon-192.png" alt="" width="64" height="64" class="logo"><h1>${esc(APP)}</h1>
    <div class="seg" role="tablist" style="margin:14px 0 18px">
      <button type="button" role="tab" data-mode="staff" aria-selected="${mode === "staff"}" class="${mode === "staff" ? "on" : ""}">Dojo staff</button>
      <button type="button" role="tab" data-mode="parent" aria-selected="${mode === "parent"}" class="${mode === "parent" ? "on" : ""}">Parents</button></div>
    <div id="auth-body"></div>
    <p id="msg" class="form-msg" role="alert">${esc(msg || "")}</p>
    <p class="muted" style="margin-top:24px;font-size:13px">${cfg.PRIVACY_URL ? `<a href="${esc(cfg.PRIVACY_URL)}">Privacy policy</a> · ` : ""}${cfg.SUPPORT_EMAIL ? `<a href="mailto:${esc(cfg.SUPPORT_EMAIL)}">Help</a> · ` : ""}Build 63</p></div>`;
  const body = document.getElementById("auth-body"), m = document.getElementById("msg");
  root.querySelectorAll("[data-mode]").forEach(b => b.onclick = () => { try { localStorage.setItem("login-mode", b.dataset.mode); } catch { /* ignore */ } viewAuth(b.dataset.mode); });

  if (mode === "staff") {
    body.innerHTML = `<form id="f"><label>Email<input type="email" name="email" required autocomplete="email"></label>
      <label>Password<input type="password" name="password" required minlength="8" autocomplete="current-password"></label>
      <div class="actions"><button class="btn" type="submit">Sign in</button><button class="btn ghost" type="button" id="up">Create new account</button></div>
      <button type="button" class="linkbtn" id="forgot" style="margin-top:12px">Forgot password?</button>${trialLine}</form>`;
    const f = document.getElementById("f");
    f.onsubmit = guard(async e => {
      e.preventDefault(); m.textContent = "";
      const { error } = await sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.password.value });
      if (error && /not confirmed/i.test(error.message)) viewConfirmCode(f.email.value.trim(), "#/new-dojo", "staff", true);
      else if (error) m.textContent = error.message;
      else { ctx = null; await route(); }
    });
    document.getElementById("up").onclick = guard(async () => {
      m.textContent = "";
      if (!f.reportValidity()) { m.textContent = "Enter your email and choose a password (8+ characters), then tap Create new account."; return; }
      const { data, error } = await sb.auth.signUp({ email: f.email.value.trim(), password: f.password.value, options: { emailRedirectTo: appUrl() + "#/new-dojo" } });
      if (error) m.textContent = error.message;
      else if (!data.session) viewConfirmCode(f.email.value.trim(), "#/new-dojo", "staff");
      else { ctx = null; location.hash = "#/new-dojo"; await route(); }
    });
    document.getElementById("forgot").onclick = guard(async () => {
      const email = f.email.value.trim();
      if (!email) { m.textContent = "Type your email above first, then tap Forgot password."; return; }
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: appUrl() + "?reset=1" });
      m.style.color = error ? "" : "var(--ok)";
      m.textContent = error ? error.message : `If ${email} has an account, we've emailed a link to set a new password.`;
    });
  } else {
    body.innerHTML = `<p class="note" style="margin:0 0 12px">See your child's belt progress, attendance, invoices and forms. Use the email address your ${clubWord()} has on file. No password needed.</p>
      <form id="pf"><label>Your email<input type="email" name="who" required autocomplete="email" autocapitalize="off"></label>
      <button class="btn" type="submit">Email me a code</button></form>
      <form id="cf" hidden><label>The code we sent you<input name="code" required inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,8}" maxlength="8" placeholder="6 digits"></label>
      <p class="note cf-link">If the email has a sign-in link instead of a code, open the link on this phone or computer.</p>
      <div class="actions"><button class="btn" type="submit">Sign in</button><button class="btn ghost" type="button" id="again">Start again</button></div></form>`;
    const pf = document.getElementById("pf"), cf = document.getElementById("cf");
    let target = null;
    pf.onsubmit = guard(async e => {
      e.preventDefault(); m.style.color = ""; m.textContent = "";
      const raw = pf.who.value.trim();
      target = { email: raw.toLowerCase() };
      const btn = pf.querySelector("button"); btn.disabled = true;
      let error;
      try { ({ error } = await sb.auth.signInWithOtp({ ...target, options: { shouldCreateUser: true } })); }
      catch (x) { error = x; }
      btn.disabled = false;
      if (error) { m.textContent = otpMessage(error, "send"); return; }
      pf.hidden = true; cf.hidden = false; cf.code.focus();
      m.style.color = "var(--ok)";
      m.textContent = `We've emailed a code to ${raw}. It can take a minute; check your spam folder too.`;
    });
    cf.onsubmit = guard(async e => {
      e.preventDefault(); m.style.color = ""; m.textContent = "";
      const code = cf.code.value.replace(/\D/g, "");
      if (code.length < 6) { m.textContent = "The code is 6 numbers long. Check the email and try again."; return; }
      let error;
      try { ({ error } = await sb.auth.verifyOtp({ ...target, token: code, type: "email" })); }
      catch (x) { error = x; }
      if (error) m.textContent = otpMessage(error, "verify");
      else { ctx = null; await route(); }
    });
    document.getElementById("again").onclick = () => viewAuth("parent");
  }
}

function viewNewPassword() {
  if (document.getElementById("np-f")) return;   // already showing
  root.innerHTML = `<div class="auth"><img src="icon-192.png" alt="" width="64" height="64" class="logo"><h1>Choose a new password</h1>
    <p class="muted" id="np-wait">Checking your reset link…</p>
    <form id="np-f" hidden><label>New password (8 or more characters)<input type="password" name="password" required minlength="8" autocomplete="new-password"></label>
    <button class="btn" type="submit">Save new password</button></form>
    <div id="np-bad" hidden><p>This reset link has expired or has already been used. Type your email and we'll send a new one.</p>
      <form id="np-again"><label>Email<input type="email" name="email" required autocomplete="email"></label><button class="btn" type="submit">Email me a new link</button></form></div>
    <p id="msg" class="form-msg"></p><p><button type="button" class="linkbtn" id="np-cancel">Back to sign in</button></p></div>`;
  const msg = document.getElementById("msg"), f = document.getElementById("np-f");
  const leave = () => { recovering = false; history.replaceState(null, "", appUrl() + "#/checkin"); ctx = null; route(); };
  document.getElementById("np-cancel").onclick = () => { recovering = false; history.replaceState(null, "", appUrl()); sb.auth.signOut().finally(() => { uid = null; ctx = null; route(); }); };
  // The link signs you in for a moment so you can set the password; wait for that (up to ~8 seconds).
  (async () => {
    for (let i = 0; i < 16; i++) {
      const { data } = await sb.auth.getSession();
      if (data.session) { document.getElementById("np-wait").hidden = true; f.hidden = false; f.password.focus(); return; }
      await new Promise(r => setTimeout(r, 500));
    }
    document.getElementById("np-wait").hidden = true; document.getElementById("np-bad").hidden = false;
  })();
  f.onsubmit = guard(async e => {
    e.preventDefault(); msg.textContent = "";
    const { error } = await sb.auth.updateUser({ password: f.password.value });
    if (error) { msg.textContent = error.message; return; }
    toast("Password updated. You're signed in."); leave();
  });
  document.getElementById("np-again").onsubmit = guard(async e => {
    e.preventDefault();
    const email = e.target.email.value.trim();
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: appUrl() + "?reset=1" });
    msg.style.color = error ? "" : "var(--ok)";
    msg.textContent = error ? error.message : `If ${email} has an account, we've emailed a new link. Open it on this phone or computer.`;
  });
}

/* ---------- How it works: every part of the app in plain words ---------- */
const GUIDE = [
  { sec: "Every day", items: [
    ["🏠", "Home", "#/home", "Your day at a glance: the next class, trials booked today, new sign-ups, overdue payments and students who haven't been in for a while.", ["Tap Check in on the next class to start.", "Missing students: tap Email or Text to send a \"we miss you\" message."]],
    ["✅", "Check-in", "#/checkin", "Mark who came to class. This builds each student's attendance, which is used for grading readiness and class plans.", ["Pick the class from the tiles (or 📅 Timetable for another day).", "Tap a name to check them in. Tap again to undo.", "Self check-in mode lets students tap their own name on a tablet at the door."]],
    ["💬", "Messages", "#/inbox", "Messages from parents, and your dojo group chat, in one place.", ["Tap a conversation to read and reply.", "Parents message you from their parent page."]] ] },
  { sec: "People", items: [
    ["👥", "Students", "#/students", "Everyone in your club: contact details, belt, attendance, payments and notes.", ["Tap + Add student, or import them all at once (Settings › Import).", "Tap Select to pick several people, then message, bill, archive or put them on hold together.", "Use the filters (Not seen, On hold, Overdue) to find people quickly."]],
    ["🔑", "Give parents access", "#/parent-access", "Let parents sign in to see their child's belt, attendance, invoices and messages. Do many families at once, or one at a time.", ["People › Select › tick students › Give parent access.", "Or open a family and add the parent's email under Parent access."]],
    ["👪", "Families", "#/families", "Brothers and sisters grouped together, so the family gets one invoice and one parent login.", ["Open a student and choose their family, or create a new one."]],
    ["🙋", "Trials and enquiries", "#/leads", "People who've booked a free trial or asked about classes.", ["When they join, tap Make them a student so you don't retype anything."]],
    ["📝", "Forms and waivers", "#/forms", "Sign-up forms, waivers and surveys that parents fill in online.", ["Send a form to a student's parent, or share your sign-up link on your website."]] ] },
  { sec: "Classes and training", items: [
    ["📅", "Classes and timetable", "#/classes", "Your weekly timetable. A class can run on several days (e.g. Mon, Wed and Fri).", ["Tap + Add class and tick the days it runs.", "Tap a class on the timetable to cancel one date, see bookings or set who's teaching."]],
    ["🥋", "Grading", "#/grading", "Who's ready for their next belt, based on classes attended and time since their last grading.", ["Tap Select to record a grading for several students at once.", "Print certificates straight after."]],
    ["🗓️", "Grading days", "#/gradings", "Plan a grading event: invite students, take payment and record results on the day."],
    ["📚", "Syllabus", "#/syllabus", "What each belt needs to know, so students and parents can see their progress."],
    ["🏅", "Certificates", "#/certificate/pick", "Belt certificates with your logo and signature, ready to print or email."] ] },
  { sec: "Money", owner: true, items: [
    ["💳", "Payments", "#/payments", "Every invoice: unpaid, overdue and paid.", ["Tap Select to email, remind or mark several invoices paid at once.", "Tap an invoice to see it or record a payment."]],
    ["🧾", "Create invoices", "#/bill", "Bill everyone for a month, a term, a quarter or a number of classes, in one go."],
    ["📋", "Membership plans", "#/settings/plans", "Your prices: e.g. Kids 2 classes a week, Family, Quarterly. Each plan can be billed every month, quarter or term."],
    ["🔁", "Automatic billing", "#/settings/fees", "Let invoices go out by themselves each month, quarter or term."],
    ["📈", "Reports", "#/reports", "Students joining and leaving, attendance and income over time."] ] },
  { sec: "Setting up", owner: true, items: [
    ["📦", "Import your students", "#/import", "Bring everyone across from another app or a spreadsheet. There's a ready-made Excel template to fill in.", ["Or email us your list and we'll set it up for free."]],
    ["⚙️", "Settings", "#/settings", "Your club details, belts, fees, staff logins, locations and more.", ["Use the search box at the top, e.g. type \"password\" or \"belts\"."]],
    ["🏢", "Organisation", "#/org", "Link branches or affiliated clubs: shared announcements, and shared belts, plans and certificates."] ] },
  { sec: "For parents", items: [
    ["👨‍👩‍👧", "The parent page", "#/settings/members", "Parents log in with their email (no password) to see belts, attendance, invoices and forms, book classes and message you."] ] }];
async function viewHelp() {
  const v = loading(), owner = isOwner();
  const secs = GUIDE.filter(g => owner || !g.owner);
  v.innerHTML = `<h2>How ${esc(APP)} works</h2>
    <p class="muted">Each part of the app in plain words. Tap <b>Open</b> to go there. On any page, a <b>?</b> button explains that part.</p>
    <a class="card video-card" href="${VIDEOS_URL}" target="_blank" rel="noopener"><span class="video-ic">${ico("video")}</span><span><b>Prefer to watch?</b><span class="sub">Step-by-step video guides for every part of ${esc(APP)}, on YouTube</span></span></a>
    <div class="set-search"><input type="search" id="help-q" placeholder="What do you want to do? e.g. invoice, belts, check in" aria-label="Search the guide" autocomplete="off"></div>
    <div class="card help-start"><h3 style="margin-top:0">Getting started, in order</h3><ol>
      <li><a href="#/settings">Settings</a>: your club name and belts.</li><li><a href="#/classes">Classes</a>: add your weekly timetable.</li>
      <li><a href="#/import">Import</a> or <a href="#/student/new">add</a> your students.</li><li><a href="#/checkin">Check in</a> at your next class.</li>
      ${owner ? `<li><a href="#/settings/plans">Membership plans</a>, then <a href="#/bill">create invoices</a>.</li>` : ""}</ol></div>
    <div id="help-list">${secs.map(g => `<section class="help-sec"><h3>${esc(g.sec)}</h3>${g.items.map(([ic, name, href, what, how]) => `
      <div class="card help-item" data-words="${esc((name + " " + what + " " + (how || []).join(" ")).toLowerCase())}">
        <div class="help-top"><span class="help-ic" aria-hidden="true">${ic}</span><div><strong>${esc(name)}</strong><p>${esc(what)}</p></div><a class="btn ghost small" href="${href}">Open</a></div>
        ${how?.length ? `<ul class="help-how">${how.map(h => `<li>${esc(h)}</li>`).join("")}</ul>` : ""}</div>`).join("")}</section>`).join("")}</div>
    <p class="muted" id="help-none" hidden>Nothing matches that. Try another word, or <a href="${esc(mailHref(SUPPORT, `${APP} question`, ""))}">ask us</a>.</p>
    <div class="card"><h3 style="margin-top:0">Still stuck?</h3><p>Email <a href="${esc(mailHref(SUPPORT, `${APP} question`, ""))}">${esc(SUPPORT)}</a> and we'll help, or set things up for you.</p>
      <div class="actions"><button type="button" class="btn ghost small" id="help-tips">💡 Show the tips again</button></div></div>`;
  const qbox = document.getElementById("help-q");
  qbox.oninput = () => { const w = qbox.value.trim().toLowerCase().split(/\s+/).filter(Boolean); let any = 0;
    v.querySelectorAll(".help-item").forEach(el => { const on = w.every(x => el.dataset.words.includes(x)); el.hidden = !on; any += on; });
    v.querySelectorAll(".help-sec").forEach(sc => { sc.hidden = ![...sc.querySelectorAll(".help-item")].some(x => !x.hidden); });
    document.getElementById("help-none").hidden = !!any; };
  document.getElementById("help-tips").onclick = () => { try { Object.keys(localStorage).filter(k => k.startsWith("kc-tip-")).forEach(k => localStorage.removeItem(k)); } catch { /* fine */ } toast("Tips will show again"); };
}

// Instructors invited by a dojo: create a login with the invited email (or sign in), then they join automatically.
function viewJoin() {
  root.innerHTML = `<div class="auth"><img src="icon-192.png" alt="" width="64" height="64" class="logo"><h1>Join your ${clubWord()}</h1>
    <p class="muted">Your ${clubWord()} has invited you to ${esc(APP)}. Use the email address the invitation was sent to.</p>
    <form id="f" style="margin-top:16px"><label>Email<input type="email" name="email" required autocomplete="email"></label>
      <label>Choose a password (8 or more characters)<input type="password" name="password" required minlength="8" autocomplete="new-password"></label>
      <div class="actions"><button class="btn" type="submit">Create my login</button><button class="btn ghost" type="button" id="have">I already have a login</button></div></form>
    <p id="msg" class="form-msg" role="alert"></p></div>`;
  const f = document.getElementById("f"), m = document.getElementById("msg");
  f.onsubmit = guard(async e => {
    e.preventDefault(); m.textContent = "";
    const { data, error } = await sb.auth.signUp({ email: f.email.value.trim(), password: f.password.value, options: { emailRedirectTo: appUrl() + "#/join" } });
    if (error) { m.textContent = error.message; return; }
    if (!data.session) viewConfirmCode(f.email.value.trim(), "#/join", "join");
    else { ctx = null; route(); }
  });
  document.getElementById("have").onclick = guard(async () => {
    m.textContent = "";
    if (!f.reportValidity()) return;
    const { error } = await sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.password.value });
    if (error && /not confirmed/i.test(error.message)) viewConfirmCode(f.email.value.trim(), "#/join", "join", true);
    else if (error) m.textContent = error.message; else { ctx = null; route(); }
  });
}

// After signing up with email + password, Supabase emails a confirmation code (and a link).
// Typing the code here confirms the email and signs in, so nobody gets stuck waiting on a link.
function viewConfirmCode(email, nextHash, back, notYetConfirmed) {
  root.innerHTML = `<div class="auth"><img src="icon-192.png" alt="" width="64" height="64" class="logo"><h1>Check your email</h1>
    <p class="muted">${notYetConfirmed ? "Your email isn't confirmed yet. " : ""}We've emailed a code to <b>${esc(email)}</b>. Type it in below. It can take a minute, so check your spam folder too.</p>
    <form id="cf" style="margin-top:16px"><label>Your code<input name="code" required inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,8}" maxlength="8" placeholder="6 digits"></label>
      <div class="actions"><button class="btn" type="submit">Confirm and continue</button><button class="btn ghost" type="button" id="resend">Send a new code</button></div>
      <p class="note">If the email has a link instead of a code, you can open the link on this phone or computer.</p>
      <button type="button" class="linkbtn" id="back" style="margin-top:12px">Use a different email</button></form>
    <p id="msg" class="form-msg" role="alert"></p></div>`;
  const cf = document.getElementById("cf"), m = document.getElementById("msg");
  if (notYetConfirmed) sendAgain(true);
  cf.code.focus();
  cf.onsubmit = guard(async e => {
    e.preventDefault(); m.style.color = ""; m.textContent = "";
    const code = cf.code.value.replace(/\D/g, "");
    if (code.length < 6) { m.textContent = "The code is 6 numbers long. Check the email and try again."; return; }
    const btn = cf.querySelector("button[type=submit]"); btn.disabled = true;
    let error;
    try { ({ error } = await sb.auth.verifyOtp({ email, token: code, type: "signup" })); }
    catch (x) { error = x; }
    if (error) { try { ({ error } = await sb.auth.verifyOtp({ email, token: code, type: "email" })); } catch (x) { error = x; } }
    btn.disabled = false;
    if (error) { m.textContent = /expired/i.test(String(error.message || error)) ? "That code has expired. Tap Send a new code." : otpMessage(error, "verify").replace("tap Start again", "tap Send a new code").replace("Tap Start again", "Tap Send a new code"); return; }
    ctx = null; location.hash = nextHash; await route();
  });
  async function sendAgain(quiet) {
    let error;
    try { ({ error } = await sb.auth.resend({ type: "signup", email, options: { emailRedirectTo: appUrl() + nextHash } })); }
    catch (x) { error = x; }
    if (quiet && !error) return;
    m.style.color = error ? "" : "var(--ok)";
    m.textContent = error ? otpMessage(error, "send") : `We've sent a new code to ${email}. Use the newest email.`;
  }
  document.getElementById("resend").onclick = guard(() => sendAgain(false));
  document.getElementById("back").onclick = () => back === "join" ? viewJoin() : viewAuth("staff");
}

// Signed in, but not dojo staff and no children linked yet.
function viewWelcome(mode) {
  if (mode === "join") {
    root.innerHTML = `<div class="auth"><h1>Invitation not found</h1><p class="muted">We couldn't find a dojo invitation for <b>${esc(ctx.email)}</b>. Ask the ${clubWord()} owner to invite this exact email address (Settings › Staff logins), then tap Check again.</p>
      <div class="actions" style="margin-top:16px"><button class="btn" id="again">Check again</button><button class="btn ghost" id="out">Sign out</button></div></div>`;
    document.getElementById("again").onclick = () => { ctx = null; route(); };
    document.getElementById("out").onclick = signOutNow;
    return;
  }
  root.innerHTML = `<div class="auth"><h1>Welcome</h1><p class="muted">Signed in as <b>${esc(ctx.email)}</b>.</p>
    <div class="card" style="margin-top:18px"><h3 style="margin-top:0">Are you a parent?</h3>
      <p class="note">We couldn't find any students linked to this email yet. Ask your ${clubWord()} to add <b>${esc(ctx.email)}</b> under Parent access, then tap Check again.</p>
      <div class="actions"><button class="btn" id="again">Check again</button></div></div>
    <div class="card"><h3 style="margin-top:0">Do you run a dojo?</h3>
      <p class="note">Set up your ${clubWord()} to manage students, classes, gradings and payments.${IN_ANDROID_APP ? "" : ` ${cfg.TRIAL_DAYS || 14} days free.`}</p>
      <a class="btn ghost" href="#/new-dojo">Set up my dojo</a></div>
    <button class="btn ghost" id="out">Sign out</button></div>`;
  document.getElementById("again").onclick = () => { ctx = null; route(); };
  document.getElementById("out").onclick = signOutNow;
}

function viewSetup() {
  root.innerHTML = `<div class="auth"><h1>Name your ${clubWord()}</h1><p class="muted" style="margin-bottom:18px">You can change this later in Settings.${IN_ANDROID_APP ? "" : ` Your ${cfg.TRIAL_DAYS || 14}-day free trial starts now.`}</p>
    <form id="f"><label>Dojo name<input name="name" required maxlength="100" placeholder="e.g. Northside Martial Arts"></label>
    ${styleFieldsHtml("art", "sys", "setup-prev")}
    <p class="note">This sets up your belt ranks. You can change any of them later in Settings › Grading.</p>
    <button class="btn" type="submit">Create my dojo</button> <button class="btn ghost" type="button" id="out">Sign out</button></form></div>`;
  const form = document.getElementById("f");
  bindStyleFields(form.art, form.sys, document.getElementById("setup-prev"));
  form.onsubmit = guard(async e => {
    e.preventDefault();
    const sid = await q(sb.rpc("create_school", { school_name: e.target.name.value }));
    if (form.art.value && form.sys.value && sid) {
      try { await saveStyleRanks(sid, null, form.art.value, form.sys.value); } catch (err) { console.warn("Belts not set", err); }
    }
    ctx = null; location.hash = "#/classes"; toast("Welcome! Start by adding your weekly classes."); route();
  });
  document.getElementById("out").onclick = signOutNow;
}

// Trial over or subscription cancelled: data is kept (and readable), changes are paused.
function viewPaywall() {
  const sc = ctx.school, ended = sc.subscription_status === "trialing" ? "Your free trial has ended." : "Your subscription isn't active.";
  root.innerHTML = `<div class="auth"><h1>${esc(sc.name)}</h1>
    ${IN_ANDROID_APP
      ? `<p class="muted">${sc.subscription_status === "trialing" ? "Your free trial has ended." : `This ${clubWord()}'s account isn't active at the moment.`}</p>
         ${isOwner() ? `<div class="actions" style="margin-top:12px"><a class="btn" href="https://kyuconnect.com.au/upgrade" target="_blank" rel="noopener">Choose a plan on our website</a></div>
           <p class="note">Opens kyuconnect.com.au in your browser. Sign in there with ${esc(ctx.email || "the same email")} to choose a plan, then come back to the app.</p>`
         : `<p class="note">Ask the ${clubWord()}'s owner to choose a plan.</p>`}`
      : `<p class="muted">${ended} Choose a plan to keep using ${esc(APP)}. Your students, attendance and payments are all safe; nothing has been deleted.</p>
         <div id="paywall-plans"><p class="muted">Loading plans…</p></div>
         ${sc.stripe_customer ? `<div class="actions" style="margin-top:12px"><button class="btn ghost" id="portal">Manage billing</button></div>` : ""}`}
    <div class="actions" style="margin-top:12px"><button class="btn ghost" id="out">Sign out</button></div>
    <details class="pw-data" style="margin-top:18px"><summary>Your data</summary>
      <p class="note" style="margin-top:8px">Download a copy as spreadsheets you can open in Excel or Google Sheets.</p>
      <div class="actions" style="margin-top:6px"><button type="button" class="btn ghost small" id="ex-s">Students</button><button type="button" class="btn ghost small" id="ex-a">Attendance</button>${isOwner() ? `<button type="button" class="btn ghost small" id="ex-p">Payments</button>` : ""}<button type="button" class="btn ghost small" id="ex-l">Leads</button></div>
      <p class="note" style="margin-top:14px">${isOwner() ? `Don't need ${esc(APP)} any more? Deleting your account removes the ${clubWord()} and everything in it.` : "Deleting your account removes your login only."}</p>
      <div class="actions" style="margin-top:6px"><button type="button" class="btn ghost small danger" id="pw-del">Delete my account and data</button></div></details>
    <p class="note" style="margin-top:18px">Questions? <a href="mailto:${esc(SUPPORT)}">${esc(SUPPORT)}</a></p></div>`;
  bindBackups();
  document.getElementById("pw-del").onclick = guard(() => deleteAccountSheet());
  const portal = document.getElementById("portal"), box = document.getElementById("paywall-plans");
  if (portal) portal.onclick = guard(() => openBilling("portal"));
  if (box) loadUsage().then(u => { box.innerHTML = `<div id="pw-cards">${planCards(sc, u)}</div>` + (u ? `<p class="note">You have ${u.used} active student${u.used === 1 ? "" : "s"} (archived and on-hold students don't count).</p>` : ""); bindPlanCards(document.getElementById("pw-cards"), sc, u); });
  document.getElementById("out").onclick = signOutNow;
}

/* ---------- Settings › Grading › Belt ranks editor ---------- */
// The ranks live as JSON in a hidden textarea, so the Settings unsaved-changes check sees every edit.
function rankStateOf(sc) {
  const r = sc?.ranks || {};
  const prep = list => list.map(x => { const n = normRank(x); return { ...n, o: n.n }; });
  return { kids_on: !!r.kids_on, kids_until: Number(r.kids_until) || 14, style: r.style || "", art: r.art || "",
    adults: prep(r.adults?.length ? r.adults : (sc?.belts || []).map(n => ({ n }))), kids: prep(r.kids || []) };
}
const rankEditorHtml = sc => `<textarea name="ranks_json" hidden>${esc(JSON.stringify(rankStateOf(sc)))}</textarea><div class="rk" id="rk"></div>`;
function bindRankEditor(form) {
  const ta = form.ranks_json, box = form.querySelector("#rk");
  let st = JSON.parse(ta.value), tab = "adults", openI = -1, selecting = false;
  const picked = new Set();
  const list = () => st[tab];
  // Belt names that follow the colours are worked out again after every change (stripes may follow the next belt).
  const relabel = () => ["adults", "kids"].forEach(k => { const res = resolveRanks(st[k]); st[k].forEach((r, i) => { if (r.la) r.l = autoBeltName(res[i]); }); });
  const write = () => { relabel(); ta.value = JSON.stringify(st); if (typeof settingsSaveBar === "function") settingsSaveBar(); };
  const shown = () => resolveRanks(list());
  const rowHtml = (r, i, n, view) => `<details class="rk-row ${picked.has(i) ? "picked" : ""}" data-i="${i}" ${i === openI && !selecting ? "open" : ""}>
    <summary>${selecting ? `<input type="checkbox" class="rk-pick" data-pick="${i}" ${picked.has(i) ? "checked" : ""} aria-label="Select ${esc(r.n || "grade")}">` : ""}<span class="rk-sw">${beltSvg(view, 0, null, 54)}</span><span class="rk-t"><b>${esc(r.n || "New grade")}</b><small>${esc(r.l || "")}</small></span></summary>
    <div class="rk-body">
      <div class="grid2"><label>Grade name<input data-f="n" maxlength="40" value="${esc(r.n)}" placeholder="e.g. 10th Kyu"></label>
        <label>Belt name ${r.la ? `<span class="tag">Matches the colours</span>` : `<button type="button" class="linkbtn" data-auto>Match the colours</button>`}<input data-f="l" maxlength="60" value="${esc(r.l)}" placeholder="e.g. Orange & white"></label></div>
      <div class="rk-cols"><label>Colour<input type="color" data-f="c1" value="${esc(r.c1)}"></label>
        <label>Second colour<span class="rk-two"><input type="checkbox" data-f="has2" ${r.c2 ? "checked" : ""} aria-label="Use a second colour"><input type="color" data-f="c2" value="${esc(r.c2 || "#ffffff")}" ${r.c2 ? "" : "disabled"} aria-label="Second colour"></span></label>
        <label>Two colours as<select data-f="p" ${r.c2 ? "" : "disabled"}>${opt("centre", "Stripe down the middle", r.p)}${opt("half", "Half and half", r.p)}</select></label></div>
      <div class="rk-cols"><label>Stripes on this belt<select data-f="sn">${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(k => opt(String(k), k ? String(k) : "None", String(r.sn))).join("")}</select></label>
        <label>Stripe colour<select data-f="sm" ${r.sn ? "" : "disabled"}>${opt("next", "Same as the next belt", r.sm)}${opt("one", "One colour", r.sm)}</select></label>
        <label class="${r.sm === "one" && r.sn ? "" : "rk-hide"}">Colour<input type="color" data-f="sc" value="${esc(r.sc)}"></label></div>
      <div class="actions"><button type="button" class="btn ghost small" data-mv="-1" ${i ? "" : "disabled"}>Move up</button><button type="button" class="btn ghost small" data-mv="1" ${i < n - 1 ? "" : "disabled"}>Move down</button>
        <button type="button" class="btn ghost small" data-dup>Copy</button><button type="button" class="btn danger small" data-del>Remove</button></div>
    </div></details>`;
  function draw() {
    if (!st.kids_on) tab = "adults";
    const L = list(), V = shown();
    box.innerHTML = `${!st.adults.length && !st.kids.length ? `<div class="rk-start"><b>Choose your martial art and style</b>
        <p class="note">Pick karate (Kyokushin, Shotokan, Goju-ryu…), taekwondo (ITF, WT, ATA), judo, BJJ and more, and we fill in the belts in order. Or add your own one by one.</p>
        <button type="button" class="btn" data-tpl>Choose a belt system</button></div>` : ""}
      <label class="inline-check"><input type="checkbox" data-k="kids_on" ${st.kids_on ? "checked" : ""}>Use separate kids ranks</label>
      ${st.kids_on ? `<label class="rk-age">Students move to the adult ranks at age<input type="number" data-k="kids_until" min="4" max="21" value="${st.kids_until}"></label>` : ""}
      ${st.kids_on ? `<div class="seg rk-tabs" role="group" aria-label="Which ranks">${[["adults", "Adult ranks"], ["kids", "Kids ranks"]].map(([k, l]) => `<button type="button" data-tab="${k}" class="${tab === k ? "on" : ""}">${l} <b>${st[k].length}</b></button>`).join("")}</div>` : ""}
      <div class="rk-head"><p class="note">${tab === "kids" ? `Kids ranks, lowest first. Children use these until they turn ${st.kids_until}.` : "Lowest first. Tap a grade to change its name, colours and stripes."}</p>
        ${L.length ? `<span class="rk-head-btns"><button type="button" class="btn ghost small" data-tpl>Use a template</button><button type="button" class="btn ghost small" data-sel>${selecting ? "Done" : "Select"}</button></span>` : ""}</div>
      ${selecting ? `<div class="rk-bulk"><button type="button" class="linkbtn" data-all>${picked.size === L.length ? "Unselect all" : "Select all"}</button><span><b>${picked.size}</b> selected</span>
        <button type="button" class="btn ghost small" data-bulk="edit" ${picked.size ? "" : "disabled"}>Change</button><button type="button" class="btn danger small" data-bulk="del" ${picked.size ? "" : "disabled"}>Remove</button></div>` : ""}
      <div class="rk-list">${L.map((r, i) => rowHtml(r, i, L.length, V[i])).join("") || `<p class="muted">No grades yet. Choose a belt system above, or add them one by one.</p>`}</div>
      <div class="actions"><button type="button" class="btn ghost small" data-add>+ Add a grade</button>
        ${tab === "kids" ? `<button type="button" class="btn ghost small" data-kidtpl>Make kids levels from the adult ranks</button>` : ""}</div>`;
  }
  const refreshRows = () => { const V = shown(); box.querySelectorAll(".rk-row").forEach(d => { const i = Number(d.dataset.i), r = list()[i];
    d.querySelector(".rk-sw").innerHTML = beltSvg(V[i], 0, null, 54); d.querySelector(".rk-t b").textContent = r.n || "New grade"; d.querySelector(".rk-t small").textContent = r.l || "";
    const li = d.querySelector("[data-f=l]"); if (li && r.la && document.activeElement !== li) li.value = r.l; }); };
  const onEdit = e => {
    const k = e.target.dataset.k;
    if (k) {
      if (k === "kids_on") { st.kids_on = e.target.checked; if (st.kids_on && !st.kids.length) { st.kids = kidsFrom(st.adults).map(r => ({ ...r, o: "" })); toast("Kids levels made from your adult ranks. Change them as you like."); } write(); draw(); return; }
      if (k === "kids_until") st.kids_until = Math.max(4, Math.min(21, Number(e.target.value) || 14));
      write(); return;
    }
    if (e.target.dataset.pick) { const i = Number(e.target.dataset.pick); e.target.checked ? picked.add(i) : picked.delete(i); draw(); return; }
    const f = e.target.dataset.f, det = e.target.closest(".rk-row"); if (!f || !det) return;
    const r = list()[Number(det.dataset.i)];
    if (f === "has2") { r.c2 = e.target.checked ? det.querySelector("[data-f=c2]").value : ""; det.querySelector("[data-f=c2]").disabled = det.querySelector("[data-f=p]").disabled = !e.target.checked; }
    else if (f === "sn" || f === "sm") { r[f] = f === "sn" ? Number(e.target.value) || 0 : e.target.value; write(); draw(); return; }
    else if (f === "l") { r.l = e.target.value; r.la = false; }
    else r[f] = e.target.value;
    write(); refreshRows();
  };
  box.addEventListener("input", onEdit); box.addEventListener("change", onEdit);
  box.addEventListener("toggle", e => { if (e.target.matches?.(".rk-row") && e.target.open) openI = Number(e.target.dataset.i); }, true);
  box.addEventListener("click", e => {
    if (e.target.closest(".rk-pick")) { e.stopPropagation(); return; }
    const b = e.target.closest("button"); if (!b) return;
    const det = b.closest(".rk-row"), i = det ? Number(det.dataset.i) : -1, L = list();
    if (b.dataset.tab) { tab = b.dataset.tab; openI = -1; picked.clear(); draw(); return; }
    if (b.hasAttribute("data-sel")) { selecting = !selecting; picked.clear(); openI = -1; draw(); return; }
    if (b.hasAttribute("data-all")) { if (picked.size === L.length) picked.clear(); else L.forEach((_, k) => picked.add(k)); draw(); return; }
    if (b.hasAttribute("data-tpl")) { templateSheet(); return; }
    if (b.dataset.bulk === "edit") { bulkSheet(); return; }
    if (b.dataset.bulk === "del") { if (!confirm(`Remove ${picked.size} grade${picked.size > 1 ? "s" : ""}? Students on them keep their grade as written until you change their belt.`)) return; st[tab] = L.filter((_, k) => !picked.has(k)); picked.clear(); selecting = false; }
    else if (b.hasAttribute("data-auto")) { L[i].la = true; }
    else if (b.hasAttribute("data-add")) { L.push({ ...RANK_BLANK, c1: L.length ? L[L.length - 1].c1 : "#f4f4f4", o: "" }); openI = L.length - 1; }
    else if (b.hasAttribute("data-kidtpl")) { if (L.length && !confirm("Replace your kids ranks with two levels for each adult grade?")) return; st.kids = kidsFrom(st.adults).map(r => ({ ...r, o: (L.find(x => x.n === r.n) || {}).o || "" })); openI = -1; }
    else if (b.dataset.mv) { const j = i + Number(b.dataset.mv); if (j < 0 || j >= L.length) return; [L[i], L[j]] = [L[j], L[i]]; openI = j; }
    else if (b.hasAttribute("data-dup")) { L.splice(i + 1, 0, { ...L[i], n: L[i].n + " (copy)", o: "" }); openI = i + 1; }
    else if (b.hasAttribute("data-del")) { if (!confirm(`Remove ${L[i].n || "this grade"}? Students on it keep it as written until you change their belt.`)) return; L.splice(i, 1); openI = -1; }
    else return;
    write(); draw();
  });
  // Change several grades at once: colours and stripes.
  function bulkSheet() {
    const f = sheet(`Change ${picked.size} grade${picked.size > 1 ? "s" : ""}`, `
      <p class="note">Only the parts you tick are changed.</p>
      <div class="bulk-opt"><label class="inline-check"><input type="checkbox" name="do_c1">Colour</label><input type="color" name="c1" value="#f08a24"></div>
      <div class="bulk-opt"><label class="inline-check"><input type="checkbox" name="do_c2">Second colour</label><select name="c2mode">${opt("none", "None")}${opt("centre", "Stripe down the middle")}${opt("half", "Half and half")}</select><input type="color" name="c2" value="#ffffff"></div>
      <div class="bulk-opt"><label class="inline-check"><input type="checkbox" name="do_sn">Stripes</label><select name="sn">${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(k => opt(String(k), k ? String(k) : "None")).join("")}</select>
        <select name="sm">${opt("next", "Same as the next belt")}${opt("one", "One colour")}</select><input type="color" name="sc" value="#111111"></div>
      <div class="bulk-opt"><label class="inline-check"><input type="checkbox" name="do_auto">Belt names match the colours</label></div>`, f => {
      const L = list();
      [...picked].forEach(i => { const r = L[i]; if (!r) return;
        if (f.do_c1.checked) r.c1 = f.c1.value;
        if (f.do_c2.checked) { if (f.c2mode.value === "none") r.c2 = ""; else { r.c2 = f.c2.value; r.p = f.c2mode.value; } }
        if (f.do_sn.checked) { r.sn = Number(f.sn.value) || 0; r.sm = f.sm.value; r.sc = f.sc.value; }
        if (f.do_auto.checked) r.la = true; });
      write(); draw(); toast("Grades changed");
    }, "Change grades");
    ["c1", "c2mode", "c2", "sn", "sm", "sc"].forEach(k => f[k].addEventListener("input", () => { const map = { c1: "do_c1", c2mode: "do_c2", c2: "do_c2", sn: "do_sn", sm: "do_sn", sc: "do_sn" }; f[map[k]].checked = true; }));
  }
  // Build grades for a martial art, with your own number of grades and black belts.
  function templateSheet() {
    const art0 = st.art || ART_OF_STYLE[clubType().style] || "karate";
    const f = sheet("Choose your belt system", `
      <label>Martial art<select name="art">${Object.entries(ART_SYSTEMS).map(([k, a]) => opt(k, a.label, art0)).join("")}</select></label>
      <label>Style or organisation<select name="sys"></select></label>
      <div class="tpl-own" hidden>
        <div class="grid2"><label>Coloured grades<input type="number" name="grades" min="1" max="30"></label><label>Black belt (dan) grades<input type="number" name="dans" min="0" max="10"></label></div>
        <div class="grid2"><label>Grades are called<select name="word">${["Kyu", "Gup", "Level", "Grade", "Khan", "Sash"].map(w => opt(w, w)).join("")}${opt("", "Belt colours (White, Blue…)")}</select></label>
          <label class="inline-check" style="align-self:end"><input type="checkbox" name="beginner" checked>Start with a white beginner belt</label></div></div>
      <p class="note tpl-note"></p>
      <p class="flabel">Preview</p><div class="tpl-prev" aria-live="polite"></div>
      <p class="note">Belt orders differ between organisations, so check against yours. You can rename, recolour, add or remove any grade afterwards.</p>`, f => {
      const art = ART_SYSTEMS[f.art.value], sys = art.systems[f.sys.value], target = sys?.kids ? "kids" : tab;
      if (st[target].length && !confirm(`Replace your ${target === "kids" ? "kids" : "adult"} ranks? Students keep their current grade names until you change them.`)) return false;
      const L = st[target], made = (sys ? systemRanks(sys) : buildTemplate(readOwn(f))).map(r => ({ ...r, o: (L.find(x => x.n === r.n) || {}).o || "" }));
      st[target] = made; st.art = f.art.value; if (target === "adults") st.style = f.sys.value;
      if (target === "kids") { st.kids_on = true; tab = "kids"; }
      openI = -1; write(); draw(); toast(target === "kids" ? "Kids ranks filled in. Check them, then tap Save." : "Belts filled in. Check them, then tap Save.");
    }, "Use these belts");
    const readOwn = f => ({ style: ART_SYSTEMS[f.art.value].build, grades: f.grades.value, dans: f.dans.value, word: f.word.value, beginner: f.beginner.checked });
    const current = () => ART_SYSTEMS[f.art.value].systems[f.sys.value];
    const preview = () => {
      const sys = current(), g = sys ? systemRanks(sys) : buildTemplate(readOwn(f));
      f.querySelector(".tpl-own").hidden = !!sys;
      f.querySelector(".tpl-note").textContent = sys?.note || (sys?.kids ? "These go in your kids ranks, so adults keep their own belts." : "");
      f.querySelector(".tpl-prev").innerHTML = g.map(r => `<span class="tpl-r">${beltSvg(r, 0, null, 34)}<span>${esc(r.n)}</span></span>`).join("");
    };
    const fillOwn = () => { const S = STYLES[ART_SYSTEMS[f.art.value].build] || STYLES.custom; f.grades.value = S.grades; f.dans.value = S.dans; f.word.value = S.word; f.beginner.checked = !S.noBeginner; };
    const fillSystems = () => {
      const A = ART_SYSTEMS[f.art.value], keys = Object.keys(A.systems);
      f.sys.innerHTML = keys.map(k => opt(k, A.systems[k].label, f.art.value === st.art && k === st.style ? k : keys[0])).join("") + opt("own", "Build my own (choose how many grades)", keys.length ? "" : "own");
      fillOwn(); preview();
    };
    f.art.onchange = fillSystems; f.sys.onchange = preview;
    ["grades", "dans", "word", "beginner"].forEach(k => { f[k].addEventListener("input", preview); f[k].addEventListener("change", preview); });
    fillSystems();
  }
  form.addEventListener("reset", () => setTimeout(() => { st = JSON.parse(ta.value); openI = -1; selecting = false; picked.clear(); draw(); }, 0));
  // After saving: what's saved becomes each grade's "original" name (renames compare against it).
  form.__ranksSaved = () => { ["adults", "kids"].forEach(k => st[k].forEach(r => { r.o = r.n; })); ta.value = JSON.stringify(st); };
  draw();
}
// Save: tidy and check the ranks, move students (and syllabus items) to renamed grades.
async function saveRanks(f) {
  const st = JSON.parse(f.ranks_json.value);
  for (const [k, word] of [["adults", "adult"], ["kids", "kids"]]) {
    if (k === "kids" && !st.kids_on) continue;
    const L = st[k];
    if (!L.length) throw new Error(`Add at least one ${word} grade`);
    if (L.some(r => !String(r.n || "").trim())) throw new Error(`Give every ${word} grade a name`);
    const names = L.map(r => r.n.trim().toLowerCase());
    if (new Set(names).size !== names.length) throw new Error(`Two ${word} grades have the same name`);
  }
  const ranks = { kids_on: !!st.kids_on, kids_until: st.kids_until, style: st.style || "", art: st.art || "", adults: st.adults.map(normRank), kids: st.kids.map(normRank) };
  const renames = [...st.adults, ...(st.kids_on ? st.kids : [])].filter(r => r.o && r.o !== r.n.trim()).map(r => [r.o, r.n.trim()]);
  for (const [from, to] of renames) {
    await q(sb.from("students").update({ belt: to }).eq("belt", from));
    await q(sb.from("syllabus_items").update({ belt: to }).eq("belt", from));
  }
  return { ranks, belts: [...new Set([...(ranks.kids_on ? ranks.kids : []), ...ranks.adults].map(r => r.n))] };
}

/* ---------- Settings › Club details & statistics ---------- */
async function drawClubStats() {
  const box = document.getElementById("club-stats"); if (!box) return;
  const [studs, famN, cls, att28] = await Promise.all([
    fetchAll(() => sb.from("students").select("id,dob,belt,rank_system,joined,stripes").eq("active", true).order("id")),
    sb.from("families").select("id", { count: "exact", head: true }).then(r => r.count || 0),
    q(sb.from("classes").select("id").eq("active", true)),
    sb.from("attendance").select("id", { count: "exact", head: true }).gte("class_date", addDays(todayIso(), -28)).then(r => r.count || 0)]);
  const R = rankSet(), kids = studs.filter(s => R.kids ? sysOf(s) === "kids" : s.dob && ageOn(s.dob) < 18).length;
  const ages = studs.filter(s => s.dob).map(s => ageOn(s.dob)), avgAge = ages.length ? Math.round(ages.reduce((a, b) => a + b, 0) / ages.length) : null;
  const tile = (n, l) => `<div class="cstat"><b>${n}</b><span>${l}</span></div>`;
  const dist = (list, sys) => list.map(r => ({ r, n: studs.filter(s => s.belt === r.n && (!R.kids || sysOf(s) === sys)).length }));
  const bars = (title, rows) => { const max = Math.max(1, ...rows.map(x => x.n));
    return `<p class="flabel">${title}</p>${rows.map(({ r, n }) => `<div class="bdist"><span class="bdist-b">${beltSvg(r, 0, R.tip, 40)}</span><span class="bdist-n">${esc(r.n)}</span>
      <span class="bdist-bar" aria-hidden="true"><i style="width:${Math.round(n / max * 100)}%"></i></span><b>${n}</b></div>`).join("")}`; };
  box.innerHTML = `<div class="cstats">${tile(studs.length, "active students")}${tile(`${kids} / ${studs.length - kids}`, R.kids ? "kids / adult ranks" : "kids / adults")}
      ${tile(famN, "families")}${tile(cls.length, "classes a week")}${tile(Math.round(att28 / 4), "check-ins a week (last 4 weeks)")}
      ${tile(studs.filter(s => daysAgo(s.joined) <= 90).length, "joined in the last 3 months")}${avgAge != null ? tile(avgAge, "average age") : ""}</div>
    ${bars(R.kids ? "Students on each adult grade" : "Students on each grade", dist(R.adults, "adults"))}${R.kids ? bars("Students on each kids grade", dist(R.kids, "kids")) : ""}
    <p class="note">More in <a href="#/reports">Reports</a>.</p>`;
}

// Settings › Payment methods: how members can pay this dojo (shown on invoices, emails and the members page).
function paymentSettingsHtml(sc) {
  const m = sc.payment_methods || {};
  const on = (k, label, body = "") => `<div class="pm"><label class="inline-check"><input type="checkbox" name="pm_${k}" ${m[k]?.on ? "checked" : ""}><b>${label}</b></label>${body ? `<div class="pm-body">${body}</div>` : ""}</div>`;
  return `<div class="pm-free"><p class="pm-free-h">Free: straight into your bank account <span class="tag ok">No fees</span></p>
    <p class="note" style="margin-top:0">Parents pay by PayID or bank transfer using the invoice number as the reference, then tap "I've paid" in the email or app. You check your bank and confirm in Payments.</p>
    ${on("payid", "PayID", `<div class="grid2"><label>PayID (email, mobile or ABN)<input name="pm_payid_id" value="${esc(m.payid?.id)}" maxlength="100"></label><label>Name it shows<input name="pm_payid_name" value="${esc(m.payid?.name)}" maxlength="80"></label></div>`)}
    ${on("bank", "Bank transfer", `<label>Account name<input name="pm_bank_name" value="${esc(m.bank?.name)}" maxlength="80"></label>
      <div class="grid2"><label>BSB<input name="pm_bank_bsb" value="${esc(m.bank?.bsb)}" maxlength="10" inputmode="numeric"></label><label>Account number<input name="pm_bank_account" value="${esc(m.bank?.account)}" maxlength="20" inputmode="numeric"></label></div>`)}</div>
    <p class="flabel" style="margin-top:14px">Other ways (optional)</p>
    ${on("link", "Pay online (any provider)", `<label>Payment link<input name="pm_link_url" type="url" value="${esc(m.link?.url)}" placeholder="https://…" maxlength="500"></label>
      <label>Button text<input name="pm_link_label" value="${esc(m.link?.label || "Pay online")}" maxlength="40"></label>
      <p class="note">Use the payment page from Square, PayPal, Stripe, Ezidebit or your bank. If your provider's link can include the amount or reference, type <b>{amount}</b> or <b>{invoice}</b> where they go, e.g. <code>https://paypal.me/yourdojo/{amount}</code>.</p>`)}
    ${on("card", "Card or EFTPOS at the dojo")}
    ${on("cash", "Cash at the dojo")}
    <label>Anything else members should know (optional)<textarea name="pm_notes" rows="2" maxlength="500" placeholder="e.g. Please pay by the first class of each term.">${esc(m.notes ?? sc.payment_details ?? "")}</textarea></label>
    <p class="note">Card payments through Stripe are under Settings › Online payments. Card fees come out of what you receive, and since October 2026 they can't be passed on to parents.</p>`;
}
function readPaymentSettings(f) {
  const v = n => f[n] ? f[n].value.trim() : "";
  const url = v("pm_link_url");
  if (f.pm_payid.checked && !v("pm_payid_id")) throw new Error("Type your PayID (email, mobile or ABN), or untick PayID");
  if (f.pm_bank.checked && !(v("pm_bank_bsb") && v("pm_bank_account"))) throw new Error("Type your BSB and account number, or untick Bank transfer");
  if (f.pm_link.checked && !/^https:\/\//.test(url)) throw new Error("The payment link must start with https://");
  return { payment_methods: {
    bank: { on: f.pm_bank.checked, name: v("pm_bank_name"), bsb: v("pm_bank_bsb"), account: v("pm_bank_account") },
    payid: { on: f.pm_payid.checked, id: v("pm_payid_id"), name: v("pm_payid_name") },
    link: { on: f.pm_link.checked, url, label: v("pm_link_label") || "Pay online" },
    card: { on: f.pm_card.checked }, cash: { on: f.pm_cash.checked }, notes: v("pm_notes") } };
}

// Settings › Automatic billing: invoices created (and emailed) for each new month or school term.
function automationSettingsHtml(sc) {
  const b = sc.billing || {}, mode = b.mode || "off", cycle = b.cycle || "month", who = b.who || "selected";
  return `<label>Your state or territory (for school terms and holidays)<select name="school_state">${AU_STATES.map(([k, l]) => opt(k, l, sc.state || "NSW")).join("")}</select></label>
    <p class="note" style="margin-top:-4px">Used by "school terms only" classes, term plans and term billing.</p>
    <div class="checks ab-modes">
      <label><input type="radio" name="ab_mode" value="off" ${mode === "off" ? "checked" : ""}>Off: I'll create invoices myself in Payments</label>
      <label><input type="radio" name="ab_mode" value="review" ${mode === "review" ? "checked" : ""}>Prepare them for me to check and send (drafts)</label>
      <label><input type="radio" name="ab_mode" value="auto" ${mode === "auto" ? "checked" : ""}>Fully automatic: create and email them</label></div>
    <div class="ab-more">
    <p class="flabel">Who gets invoiced automatically</p>
    <div class="checks"><label><input type="radio" name="ab_who" value="selected" ${who === "selected" ? "checked" : ""}><span><b>Only members I turn on</b><span class="sub muted">Open a student and tick "Invoice automatically", or use People › Select › Automatic invoicing for several at once. <span id="ab-count"></span></span></span></label>
      <label><input type="radio" name="ab_who" value="all" ${who === "all" ? "checked" : ""}><span><b>Every active member</b><span class="sub muted">Except anyone on hold.</span></span></label></div>
    <div class="grid2"><label>Bill every<select name="ab_cycle">${BILL_EVERY.map(([k, l]) => opt(k, l, cycle)).join("")}</select></label>
      <label class="ab-days-only">Number of days<input name="ab_cycle_days" type="number" min="1" max="365" value="${b.cycle_days ?? 10}"></label></div>
    <p class="note" style="margin-top:-4px">This is the usual schedule. A plan can have its own (Settings › Membership plans › Billed every), e.g. a weekly or quarterly plan.</p>
    <label>Weekly, fortnightly and custom billing starts on<input name="ab_anchor" type="date" value="${esc(b.anchor || nextMonday())}"></label>
    <p class="note" style="margin-top:-4px">Weekly plans bill on this day of the week, fortnightly plans every second week from it, and custom plans every so many days from it. Each invoice covers the days until the next one.</p>
    <div class="grid2"><label>Day of the month to bill<input name="ab_day" type="number" min="1" max="28" value="${b.day ?? 1}"></label>
      <label>For terms: days before the term starts<input name="ab_days_before" type="number" min="0" max="60" value="${b.days_before ?? 14}"></label></div>
    <div class="grid2"><label>Invoices are due after (days)<input name="ab_due_days" type="number" min="0" max="90" value="${b.due_days ?? 14}"></label>
      <label>Description<input name="ab_desc" maxlength="60" value="${esc(b.description || "Membership fee")}"></label></div>
    <label class="inline-check"><input type="checkbox" name="ab_reminders" ${b.reminders ? "checked" : ""}>Email one reminder when an invoice is overdue by
      <input name="ab_reminder_days" type="number" min="1" max="60" value="${b.reminder_days ?? 7}" class="fee-input" aria-label="Days overdue before reminder"> days</label>
    <label>Replies to invoice emails go to<input name="reply_email" type="email" value="${esc(sc.reply_email || ctx.email || "")}" maxlength="200"></label>
    <p class="note">Automatic invoices use each student's plan amount (or the usual fee), one per family. Emails come from "${esc(sc.name)} via KyuConnect".</p></div>`;
}
function readAutomationSettings(f) {
  const n = (k, d) => { const x = parseInt(f[k].value, 10); return Number.isFinite(x) ? x : d; };
  return { state: f.school_state.value, reply_email: nullIfEmpty(f.reply_email.value),
    billing: { mode: f.ab_mode.value || "off", who: f.ab_who?.value || "selected", cycle: f.ab_cycle.value, cycle_days: Math.min(365, Math.max(1, n("ab_cycle_days", 10))), anchor: f.ab_anchor.value || nextMonday(),
      day: Math.min(28, Math.max(1, n("ab_day", 1))), days_before: n("ab_days_before", 14),
      due_days: n("ab_due_days", 14), description: f.ab_desc.value.trim() || "Membership fee", reminders: f.ab_reminders.checked, reminder_days: n("ab_reminder_days", 7) } };
}

function subscriptionSummary(sc) {
  if (sc.comped) return `<p>Free account: no subscription needed.</p>`;
  const left = trialDaysLeft(sc), st = sc.subscription_status;
  const line = st === "trialing" ? `Free trial: <b>${left} day${left === 1 ? "" : "s"} left</b> (ends ${fmtDate(sc.trial_ends)}).`
    : st === "active" ? `Subscription active${sc.current_period_end ? `, renews ${fmtDate(sc.current_period_end)}` : ""}.`
    : st === "past_due" ? `<span style="color:var(--warn)">Your last payment didn't go through. Stripe will retry; please check your card.</span>`
    : `Subscription cancelled.`;
  const p = planOf(sc.plan), onPlan = ["active", "past_due"].includes(st) && p;
  const top = `<p>${line}</p>${onPlan ? `<p class="stat">Plan: <b>${esc(p.name)}</b>, paid ${sc.billing_interval === "year" ? "yearly" : "monthly"} (${planLimitText(p).toLowerCase()})</p>` : ""}
    ${onPlan && sc.price_locked ? `<p class="note">🏅 Founding member price: locked in for as long as you stay subscribed${sc.billing_interval === "year" ? " on a yearly plan" : ""}.</p>` : ""}<div id="usage-line"></div>`;
  if (IN_ANDROID_APP) return top;
  return `${top}<p class="flabel" id="set-plans-anchor">${onPlan ? "Change plan" : st === "trialing" ? "Choose a plan for when your trial ends" : "Choose a plan"}</p><div id="plan-cards"></div>
    ${sc.stripe_customer ? `<div class="actions" style="margin-top:10px"><button class="btn ghost small" id="sub-portal">Manage billing &amp; invoices</button></div>` : ""}`;
}

/* ---------- members page (parents) ---------- */
// data = guardian_overview() result. Staff can preview it at #/members (shows families linked to their own login email).
/* ---------- members page for parents: Home, Progress, Library, Messages, Me ---------- */
const BELT_COLOURS = [[/white/i, "#f4f4f4"], [/yellow|gold/i, "#f2c230"], [/orange/i, "#f08a24"], [/red/i, "#d63c3c"], [/blue/i, "#2f6fd6"],
  [/green/i, "#2e9e5b"], [/purple|violet/i, "#7d4cc9"], [/brown/i, "#7a4a26"], [/black/i, "#111111"], [/gr[ae]y|silver/i, "#9aa0a6"]];
const beltColour = b => (BELT_COLOURS.find(([r]) => r.test(b || "")) || [null, "#8a8f98"])[1];
const beltSwatch = (b, stripes = 0) => `<span class="belt-sw" style="--belt:${beltColour(b)}" aria-hidden="true">${stripes ? `<i>${"▮".repeat(Math.min(stripes, 6))}</i>` : ""}</span>`;

/* ---------- rank systems: kids and adults, each grade with its own name, colours and stripes ---------- */
// schools.ranks = { kids_on, kids_until, style, adults: [rank], kids: [rank] }
// rank = { n: grade name (e.g. "10th Kyu"), l: belt name (e.g. "Orange & white"), la: belt name follows the colours,
//          c1, c2 (second colour or ""), p: "half" | "centre", sn: stripes on the belt, sm: "one" (one colour) | "next" (the next belt's colour), sc }
const RANK_BLANK = { n: "", l: "", la: true, c1: "#f4f4f4", c2: "", p: "centre", sn: 0, sm: "one", sc: "#111111" };
const normRank = x => ({ n: String(x?.n ?? "").trim().slice(0, 40), l: String(x?.l ?? "").trim().slice(0, 60), la: x?.la === undefined ? !x?.l : x.la !== false,
  c1: x?.c1 || beltColour(x?.n), c2: x?.c2 || "", p: x?.p === "half" ? "half" : "centre", sn: Math.max(0, Math.min(10, Number(x?.sn) || 0)),
  sm: x?.sm === "next" ? "next" : "one", sc: x?.sc || "#111111" });
// Stripes "the same as the next belt" take that belt's main colour.
const resolveRanks = list => list.map((r, i) => r.sm === "next" ? { ...r, sc: (list[i + 1] || r).c1 } : r);
function rankSet(sc = ctx?.school) {
  const r = sc?.ranks || {};
  let adults = (r.adults || []).filter(x => x && x.n).map(normRank);
  if (!adults.length) adults = (sc?.belts || []).map(n => normRank({ n }));
  const kids = r.kids_on ? (r.kids || []).filter(x => x && x.n).map(normRank) : [];
  return { adults: resolveRanks(adults), kids: kids.length ? resolveRanks(kids) : null, until: kids.length ? (Number(r.kids_until) || 14) : null };
}
// Colour names, for belt names that follow the colours chosen.
const COLOUR_NAMES = [["White", "#f4f4f4"], ["Yellow", "#f2c230"], ["Gold", "#d4a017"], ["Orange", "#f08a24"], ["Red", "#d63c3c"], ["Pink", "#e86aa6"],
  ["Purple", "#7d4cc9"], ["Blue", "#2f6fd6"], ["Light blue", "#7fb8f0"], ["Navy", "#1d2f6b"], ["Green", "#2e9e5b"], ["Light green", "#8ccf5a"],
  ["Brown", "#7a4a26"], ["Grey", "#9aa0a6"], ["Black", "#111111"], ["Silver", "#c0c4c8"], ["Maroon", "#7a1f2b"]];
const rgbOf = h => { const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(h || ""); return m ? m.slice(1).map(x => parseInt(x, 16)) : [128, 128, 128]; };
function colourName(hex) {
  const [r, g, b] = rgbOf(hex);
  return COLOUR_NAMES.reduce((best, [n, h]) => { const [R, G, B] = rgbOf(h), d = (r - R) ** 2 * 2 + (g - G) ** 2 * 4 + (b - B) ** 2 * 3; return d < best[1] ? [n, d] : best; }, ["", Infinity])[0];
}
// "Orange & white with 2 black stripes", worked out from the colours (stripe colour already resolved).
function autoBeltName(r) {
  const a = colourName(r.c1), b = r.c2 ? colourName(r.c2) : "";
  const body = !b || b === a ? a : r.p === "centre" ? `${a} with ${b.toLowerCase()} centre` : `${a} & ${b.toLowerCase()}`;
  return body + (r.sn ? ` with ${r.sn > 1 ? r.sn + " " : ""}${colourName(r.sc).toLowerCase()} stripe${r.sn > 1 ? "s" : ""}` : "");
}
// Which ranks a student uses: their own choice, or kids until the changeover age.
function sysOf(s, sc = ctx?.school) {
  const R = rankSet(sc); if (!R.kids) return "adults";
  if (s?.rank_system === "kids" || s?.rank_system === "adults") return s.rank_system;
  const a = s?.dob ? ageOn(s.dob) : null;
  if (a != null) return a < R.until ? "kids" : "adults";
  return R.kids.some(r => r.n === s?.belt) && !R.adults.some(r => r.n === s?.belt) ? "kids" : "adults";
}
const ranksFor = (s, sc = ctx?.school) => { const R = rankSet(sc); return (sysOf(s, sc) === "kids" ? R.kids : R.adults) || R.adults; };
const beltsFor = (s, sc = ctx?.school) => ranksFor(s, sc).map(r => r.n);
const allBelts = (sc = ctx?.school) => { const R = rankSet(sc); return [...new Set([...(R.kids || []), ...R.adults].map(r => r.n))]; };
function rankOf(belt, s, sc = ctx?.school) {
  if (!belt) return null;
  const R = rankSet(sc);
  return ranksFor(s, sc).find(r => r.n === belt) || [...(R.kids || []), ...R.adults].find(r => r.n === belt) || normRank({ n: belt });
}
// The next grade in the student's own system. A child who has just moved to the adult ranks carries on from the same-named grade.
function nextRank(s, sc = ctx?.school) {
  const ranks = ranksFor(s, sc), list = ranks.map(r => r.n);
  let i = list.indexOf(s?.belt);
  // A belt saved before the club renamed its list (e.g. "White", now "Beginner · White"): match it by colour name if only one grade fits.
  if (i < 0 && s?.belt) {
    const b = s.belt.trim().toLowerCase(), hits = ranks.map((r, k) => [r, k]).filter(([r]) => r.n.toLowerCase() === b || (r.l || "").toLowerCase() === b);
    if (hits.length === 1) i = hits[0][1];
  }
  if (i >= 0) return i < list.length - 1 ? list[i + 1] : null;
  return s?.belt ? null : list[0] || null;
}
const rankLabel = (belt, s, sc) => { const r = rankOf(belt, s, sc); return r ? r.n + (r.l && r.l.toLowerCase() !== r.n.toLowerCase() ? " · " + r.l : "") : "No belt"; };
const lum = hex => { const [r, g, b] = rgbOf(hex).map(x => x / 255); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
// Stripes earned between gradings: white on dark belts, black on light ones.
const earnedColour = r => lum(r.c1) > 0.55 ? "#111111" : "#ffffff";
// A small belt drawing: its colours, the stripes that are part of the grade, then stripes earned since the last grading.
function beltSvg(rank, earned = 0, _unused, w = 46) {
  if (!rank) return `<span class="belt-svg belt-none" aria-hidden="true"></span>`;
  const h = Math.round(w * 0.3), c1 = rank.c1, c2 = rank.c2;
  const body = !c2 ? `<rect width="${w}" height="${h}" fill="${esc(c1)}"/>`
    : rank.p === "centre" ? `<rect width="${w}" height="${h}" fill="${esc(c1)}"/><rect y="${h / 3}" width="${w}" height="${h / 3}" fill="${esc(c2)}"/>`
    : `<rect width="${w}" height="${h / 2}" fill="${esc(c1)}"/><rect y="${h / 2}" width="${w}" height="${h / 2}" fill="${esc(c2)}"/>`;
  const bars = [], sn = Math.min(rank.sn || 0, 10), en = Math.min(earned || 0, 10);
  // Up to 10 stripes on the belt plus up to 10 earned: squeeze them closer together when there are a lot.
  const step = Math.min(4.5, (w - 8) / Math.max(1, sn + en)), bw = Math.min(2.6, step * 0.62);
  let x = w - 5;
  for (let i = 0; i < sn; i++, x -= step) bars.push(`<rect x="${x.toFixed(2)}" width="${bw.toFixed(2)}" height="${h}" fill="${esc(rank.sc)}"/>`);
  const t = earnedColour(rank);
  for (let i = 0; i < en; i++, x -= step) bars.push(`<rect x="${x.toFixed(2)}" width="${bw.toFixed(2)}" height="${h}" fill="${t}"/>`);
  return `<svg class="belt-svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><g>${body}${bars.join("")}</g><rect x=".5" y=".5" width="${w - 1}" height="${h - 1}" rx="2" fill="none" stroke="rgba(127,127,127,.55)"/></svg>`;
}
const beltOf = (s, sc = ctx?.school) => beltSvg(rankOf(s?.belt, s, sc), s?.stripes || 0);

/* ---------- grading templates for different martial arts ---------- */
const BC = { white: "#f4f4f4", yellow: "#f2c230", orange: "#f08a24", red: "#d63c3c", blue: "#2f6fd6", green: "#2e9e5b", purple: "#7d4cc9", brown: "#7a4a26", black: "#111111", grey: "#9aa0a6", gold: "#d4a017" };
// word: what a grade is called; down: counts down to 1 (kyu/gup) or up from 1 (levels); colours: lowest to highest.
const STYLES = {
  karate: { label: "Karate (kyu grades)", word: "Kyu", down: true, grades: 10, dans: 1, colours: ["orange", "blue", "yellow", "green", "brown"], danStripes: "gold" },
  judo: { label: "Judo (kyu grades)", word: "Kyu", down: true, grades: 5, dans: 1, colours: ["yellow", "orange", "green", "blue", "brown"] },
  taekwondo: { label: "Taekwondo (gup grades)", word: "Gup", down: true, grades: 10, dans: 1, colours: ["white", "yellow", "green", "blue", "red"] },
  bjj: { label: "Brazilian jiu-jitsu (adult belts)", word: "", grades: 4, dans: 1, colours: ["white", "blue", "purple", "brown"], names: true, noBeginner: true },
  aikido: { label: "Aikido (kyu grades)", word: "Kyu", down: true, grades: 6, dans: 1, colours: ["yellow", "orange", "green", "blue", "brown"] },
  kungfu: { label: "Kung fu (sash levels)", word: "Level", down: false, grades: 8, dans: 1, colours: ["yellow", "orange", "green", "blue", "purple", "brown", "red"] },
  muaythai: { label: "Muay Thai (khan / prajied)", word: "Khan", down: false, grades: 10, dans: 0, colours: ["white", "yellow", "green", "blue", "red", "brown", "black"] },
  custom: { label: "Other (numbered levels)", word: "Level", down: false, grades: 8, dans: 1, colours: ["yellow", "orange", "green", "blue", "purple", "brown"] }
};
const ordinal2 = n => n + (["th", "st", "nd", "rd"][(n % 100 - 20) % 10] || ["th", "st", "nd", "rd"][n % 100] || "th");
// Ready-made belt systems for each martial art. Orders vary between organisations, so every grade stays editable.
// T(name, colour, stripes, { sc: stripe colour (default: the next belt's colour), c2: second colour, p: "centre" | "half" })
const T = (n, c, sn = 0, x = {}) => ({ n, c1: BC[c] || c, sn, sm: x.sc ? "one" : "next", sc: x.sc ? (BC[x.sc] || x.sc) : "#111111", c2: x.c2 ? (BC[x.c2] || x.c2) : "", p: x.p || "centre" });
const DANS = (k, stripe = "gold") => Array.from({ length: k }, (_, i) => T(`${ordinal2(i + 1)} Dan`, "black", stripe ? i + 1 : 0, stripe ? { sc: stripe } : {}));
const KARATE_COMMON = [T("Beginner", "white"), T("9th Kyu", "yellow"), T("8th Kyu", "orange"), T("7th Kyu", "green"), T("6th Kyu", "blue"), T("5th Kyu", "purple"),
  T("4th Kyu", "purple", 1, { sc: "white" }), T("3rd Kyu", "brown"), T("2nd Kyu", "brown", 1, { sc: "white" }), T("1st Kyu", "brown", 2, { sc: "white" }), ...DANS(3)];
const ITF = [T("10th Gup", "white"), T("9th Gup", "white", 1), T("8th Gup", "yellow"), T("7th Gup", "yellow", 1), T("6th Gup", "green"), T("5th Gup", "green", 1),
  T("4th Gup", "blue"), T("3rd Gup", "blue", 1), T("2nd Gup", "red"), T("1st Gup", "red", 1)];
const ART_SYSTEMS = {
  karate: { label: "Karate", build: "karate", systems: {
    kyokushin: { label: "Kyokushin", ranks: [T("Mukyu (beginner)", "white"), T("10th Kyu", "orange"), T("9th Kyu", "orange", 1, { sc: "black" }), T("8th Kyu", "blue"), T("7th Kyu", "blue", 1, { sc: "black" }),
      T("6th Kyu", "yellow"), T("5th Kyu", "yellow", 1, { sc: "black" }), T("4th Kyu", "green"), T("3rd Kyu", "green", 1, { sc: "black" }), T("2nd Kyu", "brown"), T("1st Kyu", "brown", 1, { sc: "black" }), ...DANS(3)] },
    shotokan_kugb: { label: "Shotokan (KUGB order)", ranks: [T("Beginner", "white"), T("9th Kyu", "orange"), T("8th Kyu", "red"), T("7th Kyu", "yellow"), T("6th Kyu", "green"),
      T("5th Kyu", "purple"), T("4th Kyu", "purple", 1, { sc: "white" }), T("3rd Kyu", "brown"), T("2nd Kyu", "brown", 1, { sc: "white" }), T("1st Kyu", "brown", 2, { sc: "white" }), ...DANS(3)] },
    shotokan_jka: { label: "Shotokan (JKA / ISKF order)", ranks: [T("9th Kyu", "white"), T("8th Kyu", "yellow"), T("7th Kyu", "orange"), T("6th Kyu", "green"), T("5th Kyu", "purple"),
      T("4th Kyu", "purple", 1, { sc: "white" }), T("3rd Kyu", "brown"), T("2nd Kyu", "brown", 1, { sc: "white" }), T("1st Kyu", "brown", 2, { sc: "white" }), ...DANS(3)] },
    goju: { label: "Goju-ryu (common order)", ranks: KARATE_COMMON },
    wado: { label: "Wado-ryu (common order)", ranks: [T("Beginner", "white"), T("9th Kyu", "red"), T("8th Kyu", "yellow"), T("7th Kyu", "orange"), T("6th Kyu", "green"), T("5th Kyu", "blue"),
      T("4th Kyu", "purple"), T("3rd Kyu", "brown"), T("2nd Kyu", "brown", 1, { sc: "white" }), T("1st Kyu", "brown", 2, { sc: "white" }), ...DANS(3)] },
    shito: { label: "Shito-ryu (common order)", ranks: KARATE_COMMON } } },
  taekwondo: { label: "Taekwondo", build: "taekwondo", systems: {
    itf: { label: "ITF (tips between colours)", ranks: [...ITF, ...DANS(3, "")] },
    wt: { label: "World Taekwondo / Kukkiwon", ranks: [...ITF, T("1st Poom (under 15)", "red", 0, { c2: "black", p: "half" }), ...DANS(3, "")] },
    ata: { label: "ATA Songahm", ranks: [T("White", "white"), T("Orange", "orange"), T("Yellow", "yellow"), T("Camouflage", "green", 0, { c2: "brown", p: "half" }), T("Green", "green"),
      T("Purple", "purple"), T("Blue", "blue"), T("Brown", "brown"), T("Red", "red"), T("Red and black", "red", 0, { c2: "black", p: "half" }), T("1st Degree Black", "black")] } } },
  judo: { label: "Judo", build: "judo", systems: {
    ja: { label: "Judo Australia (senior kyu grades)", ranks: [T("6th Kyu", "white"), T("5th Kyu", "yellow"), T("4th Kyu", "orange"), T("3rd Kyu", "green"), T("2nd Kyu", "blue"), T("1st Kyu", "brown"), ...DANS(3, "")] } } },
  bjj: { label: "Brazilian jiu-jitsu", build: "bjj", systems: {
    adult: { label: "IBJJF adult belts (16 and over)", ranks: [T("White", "white"), T("Blue", "blue"), T("Purple", "purple"), T("Brown", "brown"), T("Black", "black")], note: "Track the four stripes on each belt with each student's stripes." },
    kids: { label: "IBJJF kids belts (ages 4 to 15)", kids: true, ranks: [T("White", "white"), ...["grey", "yellow", "orange", "green"].flatMap(c => [T(`${colourName(BC[c])} and white`, c, 0, { c2: "white" }), T(colourName(BC[c]), c), T(`${colourName(BC[c])} and black`, c, 0, { c2: "black" })])] } } },
  aikido: { label: "Aikido", build: "aikido", systems: {
    aikikai: { label: "Aikikai (white belt for all kyu grades)", ranks: [T("6th Kyu", "white"), T("5th Kyu", "white"), T("4th Kyu", "white"), T("3rd Kyu", "white"), T("2nd Kyu", "white"), T("1st Kyu", "white"), ...DANS(3, "")] } } },
  kickboxing: { label: "Kickboxing", build: "custom", systems: {
    common: { label: "Common belt order", ranks: ["white", "yellow", "orange", "green", "blue", "purple", "brown", "black"].map(c => T(colourName(BC[c]), c)) } } },
  kravmaga: { label: "Krav Maga", build: "custom", systems: {
    common: { label: "Common belt order", ranks: ["white", "yellow", "orange", "green", "blue", "brown", "black"].map(c => T(colourName(BC[c]), c)) } } },
  kungfu: { label: "Kung fu / wing chun", build: "kungfu", systems: {} },
  muaythai: { label: "Muay Thai", build: "muaythai", systems: {} },
  hapkido: { label: "Hapkido", build: "custom", systems: {} },
  other: { label: "Something else", build: "custom", systems: {} }
};
const ART_OF_STYLE = { karate: "karate", judo: "judo", taekwondo: "taekwondo", bjj: "bjj", aikido: "aikido", kungfu: "kungfu", muaythai: "muaythai", custom: "other" };
const systemRanks = sys => resolveRanks(sys.ranks.map(r => normRank(r))).map(r => ({ ...r, la: true, l: autoBeltName(r) }));
// Pick a martial art and its style (used when a club is created and in the import). Kids-only systems are left out here.
const styleSystems = art => Object.entries(ART_SYSTEMS[art]?.systems || {}).filter(([, x]) => !x.kids);
function styleFieldsHtml(artName, sysName, prevId) {
  const art0 = ART_OF_STYLE[clubType().style] || "karate";
  return `<label>Martial art<select name="${artName}" id="${artName}-sel">${opt("", "I'll set up my belts later")}${Object.entries(ART_SYSTEMS).filter(([k]) => styleSystems(k).length).map(([k, a]) => opt(k, a.label, art0)).join("")}</select></label>
    <label class="style-sys">Style or organisation<select name="${sysName}" id="${sysName}-sel"></select></label>
    <div class="tpl-prev style-prev" id="${prevId}" aria-live="polite"></div>`;
}
function bindStyleFields(artSel, sysSel, prev) {
  const fill = () => {
    const list = styleSystems(artSel.value);
    sysSel.innerHTML = list.map(([k, x]) => opt(k, x.label)).join("");
    sysSel.closest("label").hidden = !list.length; show();
  };
  const show = () => {
    const sys = ART_SYSTEMS[artSel.value]?.systems[sysSel.value];
    prev.hidden = !sys;
    prev.innerHTML = sys ? systemRanks(sys).map(r => `<span class="tpl-r">${beltSvg(r, 0, null, 34)}<span>${esc(r.n)}</span></span>`).join("") : "";
  };
  artSel.onchange = fill; sysSel.onchange = show; fill();
}
// Saves a style's ranks as the club's adult belts. Kids ranks the club already has stay as they are.
async function saveStyleRanks(schoolId, prev, art, sysKey) {
  const adults = systemRanks(ART_SYSTEMS[art].systems[sysKey]).map(normRank);
  return saveRankList(schoolId, prev, adults, { art, style: sysKey });
}
async function saveRankList(schoolId, prev, adults, extra = {}) {
  const old = prev || {};
  const ranks = { kids_on: !!old.kids_on, kids_until: old.kids_until || 14, style: extra.style ?? old.style ?? "", art: extra.art ?? old.art ?? "", adults, kids: (old.kids || []).map(normRank) };
  const belts = [...new Set([...(ranks.kids_on ? ranks.kids : []), ...adults].map(r => r.n))];
  await q(sb.from("schools").update({ ranks, belts }).eq("id", schoolId));
  return { ranks, belts };
}
// Ranks typed in another app, in a sensible order: kyu/gup counting down, then dan, else by belt colour.
const COLOUR_ORDER = ["white", "grey", "gray", "yellow", "gold", "orange", "red", "pink", "light green", "green", "light blue", "blue", "navy", "purple", "brown", "maroon", "black"];
function rankSortKey(name) {
  const w = rankWords(name);
  if (w.num) return w.num.k === "dan" || w.num.k === "poom" || w.num.k === "degree" ? 2000 + w.num.v : 1000 - w.num.v;
  const i = w.main.length ? COLOUR_ORDER.indexOf(w.main[0]) : -1;
  return i < 0 ? 900 : i * 10 + (w.stripe ? 5 : 0);
}
const ranksFromNames = names => [...names].sort((a, b) => rankSortKey(a) - rankSortKey(b) || a.localeCompare(b)).map(n => normRank({ n: n.slice(0, 40) }));
// Reads a rank name: its number (9th Kyu, 2nd Dan, Gup 3), main colours, and whether it mentions a stripe.
const RANK_COLOURS = COLOUR_NAMES.map(([n]) => n.toLowerCase()).concat(["gray", "camo"]).sort((a, b) => b.length - a.length);
function rankWords(raw) {
  const t = " " + String(raw || "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim() + " ";
  let num = null, m = t.match(/ (\d+)\s*(?:st|nd|rd|th)? ?(kyu|gup|geup|dan|poom|degree|level|grade|sash|khan) /) || t.match(/ (kyu|gup|geup|dan|poom|level|grade) ?(\d+) /);
  if (m) num = /^\d/.test(m[1]) ? { k: m[2], v: +m[1] } : { k: m[1], v: +m[2] };
  if (num && num.k === "geup") num.k = "gup";
  const found = []; let rest = t;
  for (const c of RANK_COLOURS) { let i; while ((i = rest.indexOf(" " + c + " ")) >= 0) { found.push([i, c]); rest = rest.slice(0, i + 1) + " ".repeat(c.length) + rest.slice(i + 1 + c.length); } }
  found.sort((a, b) => a[0] - b[0]);
  const st = t.search(/ (stripes?|tips?|tags?|bars?|tabs?) /), stripe = st >= 0;
  let stripeColour = null, main = found.map(f => f[1]);
  if (stripe) { const before = found.filter(f => f[0] < st); if (before.length > 1 || (before.length && found.length > 1 && / with | w /.test(t))) { stripeColour = before[before.length - 1][1]; main = found.filter(f => f !== before[before.length - 1]).map(f => f[1]); } }
  return { t: t.trim(), num, main, stripe, stripeColour };
}
const normName = x => String(x || "").toLowerCase().replace(/\bbelt\b/g, "").replace(/[^a-z0-9]+/g, " ").trim();
// Best grade for a rank from another app. sure = we'd bet on it; otherwise the person checks it.
function matchRank(raw, ranks) {
  if (!ranks.length) return { belt: "__keep", sure: false };
  raw = String(raw || "").replace(/\b(sho|ni|san|yon|go|roku|shichi|hachi)\s*-?\s*dan\b/i, (m, w) => `${["sho", "ni", "san", "yon", "go", "roku", "shichi", "hachi"].indexOf(w.toLowerCase()) + 1} dan`);
  if (/\b(beginners?|novice|no belt|mukyu|unranked|new starter)\b/i.test(raw)) {
    const b = ranks.find(r => /beginner|mukyu|novice|no belt/i.test(r.n + " " + (r.l || "")));
    return b ? { belt: b.n, sure: true } : { belt: ranks[0].n, sure: false };
  }
  const R = rankWords(raw), nn = normName(raw);
  const exact = ranks.find(r => normName(r.n) === nn || (r.l && normName(r.l) === nn));
  if (exact) return { belt: exact.n, sure: true };
  const scored = ranks.map(r => {
    const K = rankWords(r.n), col = colourName(r.c1).toLowerCase(), col2 = r.c2 ? colourName(r.c2).toLowerCase() : "";
    let sc = 0;
    if (R.num && K.num) { if (R.num.k !== K.num.k && !(["kyu", "gup", "level", "grade"].includes(R.num.k) && ["kyu", "gup", "level", "grade"].includes(K.num.k))) return [r, -99]; if (R.num.v !== K.num.v) return [r, -99]; sc += 60; }
    if (R.main.length) {
      const named = K.main.length ? K.main : [col, col2].filter(Boolean);
      if (R.main[0] === named[0] || R.main[0] === col) sc += 10; else if (named.includes(R.main[0])) sc += 3; else sc -= 20;
      const r2 = R.main[1] || "", k2 = named[1] || col2;
      if (r2 && k2) sc += r2 === k2 ? 4 : -4; else if (r2 || k2) sc -= 3;
    } else if (!R.num) sc -= 20;
    if (R.stripe && r.sn) sc += 4 + (R.stripeColour && R.stripeColour === colourName(r.sc).toLowerCase() ? 2 : 0);
    else if (R.stripe && !r.sn) sc -= 3; else if (!R.stripe && r.sn) sc -= 4;
    return [r, sc];
  }).filter(([, sc]) => sc > 0).sort((a, b) => b[1] - a[1]);
  if (!scored.length) return { belt: "__keep", sure: false };
  const [best, second] = scored;
  return { belt: best[0].n, sure: best[1] >= 60 || (best[1] >= 10 && (!second || best[1] - second[1] >= 3)) };
}
// Build a list of grades: optional white beginner belt, N coloured grades, then black belt (dan) grades.
function buildTemplate({ style = "karate", grades, dans, word, beginner = true }) {
  const S = STYLES[style] || STYLES.custom, N = Math.max(1, Math.min(30, Number(grades) || S.grades)), D = Math.max(0, Math.min(10, Number(dans ?? S.dans) || 0));
  const w = word ?? S.word, out = [];
  if (beginner && !S.noBeginner) out.push({ ...RANK_BLANK, n: w ? `Beginner` : "White", c1: BC.white });
  const cols = S.colours.map(k => BC[k]);
  for (let i = 0; i < N; i++) {
    const ci = Math.floor(i * cols.length / N), same = i > 0 && Math.floor((i - 1) * cols.length / N) === ci;
    const n = S.names && !w ? colourName(cols[ci]) + (same ? " (stripe)" : "") : w ? (S.down ? `${ordinal2(N - i)} ${w}` : `${w} ${i + 1}`) : `Grade ${i + 1}`;
    out.push({ ...RANK_BLANK, n, c1: cols[ci], sn: same ? 1 : 0, sm: "next" });
  }
  for (let d = 1; d <= D; d++) out.push({ ...RANK_BLANK, n: S.names && !w ? (d === 1 ? "Black" : `Black (${ordinal2(d)} degree)`) : `${ordinal2(d)} Dan`, c1: BC.black, sn: S.danStripes ? Math.min(d, 4) : 0, sm: "one", sc: BC[S.danStripes || "gold"] });
  const res = resolveRanks(out.map(normRank));
  return res.map(r => ({ ...r, la: true, l: autoBeltName(r) }));
}
// Kids version: two levels per grade, half white and half the grade's colour, level 2 with a black stripe.
const kidsFrom = adults => adults.filter(r => !/dan|black/i.test(r.n + " " + colourName(r.c1))).flatMap(r => lum(r.c1) > 0.85 ? [normRank({ ...r })] : [
  normRank({ n: r.n, la: true, c1: BC.white, c2: r.c1, p: "centre", sn: 0 }),
  normRank({ n: `${r.n} (level 2)`, la: true, c1: BC.white, c2: r.c1, p: "centre", sn: 1, sm: "one", sc: BC.black })]).map(r => ({ ...r, l: autoBeltName(r) }));

/* ---------- student profile pictures ---------- */
function avatar(s, prof, size = 40) {
  const p = prof || {};
  if (p.photo) return `<img class="avatar" src="${esc(p.photo)}" alt="" width="${size}" height="${size}" style="width:${size}px;height:${size}px">`;
  const hue = [...(String(s.id || "") + (s.first_name || "x"))].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 3600, 7) % 360;
  return `<span class="avatar" aria-hidden="true" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.38)}px;background:hsl(${hue} 45% 32%)">${esc(((s.first_name || "?")[0] + ((s.last_name || "")[0] || "")).toUpperCase())}</span>`;
}
const shownName = (s, prof) => prof?.preferred_name && prof.preferred_name.toLowerCase() !== (s.first_name || "").toLowerCase()
  ? `${prof.preferred_name} ${s.last_name || ""}`.trim() : fullName(s);
// Shrink a photo to a small square for profiles (a few KB).
function photoToDataUrl(file, size = 160) {
  return new Promise((resolve, reject) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const c = document.createElement("canvas"); c.width = c.height = size;
      const k = Math.min(img.width, img.height), sx = (img.width - k) / 2, sy = (img.height - k) / 2;
      c.getContext("2d").drawImage(img, sx, sy, k, k, 0, 0, size, size);
      URL.revokeObjectURL(url); resolve(c.toDataURL("image/jpeg", 0.8));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("That picture couldn't be opened. Try a JPG or PNG.")); };
    img.src = url;
  });
}
let profileCache = null;
async function loadProfiles(force) {
  if (profileCache && !force) return profileCache;
  const rows = await fetchAll(() => sb.from("student_profiles").select("student_id,preferred_name,instructor_note,photo").order("student_id"));
  profileCache = new Map(rows.map(r => [r.student_id, r]));
  return profileCache;
}

/* ---------- class allowances (e.g. 1 class a week, 5 classes in Term 1) ---------- */
// States and territories (school terms, school holidays and public holidays are loaded for each).
const AU_STATES = [["NSW", "New South Wales"], ["VIC", "Victoria"], ["QLD", "Queensland"], ["SA", "South Australia"], ["WA", "Western Australia"], ["TAS", "Tasmania"], ["ACT", "ACT"], ["NT", "Northern Territory"]];
const PERIODS = [["week", "a week"], ["fortnight", "a fortnight"], ["month", "a month"], ["term", "a school term"]];
const ALLOW_PERIODS = [...PERIODS, ["dates", "between two dates"], ["total", "in total (class pack)"]];
const allowText = a => !a ? "" : a.off ? `${a.limit} class${a.limit === 1 ? "" : "es"} · ${a.label}`
  : a.used > a.limit ? `${a.used - a.limit} over (${a.used}/${a.limit}) ${a.label}` : `${a.limit - a.used}/${a.limit} left ${a.label}`;
const allowTag = a => !a ? "" : `<span class="tag ${a.off ? "off" : a.used > a.limit ? "warn" : a.used === a.limit ? "full" : "ok"} allow">${esc(allowText(a))}</span>`;
async function loadAllowances(day) {
  const { data, error } = await sb.rpc("kc_allowances", { p_day: day });
  return error ? {} : (data || {});
}
const ring = (pct, big, small) => `<div class="ring" role="img" aria-label="${Math.round(pct * 100)}% of the way"><svg viewBox="0 0 36 36" aria-hidden="true">
  <circle cx="18" cy="18" r="15.9155" class="ring-bg"/><circle cx="18" cy="18" r="15.9155" class="ring-fg" stroke-dasharray="${Math.max(0, Math.min(100, Math.round(pct * 100)))} 100"/></svg>
  <div class="ring-txt"><b>${big}</b><span>${small}</span></div></div>`;
const PTABS = [["home", "Home", "home"], ["progress", "Progress", "belt"], ["library", "Library", "book"], ["messages", "Messages", "chat"], ["me", "Me", "user"]];
const pState = { files: null, kid: null, data: null };
// Weeks in a row with at least one class (this week counts once it has a class).
function trainingStreak(att) {
  const wk = d => { const x = new Date(d + "T00:00:00"); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return iso(x); };
  const weeks = new Set(att.map(a => wk(a.class_date)));
  let cur = wk(todayIso()), n = 0;
  if (!weeks.has(cur)) cur = addDays(cur, -7);
  while (weeks.has(cur)) { n++; cur = addDays(cur, -7); }
  return n;
}
function weeklyBars(att, weeks = 12) {
  const start = new Date(); start.setDate(start.getDate() - ((start.getDay() + 6) % 7) - (weeks - 1) * 7);
  const counts = Array.from({ length: weeks }, (_, i) => { const a = iso(new Date(start.getTime() + i * 7 * 864e5)), b = addDays(a, 6);
    return { a, n: att.filter(x => x.class_date >= a && x.class_date <= b).length }; });
  const max = Math.max(2, ...counts.map(c => c.n));
  return `<div class="wbars" role="img" aria-label="Classes each week for the last ${weeks} weeks: ${counts.map(c => c.n).join(", ")}">${counts.map((c, i) =>
    `<span title="Week of ${fmtDate(c.a)}: ${c.n} class${c.n === 1 ? "" : "es"}"><i style="height:${Math.round(c.n / max * 100)}%"></i><em>${i === weeks - 1 ? "now" : ""}</em></span>`).join("")}</div>`;
}
function badgesFor(k) {
  const tot = k.stats?.total_classes || 0, streak = trainingStreak(k.attendance || []), out = [];
  MILESTONES.filter(m => m <= tot).forEach(m => out.push({ icon: m >= 100 ? "🏆" : m >= 50 ? "🔥" : m >= 25 ? "⭐" : "🎯", label: `${m} classes` }));
  if ((k.gradings || []).length) out.push({ icon: "🥋", label: (k.gradings.length > 1 ? `${k.gradings.length} gradings` : "First grading") });
  if (streak >= 3) out.push({ icon: "📅", label: `${streak} weeks in a row` });
  const next = MILESTONES.find(m => m > tot);
  return { earned: out.reverse(), next: next ? { label: `${next} classes`, togo: next - tot, pct: tot / next } : null, streak };
}
async function loadParentFiles(force = false) {
  if (pState.files && !force) return pState.files;
  const { data, error } = await sb.rpc("guardian_files");
  pState.files = error ? [] : (data || []);
  return pState.files;
}
// Fill in thumbnails for photos once their private links arrive.
async function fillThumbs(el) {
  const imgs = [...el.querySelectorAll("img[data-thumb]")]; if (!imgs.length) return;
  const urls = await fileUrls(imgs.map(i => i.dataset.thumb));
  imgs.forEach(i => { if (urls[i.dataset.thumb]) i.src = urls[i.dataset.thumb]; });
}
const mediaTiles = files => {
  const pics = files.filter(f => ["image", "video", "video-link"].includes(fileKind(f))), rest = files.filter(f => !pics.includes(f));
  return (pics.length ? `<div class="media-grid">${pics.map(f => `<button type="button" class="media-tile" data-open="${f.id}" aria-label="Open ${esc(f.title)}">
      ${fileKind(f) === "image" ? `<img data-thumb="${f.id}" alt="">` : `${youtubeId(f.url) ? `<img src="https://i.ytimg.com/vi/${esc(youtubeId(f.url))}/hqdefault.jpg" alt="" loading="lazy">` : ""}<span class="play" aria-hidden="true">▶</span><span class="media-cap">${esc(f.title)}</span>`}</button>`).join("")}</div>` : "")
    + rest.map(f => fileRow(f)).join("");
};

async function viewParent(data, tab, extra) {
  const isStaff = !!ctx.school;
  if (!data) {
    root.innerHTML = `<div class="public"><p class="muted">Loading…</p></div>`;
    const r = await loadOverview();
    data = await q(Promise.resolve(r)); pState.files = null;
  }
  pState.data = data;
  if (!PTABS.some(t => t[0] === tab) && !["alerts", "guide", "timetable", "events"].includes(tab)) tab = "home";
  const kids = data.students || [], prof = data.profile || {};
  const schools = [...new Map(kids.map(k => [k.school.id, k.school])).values()];
  const schoolName = schools.map(x => x.name).join(" & ") || APP;
  if (!pState.kid || !kids.some(k => k.id === pState.kid)) pState.kid = kids[0]?.id || null;
  const base = isStaff ? "#/members/" : "#/p/";
  root.innerHTML = `<div class="pshell">
    <header class="top ptop"><strong>${esc(schoolName)}</strong>${isStaff ? `<a class="btn ghost small" href="#/settings">Back to ${esc(ctx.school.name)}</a>` : ""}${bellHtml(base + "alerts")}</header>
    ${isStaff ? `<p class="note preview-note">Preview of the members page for <b>${esc(ctx.email)}</b>. Add your own email under Parent access on a family to see a child here.</p>` : ""}
    <main class="members" id="pmain"></main>
    <nav class="tabs ptabs t5" aria-label="Members">${PTABS.map(([k, l, ic]) => `<a href="${base}${k}" class="${k === tab ? "on" : ""}" ${k === tab ? 'aria-current="page"' : ""}>
      <span class="ptab-ic" aria-hidden="true">${ico(ic)}</span>${l}${k === "messages" && data.unread ? `<span class="dot" aria-label="${data.unread} unread"></span>` : ""}</a>`).join("")}</nav></div>`;
  const main = document.getElementById("pmain");
  if (!kids.length && !(data.invoices || []).length) {
    main.innerHTML = `<div class="empty"><h2>Nothing linked yet</h2><p>${isStaff ? "Add your own email under Parent access on a family to preview what parents see." : "Ask your dojo to add this email or mobile number."}</p></div>`;
    return;
  }
  const refresh = async (t = tab, x) => { const fresh = await q(loadOverview()); if (ctx.parent) ctx.parent = fresh; viewParent(fresh, t, x); };
  { const seen = alertsSeen(); setBell(parentAlerts(data, kids).filter(x => x.at > seen).length); }
  await ({ home: pHome, progress: pProgress, library: pLibrary, messages: pMessages, me: pMe, alerts: pAlerts, guide: pGuide, timetable: pTimetable, events: pEvents }[tab])(main, data, { refresh, base, extra, kids, schools, prof, isStaff });
  window.scrollTo(0, 0);
}

async function pHome(main, data, { refresh, base, kids, prof, isStaff }) {
  const files = await loadParentFiles(), invs = data.invoices || [], owing = sum(invs.filter(i => !i.paid_on));
  const anns = data.announcements || [], todo = (data.forms || []).filter(x => !x.completed_at);
  const fresh = files.filter(f => f.kind === "library" && daysAgo(f.created_at) <= 14).length;
  const hour = new Date().getHours(), hi = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  main.innerHTML = `
    <section class="hello"><h1>${hi}${prof.display_name ? ", " + esc(prof.display_name) : ""} 👋</h1>
      <p class="muted">${new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}</p></section>
    <div class="ev-tiles"><a class="card guide-card tt-card" href="${base}timetable"><strong>📅 Class timetable</strong><span class="sub">This week's classes, plus holiday classes and one-off sessions</span></a>
    <a class="card guide-card tt-card" href="${base}events"><strong>🏆 Events</strong><span class="sub" id="ev-teaser">Special trainings, seminars and competitions</span></a></div>
    ${(() => { try { return localStorage.getItem("kc-pguide-seen") ? "" : `<a class="card guide-card" href="${base}guide"><strong>👋 New here?</strong><span class="sub">See how the app works and where everything is</span></a>`; } catch { return ""; } })()}
    ${!isStaff && !prof.consent_at && !prof.consent_declined_at ? `<section class="card notice consent-card"><h2>Your privacy</h2>
      <p>${esc(schools0(data))} keeps your family's details (contact details, attendance, gradings, forms and payments) in ${esc(APP)} to run classes and memberships. Only the ${clubWord()} can see them, and you can ask for them to be removed at any time.${cfg.PRIVACY_URL ? ` <a href="${esc(cfg.PRIVACY_URL)}" target="_blank" rel="noopener">Privacy policy</a>` : ""}</p>
      <div class="actions"><button class="btn" id="cons-yes">I agree</button><button class="btn ghost" id="cons-no">I'd rather not</button></div></section>` : ""}
    ${kids.filter(k => k.class_now).map(k => k.class_now.checked_in ? `<p class="checked big">✓ ${esc(k.first_name)} is checked in to ${esc(k.class_now.name)}</p>`
      : `<button type="button" class="btn ci-now" data-ci="${k.id}">Check ${esc(k.first_name)} in to ${esc(k.class_now.name)} (${fmtTime(k.class_now.start_time)})</button>`).join("")}
    <div class="ptiles">
      <a class="ptile" href="${base}messages"><span aria-hidden="true">💬</span><b>${data.unread ? data.unread + " new" : "Messages"}</b><small>${data.unread ? "from the dojo" : "Ask the dojo"}</small></a>
      <a class="ptile" href="${base}library"><span aria-hidden="true">📚</span><b>Library</b><small>${fresh ? fresh + " new" : "Syllabus and videos"}</small></a>
      <a class="ptile ${owing ? "warn" : ""}" href="${base}me"><span aria-hidden="true">💳</span><b>${owing ? money(owing) : "Paid up"}</b><small>${owing ? "owing" : "Thank you!"}</small></a></div>
    ${todo.length ? `<section class="card notice"><h2>Forms to fill in</h2>${todo.map(x => `<div class="hist" style="align-items:center"><span>${esc(x.title)}<span class="sub muted">for ${esc(x.student)}</span></span><a class="btn small" href="#/form/${x.token}">Fill in</a></div>`).join("")}</section>` : ""}
    <div id="org-anns"></div>
    ${anns.map(a => { const af = files.filter(f => f.announcement_id === a.id);
      return `<section class="card ann-card"><p class="eyebrow">📣 ${esc(a.school || "")} · ${fmtDate(a.created_at)}</p><h2>${esc(a.title)}</h2>${a.body ? `<p class="ann-body">${esc(a.body)}</p>` : ""}${mediaTiles(af)}</section>`; }).join("")}
    ${kids.map(k => { const g = gradingProgress(k, k.stats || {}, k.school, k.skills?.length ? { total: k.skills.length, done: k.skills.filter(x => x.done).length } : null);
      const nb = nextRank(k, k.school), b = badgesFor(k);
      return `<a class="card kidcard" href="${base}progress" data-kid="${k.id}"><div class="kid-top">${avatar(k, k.profile, 46)}
          <div><h2>${esc(k.first_name)}${k.dob && isBirthday(k.dob, todayIso()) ? " 🎂" : ""}</h2><p class="muted kid-belt">${beltOf(k, k.school)} ${esc(beltText(k))}${k.on_hold_until ? " · on hold" : ""}</p>${k.allowance ? `<p>${allowTag(k.allowance)}</p>` : ""}</div>
          ${nb ? ring(g.pct, g.ready ? "✓" : Math.round(g.pct * 100) + "%", g.ready ? "ready" : "to " + esc(nb)) : ""}</div>
        <div class="kid-stats"><span><b>${k.stats?.total_classes || 0}</b> class${k.stats?.total_classes === 1 ? "" : "es"}</span><span><b>${b.streak}</b> week${b.streak === 1 ? "" : "s"} in a row</span><span>${b.earned[0] ? b.earned[0].icon + " " + esc(b.earned[0].label) : b.next ? `${b.next.togo} to ${esc(b.next.label)}` : ""}</span></div></a>`; }).join("")}`;
  fillThumbs(main);
  bindParentCommon(main, files, refresh);
  loadParentOrgAnns().then(list => { const el = document.getElementById("org-anns"); if (!el || !list.length) return;
    el.innerHTML = list.map(a => `<section class="card ann-card"><p class="eyebrow">🏢 ${esc(a.org)} · ${fmtDate(a.created_at)}</p><h2>${esc(a.title)}</h2>${a.body ? `<p class="ann-body">${esc(a.body)}</p>` : ""}</section>`).join(""); }).catch(() => null);
  loadParentEvents().then(ev => { const n = ev.filter(e => e.kind !== "calendar").length, t = document.getElementById("ev-teaser");
    if (t && n) t.textContent = `${n} coming up${ev[0] && ev.find(e => e.kind !== "calendar") ? ": " + ev.find(e => e.kind !== "calendar").title : ""}`; }).catch(() => null);
  const yes = document.getElementById("cons-yes"), no = document.getElementById("cons-no");
  if (yes) yes.onclick = guard(async () => { await saveProfile({ consent_at: new Date().toISOString(), consent_declined_at: null }); toast("Thank you!"); refresh("home"); });
  if (no) no.onclick = guard(async () => {
    if (!confirm("We'll let you know how to ask the dojo to keep paper records instead. Continue?")) return;
    await saveProfile({ consent_declined_at: new Date().toISOString(), consent_at: null }); refresh("me");
  });
  main.querySelectorAll("[data-kid]").forEach(a => a.addEventListener("click", () => { pState.kid = a.dataset.kid; }));
}
const schools0 = data => [...new Set((data.students || []).map(k => k.school.name))].join(" & ") || "Your dojo";
async function saveProfile(fields) {
  const me = (await sb.auth.getSession()).data.session?.user?.id || ctx?.uid;
  if (!me) { signInAgain(); throw new Error("Please sign in again"); }
  await q(sb.from("parent_profiles").upsert({ user_id: me, ...fields, updated_at: new Date().toISOString() }, { onConflict: "user_id" }));
}
// Things every tab may have: check-in buttons and opening files.
function bindParentCommon(main, files, refresh) {
  main.querySelectorAll("[data-ci]").forEach(b => b.onclick = guard(async () => {
    b.disabled = true;
    const { data: r, error } = await sb.rpc("guardian_checkin", { p_student: b.dataset.ci });
    if (error) { toast(error.message, true); b.disabled = false; return; }
    toast(`Checked in to ${r.class} ✓`); refresh("home");
  }));
  main.addEventListener("click", e => { const o = e.target.closest("[data-open]"); if (o) { e.preventDefault(); openFile(files.find(f => f.id === o.dataset.open)); } });
  if (location.hash.startsWith("#/here")) setTimeout(() => main.querySelector(".ci-now, .checked")?.scrollIntoView({ block: "center" }), 50);
}

async function pProgress(main, data, { refresh, kids }) {
  const files = await loadParentFiles();
  const k = kids.find(x => x.id === pState.kid) || kids[0];
  if (!k) { main.innerHTML = `<div class="empty"><h2>No students linked</h2></div>`; return; }
  const ranks = ranksFor(k, k.school), bi = ranks.findIndex(r => r.n === k.belt), nb = nextRank(k, k.school), cur = rankOf(k.belt, k, k.school);
  const skills = k.skills || [], sylP = skills.length ? { total: skills.length, done: skills.filter(x => x.done).length } : null;
  const g = gradingProgress(k, k.stats || {}, k.school, sylP), st = k.stats || {}, att = k.attendance || [], b = badgesFor(k);
  const cats = [...new Set(skills.map(x => x.category))], beltFiles = files.filter(f => f.kind === "library" && nb && f.belt === nb);
  main.innerHTML = `
    ${kids.length > 1 ? `<div class="seg kid-switch" role="group" aria-label="Choose a child">${kids.map(x => `<button type="button" data-kid="${x.id}" class="${x.id === k.id ? "on" : ""}">${esc(x.first_name)}</button>`).join("")}</div>` : ""}
    <section class="card hero" style="--belt:${esc(cur?.c1 || "#8a8f98")};--belt2:${esc(cur?.c2 || cur?.c1 || "#8a8f98")}"><div class="hero-belt" aria-hidden="true"></div>
      <h1>${esc(fullName(k))}</h1><p class="muted">${k.dob ? `Age ${ageOn(k.dob)} · ` : ""}Training since ${fmtDate(k.joined)}</p>
      <p class="hero-rank">${esc(beltText(k))}</p>
      ${k.on_hold_until ? `<p class="note">Membership on hold until ${fmtDate(k.on_hold_until)}.</p>` : ""}
      ${k.allowance ? `<p>${allowTag(k.allowance)}</p>` : ""}
      ${ranks.length > 1 ? `<div class="journey" aria-label="Belt journey">${ranks.map((x, i) => `<span class="jstep ${i < bi ? "done" : i === bi ? "now" : ""}" title="${esc(x.n + (x.l ? " · " + x.l : ""))}">${beltSvg(x, 0, "#fff", 30)}<em>${esc(x.n)}</em></span>`).join("")}</div>` : ""}</section>
    ${nb ? `<section class="card"><div class="next-row">${ring(g.pct, g.ready ? "✓" : Math.round(g.pct * 100) + "%", g.ready ? "ready!" : "there")}
      <div><h2>Next: ${esc(nb)}</h2>${g.ready ? `<p class="tag ok">Ready for grading</p>` : ""}
        <p class="stat"><b>${g.classes}</b> of ${g.needC} classes · <b>${g.months}</b> of ${g.needM} months${sylP ? ` · syllabus <b>${sylP.done}</b> of ${sylP.total}` : ""}</p></div></div></section>` : ""}
    ${nb && (skills.length || beltFiles.length) ? `<section class="card"><h2>What to learn for ${esc(nb)}</h2>
      ${cats.map(c => `${c ? `<p class="flabel">${esc(c)}</p>` : ""}${skills.filter(x => x.category === c).map(x => `<div class="skill ${x.done ? "done" : ""}"><span aria-hidden="true">${x.done ? "✓" : "○"}</span>${esc(x.name)}<span class="sr">${x.done ? " (passed)" : " (to learn)"}</span></div>`).join("")}`).join("")}
      ${beltFiles.length ? `<p class="flabel">Watch and read</p>${mediaTiles(beltFiles)}` : ""}</section>` : ""}
    <section class="card"><h2>Badges</h2>${awardsEarned(st.total_classes || 0, b.streak).length ? `<p class="note" style="margin-top:0">Tap an award to download or print it.</p>` : ""}<div class="badges">${awardsEarned(st.total_classes || 0, b.streak).reverse().map(x => `<button type="button" class="badge" data-award="${x.key}"><b aria-hidden="true">${x.icon}</b>${esc(x.title)}</button>`).join("")}${b.earned.filter(x => !/classes|weeks in a row/.test(x.label)).map(x => `<span class="badge"><b aria-hidden="true">${x.icon}</b>${esc(x.label)}</span>`).join("")
      || (awardsEarned(st.total_classes || 0, b.streak).length ? "" : `<p class="muted">The first badge comes at 10 classes!</p>`)}
      ${b.next ? `<span class="badge locked"><b aria-hidden="true">🔒</b>${esc(b.next.label)}<small>${b.next.togo} to go</small></span>` : ""}</div></section>
    <section class="card"><h2>Training</h2>
      <div class="kpis"><div><b>${st.total_classes || 0}</b><span>classes</span></div>${st.minutes_trained ? `<div><b>${fmtHours(st.minutes_trained)}</b><span>on the mat</span></div>` : ""}<div><b>${b.streak}</b><span>week streak</span></div></div>
      <p class="flabel">Classes each week</p>${weeklyBars(att)}
      ${att.length ? `<p class="flabel">Recent classes</p>${att.slice(0, 5).map(a => `<div class="hist"><span>${esc(a.class)}</span><span class="muted">${fmtDate(a.class_date)}</span></div>`).join("")}
        ${att.length > 5 ? `<details><summary class="note">Show more</summary>${att.slice(5, 60).map(a => `<div class="hist"><span>${esc(a.class)}</span><span class="muted">${fmtDate(a.class_date)}</span></div>`).join("")}</details>` : ""}` : ""}</section>
    ${(k.gradings || []).length ? `<section class="card"><h2>Gradings</h2>${k.gradings.map(x => `<div class="hist"><span>${beltSwatch(x.belt)} ${esc(x.belt)}${x.stripes ? ` (${x.stripes} stripe${x.stripes > 1 ? "s" : ""})` : ""}</span><span class="muted">${fmtDate(x.graded_on)}</span></div>`).join("")}</section>` : ""}
    ${homeworkCard(k, files, data.comments || [], nb, !!ctx.school)}`;
  main.querySelectorAll(".kid-switch [data-kid]").forEach(x => x.onclick = () => { pState.kid = x.dataset.kid; pProgress(main, data, { refresh, kids }); });
  main.querySelector(".badges")?.addEventListener("click", e => { const a = e.target.closest("[data-award]"); if (!a) return;
    awardSheet({ ...awardOf(a.dataset.award), name: fullName(k), school: k.school?.name || "", date: certDate(todayIso()) }); });
  bindHomework(main, k, nb, refresh);
  fillThumbs(main);
  bindParentCommon(main, files, refresh);
}

async function pLibrary(main, data, { refresh, kids }) {
  const files = (await loadParentFiles()).filter(f => f.kind === "library");
  let cat = "All";
  const nexts = [...new Set(kids.map(k => nextRank(k, k.school)).filter(Boolean))];
  const draw = () => {
    const shown = files.filter(f => cat === "All" || f.category === cat);
    const forNext = cat === "All" ? files.filter(f => nexts.includes(f.belt)) : [];
    main.innerHTML = `<h1 class="ptitle">Library</h1><p class="muted" style="margin-top:-6px">Syllabus, grading information, videos and forms from the ${clubWord()}.</p>
      <div class="seg" role="group" aria-label="Category">${["All", ...FILE_CATS].filter(c => c === "All" || files.some(f => f.category === c)).map(c => `<button type="button" data-cat="${c}" class="${c === cat ? "on" : ""}">${c}</button>`).join("")}</div>
      ${forNext.length ? `<section class="card notice"><h2>For ${esc(kids.filter(k => nexts.includes(nextRank(k, k.school))).map(k => k.first_name).join(" & "))}'s next grading</h2>${mediaTiles(forNext)}</section>` : ""}
      <section class="card">${shown.filter(f => !forNext.includes(f)).map(f => fileRow(f)).join("") || `<p class="muted">${files.length ? "Nothing else here." : "The dojo hasn't added anything yet."}</p>`}</section>`;
    fillThumbs(main);
  };
  draw();
  main.addEventListener("click", e => { const c = e.target.closest("[data-cat]"); if (c) { cat = c.dataset.cat; draw(); } });
  bindParentCommon(main, files, refresh);
}

async function pMessages(main, data, { refresh, base, extra, prof, isStaff }) {
  const card = (t, href) => `<a class="card thread-card ${t.unread ? "unread" : ""}${t.kind === "direct" ? " direct" : ""}" ${href ? `href="${href}"` : `aria-disabled="true"`}>
      <span class="th-ic" aria-hidden="true">${ico(t.kind === "group" ? "users" : "chat")}</span><span class="th-main"><strong>${t.kind === "group" ? `${esc(clubWord().charAt(0).toUpperCase() + clubWord().slice(1))} chat` : "Message " + esc(t.school)}</strong>
      <span class="sub">${t.last_body ? esc(t.last_body) : t.kind === "group" ? `Group chat with everyone at the ${clubWord()}` : `Private: ask a question, let us know about an absence. Only the ${clubWord()} sees it.`}</span></span>
      ${t.unread ? `<span class="pill">${t.unread}</span>` : t.last_at ? `<span class="muted small">${timeAgo(t.last_at)}</span>` : `<span class="chev">${ico("chev")}</span>`}</a>`;
  if (isStaff) {
    // staff previewing the members page: show exactly what a parent sees
    const sc = ctx.school, mode = sc.chat_mode || "off";
    main.innerHTML = `<h1 class="ptitle">Messages</h1><p class="note" style="margin-top:-6px">Preview: parents tap these. Private messages arrive in <a href="#/inbox">More › Messages</a>, where you reply.</p>
      ${card({ kind: "direct", school: sc.name })}
      ${mode !== "off" ? card({ kind: "group", school: sc.name }) : ""}`;
    return;
  }
  let threads = await q(sb.rpc("guardian_threads"));
  // every club a parent belongs to always offers a private message, listed first
  const schools = [...new Map(threads.map(t => [t.school_id, t.school])).entries()];
  schools.forEach(([id, name]) => { if (!threads.some(t => t.school_id === id && t.kind === "direct")) threads.push({ school_id: id, school: name, kind: "direct", can_post: true }); });
  threads = threads.sort((x, y) => (x.kind === "direct" ? 0 : 1) - (y.kind === "direct" ? 0 : 1) || String(x.school).localeCompare(String(y.school)));
  const open = extra ? threads.find(t => `${t.kind}.${t.school_id}` === extra) : null;
  if (!open) {
    main.innerHTML = `<h1 class="ptitle">Messages</h1>${threads.map(t => card(t, `${base}messages/${t.kind}.${t.school_id}`)).join("")
      || `<p class="muted">No conversations yet.</p>`}`;
    return;
  }
  const needName = !prof.display_name;
  main.innerHTML = `<a class="link" href="${base}messages" style="margin-top:0">‹ Messages</a>
    <h1 class="ptitle">${open.kind === "group" ? `${esc(clubWord().charAt(0).toUpperCase() + clubWord().slice(1))} chat` : "Message " + esc(open.school)}</h1>
    ${open.kind === "group" ? `<p class="note" style="margin-top:-6px">Everyone at the ${clubWord()} can read this. Please keep it friendly; the ${clubWord()} can remove messages.</p>` : `<p class="note" style="margin-top:-6px">Private between you and the ${clubWord()}.</p>`}
    <div class="chat" id="chat" aria-live="polite"></div>
    ${open.can_post ? `<form id="send" class="chat-send">${needName ? `<input name="name" required maxlength="60" placeholder="Your first name (shown with your messages)" aria-label="Your name">` : ""}
      <textarea name="body" rows="2" maxlength="2000" required placeholder="Write a message…" aria-label="Message"></textarea><button class="btn" type="submit">Send</button></form>`
      : `<p class="note">Only the ${clubWord()} can post here.</p>`}`;
  const box = document.getElementById("chat"); let last = "";
  async function load() {
    if (!document.body.contains(box)) return false;
    const msgs = await q(sb.rpc("guardian_messages", { p_school: open.school_id, p_kind: open.kind }));
    const sig = msgs.map(m => m.id + m.deleted).join();
    if (sig !== last) { last = sig; box.innerHTML = bubbles(msgs, m => m.mine, false); box.scrollTop = box.scrollHeight; }
    return true;
  }
  await load();
  const timer = setInterval(async () => { if (!(await load().catch(() => false))) clearInterval(timer); }, 8000);
  const f = document.getElementById("send");
  if (f) f.onsubmit = guard(async e => {
    e.preventDefault();
    if (f.name && f.name.value.trim()) { await saveProfile({ display_name: f.name.value.trim() }); if (pState.data.profile) pState.data.profile.display_name = f.name.value.trim(); else pState.data.profile = { display_name: f.name.value.trim() }; f.name.remove(); }
    const body = f.body.value.trim(); if (!body) return;
    f.querySelector("button").disabled = true;
    const id = await q(sb.rpc("guardian_send", { p_school: open.school_id, p_kind: open.kind, p_body: body }));
    f.body.value = ""; f.querySelector("button").disabled = false; await load();
    if (open.kind === "direct") sendEmailFn({ notify_message: id });   // lets the dojo know by email
    if (open.kind === "direct") pushStaff(open.school_id, "messages", `Message from ${pState.data?.profile?.display_name || "a parent"}`, body.slice(0, 140), "#/inbox");
  });
}

async function pMe(main, data, { refresh, kids, prof, isStaff, schools }) {
  const files = await loadParentFiles(), invs = data.invoices || [], fams = data.families || [];
  const unpaid = invs.filter(i => !i.paid_on), owing = sum(unpaid), paySchool = schools[0];
  const n = prof.notify || {}, on = k => n[k] !== false;
  const forms = data.forms || [], replyTo = Object.values(data.reply_email || {}).find(Boolean) || "";
  main.innerHTML = `<h1 class="ptitle">Me</h1>
    ${kids.length ? `<section class="card"><h2>${kids.length > 1 ? "Your children's profiles" : `${esc(kids[0].first_name)}'s profile`}</h2>
      <p class="note" style="margin-top:0">Shown to instructors when your child checks in.</p>
      ${kids.map(k => { const p = k.profile || {}; return `<form class="kidprof" data-prof="${k.id}"><div class="prof-top">${avatar(k, p, 64)}<div><strong>${esc(fullName(k))}</strong><p class="muted kid-belt">${beltOf(k, k.school)} ${esc(beltText(k))}</p></div></div>
        <div class="grid2"><label>Preferred name<input name="preferred_name" maxlength="40" value="${esc(p.preferred_name)}" placeholder="e.g. Johnny"></label>
          <label>Photo<input type="file" name="photo" accept="image/*"></label></div>
        <label>Anything else instructors should know (health questions are under Health details)<input name="instructor_note" maxlength="300" value="${esc(p.instructor_note)}" placeholder="e.g. Asthma: inhaler in bag"></label>
        <div class="actions">${isStaff ? `<span class="note">Parents save this from their own login.</span>` : `<button class="btn small" type="submit">Save profile</button>${p.photo ? `<button class="btn ghost small" type="button" data-nophoto="${k.id}">Remove photo</button>` : ""}`}</div></form>`; }).join("")}</section>` : ""}
    ${kids.length && !isStaff ? `<section class="card" id="p-health"><h2>Health details</h2><p class="note" style="margin-top:0">Keep these up to date so instructors can look after ${kids.length > 1 ? "your children" : esc(kids[0].first_name)} at training. Only you and the ${clubWord()} can see them.</p><div id="p-health-list"><p class="muted">Loading…</p></div></section>` : ""}
    ${invs.length ? `<section class="card" id="payments"><h2>Payments</h2>
      <p class="stat">${owing ? `Owing <b>${money(owing)}</b>` : "All paid up. Thank you!"}</p>
      ${invs.slice(0, 12).map(i => `<div class="hist"><span>${esc(i.description)} ${statusTag(i)}<span class="sub muted">${invNo(i)}${i.paid_on ? " · paid " + fmtDate(i.paid_on) : ""}</span></span><strong>${money(i.amount)}</strong></div>`).join("")}
      ${owing && paySchool ? (hasBankPay(paySchool) ? `<h3>To pay</h3>${unpaid.map(i => { const pl = payLines(paySchool, i);
          return `<div class="owe-card"><div class="owe-top"><span><b>${esc(i.description)}</b><span class="sub muted">${invNo(i)} · due ${fmtDate(i.due_on)}</span></span><strong>${money(i.amount)}</strong></div>
            ${payBoxHtml(paySchool, i)}${pl.link ? `<p><a class="btn small ghost" href="${esc(pl.link)}" target="_blank" rel="noopener">${esc(pl.label)}</a></p>` : ""}
            ${isStaff ? "" : `<div class="actions owe-act"><button type="button" class="btn small" data-ipaid="${i.id}" data-ino="${invNo(i)}">I've paid this</button><span class="paid-flag" data-flag="${i.id}"></span></div>`}</div>`; }).join("")}
        ${otherPayLines(paySchool, null).length ? `<p class="flabel">Other ways to pay</p><p style="white-space:pre-line">${otherPayLines(paySchool, null).map(esc).join("\n")}</p>` : ""}`
        : `${unpaid.map(i => { const pl = payLines(paySchool, i); return pl.link ? `<p><a class="btn small" href="${esc(pl.link)}" target="_blank" rel="noopener">${esc(pl.label)}: ${invNo(i)} (${money(i.amount)})</a></p>` : ""; }).join("")}
        ${payLines(paySchool, null).lines.length ? `<h3>How to pay</h3><p style="white-space:pre-line">${payLines(paySchool, null).lines.filter(l => !/^https?:/.test(l.split(": ").pop())).map(esc).join("\n")}</p>` : ""}
        <p class="note">Please use the invoice number (e.g. ${invNo(unpaid[0])}) as your payment reference.</p>`) : ""}
      ${isStaff ? "" : payOnlineHtml(data, kids, unpaid)}</section>` : kids.some(k => k.school?.pay_ready) && !isStaff ? `<section class="card" id="payments"><h2>Payments</h2>${payOnlineHtml(data, kids, [])}</section>` : ""}
    <section class="card"><h2>Forms</h2>${forms.map(x => `<div class="hist" style="align-items:center"><span>${esc(x.title)}<span class="sub muted">for ${esc(x.student)}${x.completed_at ? ` · done ${fmtDate(x.updated_at || x.completed_at)}` : ""}</span></span>
        <a class="btn small ${x.completed_at ? "ghost" : ""}" href="#/form/${x.token}">${x.completed_at ? "View or update" : "Fill in"}</a></div>`).join("") || `<p class="muted">No forms yet.</p>`}</section>
    <section class="card"><h2>Documents</h2><p class="note" style="margin-top:0">Files on your child's record, like a signed paper form or a medical letter. Only you and the ${clubWord()} can see them.</p>
      ${kids.map(k => { const mine = files.filter(f => f.kind === "student" && f.student_id === k.id);
        return `<p class="flabel">${esc(k.first_name)}</p>${mine.map(f => fileRow(f, f.mine ? `<span class="file-actions"><button type="button" class="btn ghost small" data-delmine="${f.id}">Delete</button></span>` : "")).join("") || `<p class="muted small">None yet.</p>`}`; }).join("")}
      ${isStaff ? "" : `<form id="up-doc" style="margin-top:12px"><div class="grid2"><label>For<select name="student">${kids.map(k => opt(k.id, k.first_name)).join("")}</select></label>
        <label>What is it?<input name="title" maxlength="150" placeholder="e.g. Signed membership form"></label></div>
        <label>File (photo or PDF, up to 50 MB)<input type="file" name="file" required accept="image/*,application/pdf,.doc,.docx"></label><button class="btn small" type="submit">Upload</button></form>`}</section>
    ${kids.length ? `<section class="card"><h2>Contact details</h2><p class="note" style="margin-top:0">Keep these up to date so the ${clubWord()} can reach you.</p>
      <form id="contact" style="margin-top:12px">
        ${fams.map(f => `<label>${esc(f.payer_name || "Parent")} phone<input type="tel" data-fam="${f.id}" name="payer_phone" value="${esc(f.payer_phone)}" maxlength="40"></label>`).join("")}
        ${kids.map(k => `<fieldset class="kidfs"><legend>${esc(k.first_name)}</legend>
          ${k.family_id ? "" : `<label>Mobile<input type="tel" data-kid="${k.id}" name="phone" value="${esc(k.phone)}" maxlength="40"></label>`}
          <div class="grid2"><label>Emergency contact<input data-kid="${k.id}" name="emergency_name" value="${esc(k.emergency_name)}" maxlength="100"></label>
          <label>Emergency phone<input type="tel" data-kid="${k.id}" name="emergency_phone" value="${esc(k.emergency_phone)}" maxlength="40"></label></div></fieldset>`).join("")}
        <button class="btn" type="submit">Save details</button></form></section>` : ""}
    ${isStaff ? "" : `<section class="card" id="notifications"><h2>Notifications</h2><p class="note" style="margin-top:0">Which emails you'd like, and what shows under the 🔔 at the top. Invoices and payment reminders are always emailed.</p>
      <form id="notify"><label>Your name (shown with your messages)<input name="display_name" maxlength="60" value="${esc(prof.display_name)}"></label>
        <p class="flabel">Email me about</p>
        <div class="checks"><label><input type="checkbox" name="announcements" ${on("announcements") ? "checked" : ""}>📣 Announcements from the ${clubWord()}</label>
        <label><input type="checkbox" name="cancel" ${on("cancel") ? "checked" : ""}>🚫 Class cancellations</label>
        <label><input type="checkbox" name="messages" ${on("messages") ? "checked" : ""}>💬 Replies to my messages</label>
        <label><input type="checkbox" name="progress" ${on("progress") ? "checked" : ""}>🥋 Gradings, milestones and birthday wishes</label></div>
        <p class="flabel">Show in the app (🔔)</p><div class="checks">${PARENT_ALERTS.map(([k, l]) => `<label><input type="checkbox" name="app_${k}" ${alertOn(n, k) ? "checked" : ""}>${esc(l)}</label>`).join("")}</div>
        ${pushBoxHtml(n, PARENT_PUSH)}
        <button class="btn small" type="submit">Save</button></form></section>
    <section class="card"><h2>Privacy</h2>
      <p>${prof.consent_at ? `✓ You agreed on ${fmtDate(prof.consent_at)} to ${esc(schools0(data))} storing your family's details in ${esc(APP)}.`
        : prof.consent_declined_at ? `You chose not to agree to your family's details being stored online. Please let the ${clubWord()} know so they can keep paper records instead, or change your mind below.`
        : `Please let us know whether you agree to the ${clubWord()} storing your family's details in ${esc(APP)}.`}</p>
      <div class="actions">${prof.consent_at ? `<a class="btn ghost small" href="${esc(mailHref(replyTo || SUPPORT, `Please remove our details from ${APP}`, "Hi,\r\n\r\nPlease remove our family's details from KyuConnect and keep paper records instead.\r\n\r\nThanks"))}" id="withdraw">Withdraw and ask for removal</a>`
        : `<button class="btn small" id="cons-yes">I agree</button>`}${cfg.PRIVACY_URL ? `<a class="btn ghost small" href="${esc(cfg.PRIVACY_URL)}" target="_blank" rel="noopener">Privacy policy</a>` : ""}</div></section>`}
    <section class="card"><h2>Help</h2><div class="actions"><a class="btn ghost small" href="${isStaff ? "#/members/guide" : "#/p/guide"}">How to use the app</a><button type="button" class="btn ghost small" id="p-fb">Send feedback about the app</button>
      ${replyTo ? `<a class="btn ghost small" href="${esc(mailHref(replyTo, `Question for ${schools0(data)}`, ""))}">Email the ${clubWord()}</a>` : ""}</div></section>
    <section class="card"><h2>Colours</h2><p class="note">Light is easiest to read in daylight. Dark is gentler at night.</p>${themePicker()}</section>
    ${isStaff ? "" : `<div class="actions" style="margin:8px 0 30px"><button class="btn ghost" id="out">Sign out</button><button class="btn danger" id="p-del">Delete my account</button></div>`}`;
  bindParentCommon(main, files, refresh);
  if (!isStaff) { bindPayOnline2(main, refresh); bindPushBox(main); }
  const out = document.getElementById("out"); if (out) out.onclick = signOutNow;
  document.getElementById("p-fb").onclick = () => feedbackSheet();
  const pdel = document.getElementById("p-del"); if (pdel) pdel.onclick = guard(() => deleteAccountSheet());
  if (location.hash.endsWith("#notifications")) document.getElementById("notifications")?.scrollIntoView();
  // Child profiles: photo, preferred name and a note for instructors.
  const saveProf = async (f, photo) => {
    const k = kids.find(x => x.id === f.dataset.prof);
    await q(sb.rpc("guardian_save_profile", { p_student: k.id, p_name: f.preferred_name.value, p_note: f.instructor_note.value,
      p_photo: photo === undefined ? null : photo, p_photo_set: photo !== undefined }));
    toast(`${k.first_name}'s profile saved`); refresh("me");
  };
  if (!isStaff) main.querySelectorAll("form[data-prof]").forEach(f => {
    f.onsubmit = guard(async e => { e.preventDefault(); const file = f.photo.files[0]; await saveProf(f, file ? await photoToDataUrl(file) : undefined); });
    const np = f.querySelector("[data-nophoto]"); if (np) np.onclick = guard(() => saveProf(f, null));
  });
  // "I've paid this": the club sees it in Payments and on their bell, and confirms when it's in the bank.
  const showFlags = flags => flags.forEach(x => { const el = main.querySelector(`[data-flag="${x.id}"]`), b = main.querySelector(`[data-ipaid="${x.id}"]`);
    if (el) el.innerHTML = `✓ You told the ${clubWord()} you paid on ${fmtDate(x.parent_paid_at)}. They'll confirm once it's in their account.`; if (b) b.hidden = true; });
  if (main.querySelector("[data-ipaid]")) {
    sb.rpc("guardian_paid_flags").then(({ data: fl }) => showFlags(Array.isArray(fl) ? fl : [])).catch(() => null);
    main.querySelectorAll("[data-ipaid]").forEach(b => b.onclick = guard(async () => {
      if (!confirm(`Let the ${clubWord()} know you've paid ${b.dataset.ino}? They'll check their bank and mark it paid.`)) return;
      await q(sb.rpc("guardian_mark_paid", { p_invoice: b.dataset.ipaid, p_note: null }));
      showFlags([{ id: b.dataset.ipaid, parent_paid_at: new Date().toISOString() }]);
      toast("Thanks! We've let them know.");
    }));
  }
  // Health details: the same questions as the membership form; saving updates the record and lets the club know.
  const hl = document.getElementById("p-health-list");
  if (hl) sb.rpc("guardian_health").then(({ data: hs, error }) => {
    if (error || !Array.isArray(hs)) { hl.innerHTML = `<p class="muted">Couldn't load health details just now.</p>`; return; }
    const byId = new Map(hs.map(x => [x.id, x]));
    hl.innerHTML = kids.map(k => { const h = byId.get(k.id) || {}, answered = Object.keys(h.health || {}).length;
      return `<details class="hdetails" ${answered ? "" : "open"}><summary>${esc(k.first_name)}${answered ? ` <span class="muted">· ${esc(healthLine(h) || "No conditions")}</span>` : ` <span class="tag warn">Please fill in</span>`}</summary>
        <form data-hkid="${k.id}">${healthBlockHtml("ph" + k.id.slice(0, 8), h)}<div class="actions"><button class="btn small" type="submit">Save ${esc(k.first_name)}'s health details</button></div></form></details>`; }).join("");
    hl.querySelectorAll("form[data-hkid]").forEach(fm => fm.onsubmit = guard(async e => {
      e.preventDefault();
      const h = readHealthBlock(fm), k = kids.find(x => x.id === fm.dataset.hkid);
      if (h.missing.length) return toast(`Health questions: please ${h.missing[0]}`, true);
      await q(sb.rpc("guardian_update_health", { p_student: k.id, p: { checks: h.checks, other: h.other, meds: h.meds } }));
      pushStaff(k.school_id || k.school?.id, "profiles", `${k.first_name}'s health details were updated`, healthLine({ health: healthBool(h.checks), medical: h.other, medications: h.meds }).slice(0, 140) || "No conditions", "#/student/" + k.id);
      const yes = Object.values(h.checks).includes("Yes");
      fm.closest("details").querySelector("summary").innerHTML = `${esc(k.first_name)} <span class="muted">· ${esc(healthLine({ health: healthBool(h.checks), medical: h.other, medications: h.meds }) || "No conditions")}</span>`;
      toast(yes ? `Saved. ${CLEARANCE_TEXT}` : `${k.first_name}'s health details saved. Thank you!`);
      fm.closest("details").open = false;
    }));
  });
  const form = document.getElementById("contact");
  if (form) form.onsubmit = guard(async e => {
    e.preventDefault();
    const students = kids.map(k => { const get = nm => form.querySelector(`[data-kid="${k.id}"][name="${nm}"]`);
      return { id: k.id, phone: get("phone") ? get("phone").value : k.phone, emergency_name: get("emergency_name").value, emergency_phone: get("emergency_phone").value }; });
    const families = fams.map(f => ({ id: f.id, payer_phone: form.querySelector(`[data-fam="${f.id}"]`).value }));
    await q(sb.rpc("guardian_update_contact", { p: { students, families } })); toast("Details saved. Thank you!");
  });
  const nf = document.getElementById("notify");
  if (nf) nf.onsubmit = guard(async e => {
    e.preventDefault();
    await saveProfile({ display_name: nullIfEmpty(nf.display_name.value), notify: { announcements: nf.announcements.checked, messages: nf.messages.checked, progress: nf.progress.checked, cancel: nf.cancel.checked,
      app: Object.fromEntries(PARENT_ALERTS.map(([k]) => [k, nf["app_" + k].checked])), push: readPush(nf, PARENT_PUSH) } });
    toast("Saved"); refresh("me");
  });
  const cy = document.getElementById("cons-yes");
  if (cy) cy.onclick = guard(async () => { await saveProfile({ consent_at: new Date().toISOString(), consent_declined_at: null }); toast("Thank you!"); refresh("me"); });
  const wd = document.getElementById("withdraw");
  if (wd) wd.addEventListener("click", () => saveProfile({ consent_declined_at: new Date().toISOString(), consent_at: null }).then(() => setTimeout(() => refresh("me"), 600)));
  const up = document.getElementById("up-doc");
  if (up) up.onsubmit = guard(async e => {
    e.preventDefault(); const file = up.file.files[0]; if (!file) return;
    if (file.size > 52428800) { toast("That file is too big (50 MB at most)", true); return; }
    const btn = up.querySelector("button"); btn.disabled = true; btn.textContent = "Uploading…";
    let r = null;
    try {
      r = await q(sb.rpc("guardian_add_file", { p: { student_id: up.student.value, name: file.name, title: up.title.value.trim(), mime: file.type, size: file.size } }));
      await putFile(r.id, file);
      toast("Uploaded. The dojo can see it now."); pState.files = null; refresh("me");
    } catch (err) {
      if (r?.id) filesFn({ action: "delete", file_id: r.id });
      toast(err.message, true); btn.disabled = false; btn.textContent = "Upload";
    }
  });
  main.addEventListener("click", guard(async e => {
    const d = e.target.closest("[data-delmine]"); if (!d) return;
    if (!confirm("Delete this document?")) return;
    const r = await filesFn({ action: "delete", file_id: d.dataset.delmine }); if (r.error) return toast(r.error, true);
    toast("Deleted"); pState.files = null; refresh("me");
  }));
}

/* ---------- parent access (operator side) ---------- */
// A box on family and student pages: which parent emails can log in to see these students.
function parentAccessBox() {
  return `<h3>Parent access</h3><div class="card" id="pa"><p class="muted">Loading…</p></div>`;
}
async function bindParentAccess({ familyId = null, studentId = null, defaultEmail = "", names = [], famName = "" }) {
  const box = document.getElementById("pa"); if (!box) return;
  const col = familyId ? "family_id" : "student_id", val = familyId || studentId;
  const rows = await q(sb.from("guardians").select("*").eq(col, val).order("created_at"));
  const who = names.length ? names.join(" and ") : "your child";
  const instructions = email => mailHref(email, `See ${who}'s progress at ${ctx.school.name}`, [
    "Hi,", "",
    `You can now see ${who}'s belt progress, attendance and invoices at ${ctx.school.name} online.`, "",
    `1. Open ${appUrl()}${cfg.ANDROID_APP_URL ? ` (on Android you can also install the ${APP} app: ${cfg.ANDROID_APP_URL})` : ""}`,
    `2. Tap "Parents" and enter this email address: ${email}`,
    "3. We'll email you a code to sign in. No password needed.", "",
    "Thanks,", ctx.school.name].join("\r\n"));
  const suggest = defaultEmail && !rows.some(r => r.email === defaultEmail.toLowerCase()) ? defaultEmail : "";
  box.innerHTML = `<p class="note" style="margin-top:0">Parents added here can sign in to the members page to see ${esc(who)}'s progress, attendance and invoices, and update contact details. They can't see anyone else or your notes.${famName ? ` Shared with everyone in the <b>${esc(famName)}</b>${/family$/i.test(famName) ? "" : " family"}.` : ""}</p>
    ${rows.map(r => `<div class="hist"><span>${esc(r.email || showPhone(r.phone))}<span class="sub muted">${r.email ? (r.last_seen ? "Last visit " + fmtDate(r.last_seen) : "Not signed in yet") : "⚠️ Mobile sign-in has been switched off. Add this parent's email instead."}</span></span>
      <span>${r.email ? `<a class="btn ghost small" href="${esc(instructions(r.email))}">Send login steps</a>` : ""}<button type="button" class="btn ghost small" data-rmg="${r.id}">Remove</button></span></div>`).join("") || ""}
    <form id="pa-add" class="bar" style="margin-top:12px"><input type="text" inputmode="email" name="who" required placeholder="Parent emails, e.g. mum@email.com, dad@email.com" aria-label="Parent email addresses (add more than one with commas)" autocapitalize="off" autocomplete="off" value="${esc(suggest)}" style="margin-top:0"><button class="btn small" type="submit">Give access</button></form>
    <p class="note" style="margin:6px 0 0">Add as many parents or carers as you like: separate emails with commas. <a href="#/parent-access">How parent access works</a></p>`;
  box.querySelector("#pa-add").onsubmit = guard(async e => {
    e.preventDefault();
    const list = [...new Set(e.target.who.value.toLowerCase().split(/[\s,;]+/).map(x => x.trim()).filter(Boolean))];
    const bad = list.filter(x => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));
    if (!list.length || bad.length) { toast(bad.length ? `Check ${bad.join(", ")}: that doesn't look like an email address.` : "Enter the parent's email address. They sign in with a code sent to it.", true); return; }
    let added = 0, had = 0;
    for (const raw of list) {
      if (rows.some(r => r.email === raw)) { had++; continue; }
      const { error } = await sb.from("guardians").insert({ email: raw, phone: null, family_id: familyId, student_id: familyId ? null : studentId });
      if (error) { if (/duplicate/i.test(error.message)) had++; else { toast(error.message, true); return; } } else added++;
    }
    toast(added ? `${added === 1 ? "Access added" : added + " parents added"}. Now tap Send login steps.${had ? ` (${had} already had access)` : ""}` : "They already have access");
    bindParentAccess({ familyId, studentId, defaultEmail, names, famName });
  });
  box.onclick = guard(async e => {
    const b = e.target.closest("[data-rmg]"); if (!b) return;
    if (!confirm("Remove this parent's access? They won't be able to see the members page any more.")) return;
    await q(sb.from("guardians").delete().eq("id", b.dataset.rmg));
    toast("Access removed"); bindParentAccess({ familyId, studentId, defaultEmail, names, famName });
  });
}

/* ---------- membership forms ---------- */
// Field types a dojo can put on a form.
/* ---------- health questions (the same list everywhere: forms, sign-up, student record, parents) ---------- */
const HEALTH = [
  ["Do they have, or have they ever had:", [["diabetes", "Diabetes"], ["asthma", "Asthma"], ["stroke", "Stroke"], ["heart", "Heart trouble"], ["injury", "Major injury"],
    ["pregnant", "Currently pregnant"], ["arthritis", "Arthritis"], ["osteoporosis", "Osteoporosis"], ["thyroid", "Thyroid condition"], ["liver_kidney", "Liver or kidney disease"]]],
  ["Do they experience:", [["chest_pain", "Chest pains"], ["short_breath", "Shortness of breath"], ["faint", "Fainting or dizziness"], ["breathing", "Breathing difficulty"],
    ["ankles", "Swelling in ankles"], ["heart_racing", "Heart racing or skipping a beat"], ["leg_pain", "Sharp pain in legs"], ["fatigue", "Fatigue"], ["murmur", "Heart murmur"]]],
  ["Risk factors:", [["smoke", "Smokes"], ["no_exercise", "Not used to regular exercise"], ["high_bp", "High blood pressure"], ["family_heart", "Heart attack or heart disease in the family"]]]
];
const HEALTH_LABEL = Object.fromEntries(HEALTH.flatMap(([, rows]) => rows));
const HEALTH_RISK = new Set(HEALTH[2][1].map(([k]) => k));
const CLEARANCE_TEXT = "If any answer is yes, please see a doctor and give the instructor a doctor's clearance within 2 weeks of starting training.";
const isNoneText = t => !t || /^\s*(none|nil|no|n\/?a|nothing|-)\.?\s*$/i.test(t);
const healthYes = st => HEALTH.flatMap(([, rows]) => rows.map(([k]) => k)).filter(k => st?.health?.[k] === true);
const hasHealthNote = st => healthYes(st).length > 0 || !isNoneText(st?.medical) || !isNoneText(st?.medications);
const needsClearance = st => healthYes(st).length > 0 && !st.clearance_on;
// Short line for lists and check-in: "Asthma, Major injury · Ventolin".
const healthLine = st => [healthYes(st).map(k => HEALTH_LABEL[k]).join(", "), isNoneText(st?.medical) ? "" : st.medical, isNoneText(st?.medications) ? "" : "Takes: " + st.medications].filter(Boolean).join(" · ");
// The health questions as a dropdown: "No, none of these" or "Yes", which opens the list to tick.
// prefix keeps names unique; checks = { key: true/false }.
function healthGridHtml(prefix, checks = {}) {
  const keys = HEALTH.flatMap(([, rows]) => rows.map(([k]) => k)), yes = keys.some(k => checks[k] === true), no = !yes && keys.some(k => checks[k] === false);
  return `<label class="hsel-l">Any of these health conditions?<select data-hsel name="${prefix}_hsel">${opt("", "Choose…", yes ? "yes" : no ? "no" : "")}${opt("no", "No, none of these", yes ? "yes" : no ? "no" : "")}${opt("yes", "Yes (choose which)", yes ? "yes" : no ? "no" : "")}</select></label>
    <details class="hlist" ${yes ? "hidden" : ""}><summary>See the list of conditions</summary>${HEALTH.map(([title]) => `<p class="hlist-g">${esc(title.replace(/:$/, ""))}</p>`).map((h, i) => h + `<p class="muted hlist-n">${esc(HEALTH[i][1].map(([, l]) => l).join(", "))}</p>`).join("")}</details>
    <div class="hpick" ${yes ? "" : "hidden"}>${HEALTH.map(([title, rows]) => `<fieldset class="hgrid"><legend>${esc(title)}</legend>${rows.map(([k, l]) =>
      `<label class="inline-check hchk"><input type="checkbox" data-hk="${k}" ${checks[k] === true ? "checked" : ""}>${esc(l)}</label>`).join("")}</fieldset>`).join("")}</div>`;
}
// Shows or hides the tick list when the dropdown changes (works for every health block on the page).
document.addEventListener("change", e => {
  const sel = e.target.closest?.("[data-hsel]"); if (!sel) return;
  const box = sel.closest(".hblock"), pick = box?.querySelector(".hpick"); if (!pick) return;
  pick.hidden = sel.value !== "yes"; box.querySelector(".hlist")?.toggleAttribute("hidden", sel.value === "yes");
  if (sel.value === "yes") pick.querySelector("input")?.focus();
});
// Puts saved answers back into a block: checks = { key: "Yes"/"No" or true/false }.
function setHealthBlock(box, checks = {}) {
  const val = k => checks[k] === true || checks[k] === "Yes" ? true : checks[k] === false || checks[k] === "No" ? false : null;
  const keys = Object.keys(HEALTH_LABEL), yes = keys.some(k => val(k) === true), no = !yes && keys.some(k => val(k) === false);
  const sel = box.querySelector("[data-hsel]"); if (!sel) return;
  sel.value = yes ? "yes" : no ? "no" : "";
  keys.forEach(k => { const c = box.querySelector(`[data-hk="${k}"]`); if (c) c.checked = val(k) === true; });
  box.querySelector(".hpick").hidden = !yes; box.querySelector(".hlist")?.toggleAttribute("hidden", yes);
}
// The full health block: grid, other conditions, medications.
function healthBlockHtml(prefix, st = {}, req = "") {
  return `<div class="hblock" data-hblock="${prefix}">${healthGridHtml(prefix, st.health || {})}
    <label>Any other conditions, allergies or injuries${req}<textarea data-hf="other" rows="2" maxlength="2000" placeholder='e.g. Peanut allergy, sore left knee. Write "None" if there are none'>${esc(st.medical || "")}</textarea></label>
    <label>Medications they take<textarea data-hf="meds" rows="2" maxlength="1000" placeholder="e.g. Ventolin puffer when needed">${esc(st.medications || "")}</textarea></label>
    <p class="note">${esc(CLEARANCE_TEXT)}</p></div>`;
}
// Reads a health block. checks: { key: "Yes"/"No" } once answered; missing: what still needs answering.
function readHealthBlock(box) {
  const checks = {}, missing = [], pick = box.querySelector("[data-hsel]")?.value || "";
  if (!pick) missing.push("choose No or Yes for the health conditions");
  else {
    HEALTH.forEach(([, rows]) => rows.forEach(([k]) => { checks[k] = pick === "yes" && box.querySelector(`[data-hk="${k}"]`)?.checked ? "Yes" : "No"; }));
    if (pick === "yes" && !Object.values(checks).includes("Yes")) missing.push("tick which health conditions apply, or choose No");
  }
  return { checks, other: (box.querySelector('[data-hf="other"]')?.value || "").trim(), meds: (box.querySelector('[data-hf="meds"]')?.value || "").trim(), missing };
}
const healthBool = checks => Object.fromEntries(Object.entries(checks).map(([k, v]) => [k, v === "Yes"]));
// Staff summary card on a student's page.
function healthCardHtml(st) {
  const yes = healthYes(st), answered = Object.keys(st.health || {}).length;
  if (!answered && isNoneText(st.medical) && isNoneText(st.medications)) return `<div class="card hcard none"><span class="hc-ic">${ico("help")}</span><div><b>No health questions answered yet</b>
    <small>Send the Student details form from People › Forms, or fill them in below.</small></div></div>`;
  const cond = yes.filter(k => !HEALTH_RISK.has(k)), risk = yes.filter(k => HEALTH_RISK.has(k));
  return `<div class="card hcard ${yes.length || !isNoneText(st.medical) ? "flag" : "ok"}"><span class="hc-ic">${yes.length || !isNoneText(st.medical) ? "⚕" : "✓"}</span><div>
    <b>${yes.length || !isNoneText(st.medical) ? "Health" : "No health conditions"}</b>
    ${cond.length ? `<div class="hc-chips">${cond.map(k => `<span class="tag warn">${esc(HEALTH_LABEL[k])}</span>`).join("")}</div>` : ""}
    ${risk.length ? `<small>Risk factors: ${esc(risk.map(k => HEALTH_LABEL[k]).join(", "))}</small>` : ""}
    ${isNoneText(st.medical) ? "" : `<small><b>Other:</b> ${esc(st.medical)}</small>`}
    ${isNoneText(st.medications) ? "" : `<small><b>Medications:</b> ${esc(st.medications)}</small>`}
    ${yes.length ? (st.clearance_on ? `<small class="hc-ok">✓ Doctor's clearance received ${fmtDate(st.clearance_on)}</small>` : `<small class="hc-warn">⚠ Doctor's clearance not received yet${st.health_updated_at ? ` (answered ${fmtDate(st.health_updated_at)})` : ""}</small>`) : ""}
    ${st.health_updated_at ? `<small class="muted">Updated ${fmtDate(st.health_updated_at)}${{ parent: " by a parent", form: " from a form", signup: " at online sign-up", staff: " by staff" }[st.health_updated_by] || ""}</small>` : ""}</div></div>`;
}

// Where a form answer can be saved on the student's record (filled in by the database when a parent submits).
const FIELD_MAPS = [["", "Nowhere (keep it on the form)"], ["first_name", "First name"], ["last_name", "Surname"], ["dob", "Date of birth"], ["email", "Email"], ["phone", "Phone"],
  ["address", "Home address"], ["emergency_name", "Emergency contact name"], ["emergency_phone", "Emergency contact phone"], ["medical", "Medical conditions or injuries"]];
const MAP_OK = { first_name: ["text"], last_name: ["text"], dob: ["date"], email: ["email", "text"], phone: ["phone", "text"], address: ["text", "textarea"],
  emergency_name: ["text"], emergency_phone: ["phone", "text"], medical: ["textarea", "text"] };
// A short details form for families: everything goes straight into each student's record.
function detailsTemplate() {
  const f = (type, label, extra = {}) => ({ id: fid(), type, label, required: false, ...extra });
  return {
    title: "Student details",
    intro: "Please check and complete these details. They go straight into our records, so we can contact you and look after your child at training.",
    fields: [
      f("heading", "Student"),
      f("text", "First name", { required: true, maps: "first_name" }), f("text", "Surname", { required: true, maps: "last_name" }),
      f("date", "Date of birth", { required: true, maps: "dob" }),
      f("phone", "Mobile (the student's own, or a parent's)", { maps: "phone" }), f("email", "Email", { maps: "email" }),
      f("text", "Home address (street, suburb and postcode)", { maps: "address" }),
      f("heading", "Emergency contact"),
      f("text", "Emergency contact name", { required: true, maps: "emergency_name" }), f("phone", "Emergency contact phone", { required: true, maps: "emergency_phone" }),
      f("heading", "Health"),
      f("health", "Health questions", { required: true }),
      f("heading", "Photos"),
      f("yesno", "I give permission for photos and videos of the student to be used on the club's social media, website and promotional material.", { required: true }),
      f("checkbox", "These details are correct", { required: true })
    ]
  };
}
const FIELD_TYPES = [
  ["heading", "Section heading"], ["paragraph", "Text to read (e.g. terms)"], ["text", "Short answer"], ["textarea", "Long answer"],
  ["date", "Date"], ["email", "Email"], ["phone", "Phone"], ["yesno", "Yes / No question"], ["yesno_group", "List of Yes / No questions"], ["health", "Health questions (saved to the student's record)"],
  ["choice", "Pick one option"], ["checkbox", "Tick box (agree / consent)"], ["signature", "Signature"]];
const fid = () => "f" + Math.random().toString(36).slice(2, 9);
const formLink = token => `${appUrl()}#/form/${token}`;

// Short ready-made forms: a feedback survey and "are you coming to training?".
function feedbackTemplate() {
  const f = (type, label, extra = {}) => ({ id: fid(), type, label, required: false, ...extra });
  return { title: "Feedback survey", intro: "We'd love to hear how training is going. It takes about a minute.",
    fields: [f("choice", "How happy are you with training overall?", { required: true, options: ["Very happy", "Happy", "Okay", "Not happy"] }),
      f("choice", "How do you find the class times?", { options: ["They suit us", "We'd like more options", "They're hard for us to make"] }),
      f("textarea", "What do you enjoy most?"), f("textarea", "What could we do better?"),
      f("yesno", "Would you recommend us to a friend?"), f("textarea", "Anything else you'd like to tell us?")] };
}
function rsvpTemplate() {
  const f = (type, label, extra = {}) => ({ id: fid(), type, label, required: false, ...extra });
  return { title: "Coming to training?", intro: "Let us know if you're coming, so we can plan the session (for example a grading, a camp or a holiday class).",
    fields: [f("choice", "Are you coming?", { required: true, options: ["Yes", "No", "Not sure yet"] }),
      f("choice", "Which session?", { options: ["Kids class", "Adults class", "Both"] }), f("textarea", "Anything we should know?")] };
}
// A general membership application, modelled on a typical martial arts membership form.
function membershipTemplate() {
  const f = (type, label, extra = {}) => ({ id: fid(), type, label, required: false, ...extra });
  return {
    title: "Membership application",
    intro: "Please fill in this form for each person training. If they are under 18, a parent or guardian should fill it in and sign.",
    fields: [
      f("heading", "Member details"),
      f("text", "First name", { required: true, maps: "first_name" }), f("text", "Surname", { required: true, maps: "last_name" }),
      f("date", "Date of birth", { required: true, maps: "dob" }), f("text", "Street address"), f("text", "Suburb"), f("text", "Postcode"),
      f("phone", "Mobile", { maps: "phone" }), f("phone", "Home or work phone"), f("email", "Email", { maps: "email" }), f("text", "Occupation"),
      f("heading", "Emergency contact"),
      f("text", "Emergency contact name", { required: true, maps: "emergency_name" }), f("phone", "Emergency contact phone", { required: true, maps: "emergency_phone" }),
      f("heading", "Medical questions"),
      f("health", "Medical questions", { required: true }),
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
      case "health": {
        const a = val(fl.id) || {};
        if (readOnly) { const st = { health: healthBool(a.checks || {}), medical: a.other, medications: a.meds };
          return `<div class="ro"><p class="flabel">${esc(fl.label)}</p>${roRow("Answered yes", healthYes(st).map(k => HEALTH_LABEL[k]).join(", ") || "No to everything")}${roRow("Other conditions, allergies or injuries", a.other)}${roRow("Medications", a.meds)}</div>`; }
        return `<div class="fhealth" ${nm}><p class="flabel">${esc(fl.label)}${req}</p>${healthBlockHtml("hq" + fl.id, { health: healthBool(a.checks || {}), medical: a.other, medications: a.meds }, req)}</div>`;
      }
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
// Puts earlier answers back into a form (for parents updating one they already filled in).
function prefillAnswers(box, fields, answers) {
  for (const fl of fields) {
    const v = answers[fl.id]; if (v === undefined || v === null) continue;
    if (fl.type === "yesno") { const r = box.querySelector(`[data-fid="${fl.id}"][value="${v}"]`); if (r) r.checked = true; }
    else if (fl.type === "yesno_group") (fl.options || []).forEach((o, i) => { const r = box.querySelector(`input[name="${fl.id}_${i}"][value="${(v || {})[o]}"]`); if (r) r.checked = true; });
    else if (fl.type === "health") { const hb = box.querySelector(`[data-fid="${fl.id}"]`); if (!hb || typeof v !== "object") continue;
      setHealthBlock(hb, v.checks || {});
      hb.querySelector('[data-hf="other"]').value = v.other || ""; hb.querySelector('[data-hf="meds"]').value = v.meds || ""; }
    else if (fl.type === "checkbox") { const c = box.querySelector(`[data-fid="${fl.id}"]`); if (c) c.checked = !!v; }
    else { const el = box.querySelector(`[data-fid="${fl.id}"]`); if (el && typeof v !== "object") el.value = v; }
  }
}
function collectAnswers(box, fields) {
  const answers = {}, missing = [];
  for (const fl of fields) {
    if (["heading", "paragraph", "signature"].includes(fl.type)) continue;
    if (fl.type === "yesno") { const c = box.querySelector(`[data-fid="${fl.id}"]:checked`); answers[fl.id] = c ? c.value : ""; }
    else if (fl.type === "health") {
      const hb = box.querySelector(`[data-fid="${fl.id}"]`); if (!hb) continue;
      const h = readHealthBlock(hb);
      answers[fl.id] = { checks: h.checks, other: h.other, meds: h.meds };
      if (fl.required && h.missing.length) missing.push(`${fl.label} (${h.missing[0]})`);
      continue;
    }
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
// Every form asks permission to store the details (Australian Privacy Principles: collect with consent, say why).
function consentBox(school, first) {
  return `<div class="consent"><label class="inline-check"><input type="checkbox" name="consent" required>
    I agree to ${esc(school || "the dojo")} storing these details${first ? ` about ${esc(first)}` : ""} securely in ${esc(APP)} to manage the membership.
    They're only seen by the ${clubWord()}${cfg.PRIVACY_URL ? ` (see the <a href="${esc(cfg.PRIVACY_URL)}" target="_blank" rel="noopener">privacy policy</a>)` : ""}.</label>
    <p class="note">Don't want your details stored online? Leave this unticked and ask the ${clubWord()} for a paper form.</p></div>`;
}

// From the "I've paid this" button in an invoice email. Opening the link changes nothing (email scanners open links);
// the parent taps to confirm, and the club checks the money is in before marking it paid.
async function viewPaidClaim(id, token) {
  root.innerHTML = `<div class="public paidclaim"><p class="muted">Loading…</p></div>`;
  const box = root.firstElementChild, UUIDRE = /^[0-9a-f-]{36}$/i;
  const r = UUIDRE.test(id || "") && UUIDRE.test(token || "") ? await sb.rpc("invoice_claim_info", { p_invoice: id, p_token: token }) : { data: null };
  const d = r.data;
  if (!d) { box.innerHTML = `<h1>Link not found</h1><p class="muted">This link may be incomplete. Please check with your ${clubWord()}, or reply to the invoice email.</p>`; return; }
  const no = "INV-" + String(d.number).padStart(4, "0"), head = `<p class="pc-club">${esc(d.school)}</p>
    <div class="pc-inv"><span><b>${esc(no)}</b><span class="sub muted">${esc(d.description)} · due ${fmtDate(d.due_on)}</span></span><strong>${money(d.amount)}</strong></div>`;
  const done = (title, msg) => { box.innerHTML = `${head}<div class="pc-done"><span class="pc-tick">✓</span><h1>${title}</h1><p>${msg}</p></div>`; };
  if (d.paid) return done("Already paid. Thank you!", `${esc(d.school)} has marked ${esc(no)} as paid.`);
  if (d.claimed_at) return done("Thanks, they know", `You let ${esc(d.school)} know you paid on ${fmtDate(d.claimed_at)}. They'll mark it paid once it shows in their account.`);
  const pay = payBoxHtml({ payment_methods: d.pay || {} }, { number: d.number, amount: d.amount });
  box.innerHTML = `${head}<h1>Have you paid this invoice?</h1>
    <p class="muted">Tap the button once you've paid, and we'll let ${esc(d.school)} know. They'll mark it paid when the money shows in their account.</p>
    <form id="pcf"><label>Anything they should know? (optional)<input name="note" maxlength="200" placeholder="e.g. Paid Friday from Sarah's account"></label>
      <button class="btn big" type="submit">Yes, I've paid ${money(d.amount)}</button></form>
    ${pay ? `<details class="pc-how"><summary>Not paid yet? How to pay</summary>${pay}</details>` : ""}`;
  document.getElementById("pcf").onsubmit = async e => {
    e.preventDefault(); const b = e.target.querySelector("button"); b.disabled = true; b.textContent = "Sending…";
    const res = await sb.rpc("invoice_claim_paid", { p_invoice: id, p_token: token, p_note: e.target.note.value.trim() || null });
    if (res.error || !res.data) { b.disabled = false; b.textContent = `Yes, I've paid ${money(d.amount)}`; toast("Couldn't send that just now. Please try again.", true); return; }
    done("Thank you!", `We've let ${esc(d.school)} know you paid ${esc(no)}. They'll mark it paid once it shows in their account. You can close this page.`);
  };
}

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
    if (r.error || !data) { box.innerHTML = `<h1>Form not found</h1><p class="muted">This link may be incomplete. Please check it with your ${clubWord()}.</p>`; return; }
    if (data.completed_at && !data.can_update) { box.innerHTML = `<h1>Already done, thank you!</h1><p class="muted">${esc(data.title)} for ${esc(data.student.first_name)} was filled in on ${fmtDate(data.completed_at)}.</p>
      <p class="muted">To view or update it, sign in to the members page (tap <b>Parents</b>) with the email address the ${clubWord()} has for you, then open <b>Me › Forms</b>.</p><a class="btn" href="#/p/me">Sign in</a>`; return; }
  }
  const updating = !!(data.completed_at && data.can_update), prev = data.answers || data.form?.prefill || {};
  const fields = data.form.fields || [];
  box.innerHTML = `${previewId ? `<p class="note">Preview: this is what parents see. <a href="#/form-edit/${previewId}">Back to editing</a></p>` : ""}
    <p class="muted" style="margin:0">${esc(data.school)}</p><h1>${esc(data.title)}</h1>
    <p class="stat">For <b>${esc(fullName(data.student))}</b></p>
    ${data.form.intro ? `<p class="fpara">${esc(data.form.intro)}</p>` : ""}
    ${updating ? `<p class="notice-line">You filled this in on ${fmtDate(data.completed_at)}${data.updated_at ? ` and last updated it on ${fmtDate(data.updated_at)}` : ""}. Change anything below and save.</p>` : ""}
    <form id="ff" novalidate>${formFieldsHtml(fields, updating ? prev : {})}
      ${consentBox(data.school, data.student.first_name)}<p class="form-msg"></p>
      <button class="btn" type="submit" ${previewId ? "disabled" : ""}>${previewId ? "Submit (disabled in preview)" : updating ? "Save changes" : "Submit form"}</button>
      ${updating ? `<a class="btn ghost" href="#/p/me">Back</a>` : ""}</form>`;
  if (updating) prefillAnswers(document.getElementById("ff"), fields, prev);
  if (updating && data.signed_name && f0("signed_name")) f0("signed_name").value = data.signed_name;
  function f0(n) { return document.querySelector(`#ff [name="${n}"]`); }
  const f = document.getElementById("ff");
  const sigBox = f.querySelector("[data-sigfield]");
  const pad = sigBox ? sigPad(sigBox.querySelector("canvas")) : null;
  if (sigBox) sigBox.querySelector(".sig-clear").onclick = () => pad.clear();
  f.onsubmit = async e => {
    e.preventDefault();
    if (previewId) return;
    const { answers, missing } = collectAnswers(f, fields);
    if (missing.length) return publicError(box, `Please answer: ${missing.slice(0, 3).join("; ")}${missing.length > 3 ? "…" : ""}`);
    if (pad && !pad.has() && !updating) return publicError(box, "Please sign in the signature box.");
    if (pad && !f.signed_name.value.trim()) return publicError(box, "Please type your full name under your signature.");
    if (!f.consent.checked) return publicError(box, "Please tick the box to agree to these details being stored, or contact the dojo to use a paper form instead.");
    const btn = f.querySelector("button[type=submit]"); btn.disabled = true; btn.textContent = "Sending…";
    const { error } = await sb.rpc("submit_form_request", { p_token: token, p: { answers, signed_name: pad ? f.signed_name.value : "", signature: pad && pad.has() ? pad.data() : null, consent: true } });
    if (error) { btn.disabled = false; btn.textContent = updating ? "Save changes" : "Submit form"; return publicError(box, error.message); }
    if (updating) { toast("Form updated. Thank you!"); if (ctx?.parent) ctx = null; location.hash = "#/p/me"; return; }
    const signedIn = !!(await sb.auth.getSession()).data.session;
    box.innerHTML = `<h1>Thank you!</h1><p class="muted">${esc(data.title)} for ${esc(data.student.first_name)} has been sent to ${esc(data.school)}.</p>
      ${signedIn ? `<div class="actions"><button type="button" class="btn ghost" id="ff-back">Back</button><a class="btn" href="#/p/home">Open the app</a></div>` : ""}`;
    if (signedIn) { ctx = null; document.getElementById("ff-back").onclick = () => history.back(); }
    window.scrollTo(0, 0);
  };
}

// Home › New student: send a joining link (or show a QR code at the desk). The new member fills in their own details,
// health questions and waiver in the app, then the forms in the club's onboarding pack.
async function viewOnboard() {
  const v = loading(), school = ctx.school;
  const [forms, files, invites] = await Promise.all([
    q(sb.from("forms").select("id,title").eq("active", true).order("title")),
    sb.from("files").select("id,title,mime,parents,category").eq("kind", "library").eq("parents", true).order("title").then(r => r.data || []),
    sb.from("onboard_invites").select("*").order("created_at", { ascending: false }).limit(60).then(r => r.data || [])
  ]);
  const ob = school.onboarding || {}, pickedF = new Set(ob.forms || []), pickedD = new Set(ob.files || []);
  const link = `${appUrl()}#/signup/${school.id}`;
  const waiting = invites.filter(i => !i.joined_at), joined = invites.filter(i => i.joined_at).slice(0, 8);
  const formFiles = files.filter(f => f.category === "Forms" || pickedD.has(f.id));
  v.innerHTML = `<div class="page-h"><a class="back" href="#/home">${ico("back")}Home</a><h1>New student</h1></div>
    <p class="stat">New members fill in everything themselves on their phone: their email first, then details for everyone training, health questions, the waiver and any forms below. It all goes straight into ${esc(APP)}, and they're signed in to the app when they finish.</p>
    <section class="card"><h3 style="margin-top:0">${ico("mail")} Email them the link</h3>
      <form id="ob-send"><div class="grid2"><label>Their email<input type="email" name="email" required maxlength="200" autocomplete="off" placeholder="e.g. john.smith@example.com"></label>
        <label>Their name (optional)<input name="name" maxlength="100" placeholder="e.g. John Smith"></label></div>
        <p class="note">For a child, use the parent's email. That's how they'll sign in to the app.</p>
        <button class="btn" type="submit">Send the link</button></form></section>
    <section class="card ob-desk"><h3 style="margin-top:0">${ico("tablet")} At the ${clubWord()}</h3>
      <div class="ob-qr">${window.KCQR ? window.KCQR(link, 150) : ""}<div><p class="note" style="margin-top:0">They scan this with their phone camera and start straight away. Put the link on your website or Facebook too.</p>
        <p class="ob-link">${esc(link)}</p><button type="button" class="btn ghost small" data-copy="${esc(link)}">Copy link</button></div></div></section>
    <section class="card"><h3 style="margin-top:0">${ico("forms")} What they fill in</h3>
      <ol class="ob-steps"><li><b>Their email</b>, then a code we email them (no password)</li><li><b>Details for everyone training</b>: names, birthdays, contact and emergency details, health questions and your waiver</li>
        <li><b>Your extra forms</b> (tick below). Online forms are filled in on the spot; form files are downloaded, filled in and sent back as a photo in the app.</li></ol>
      <form id="ob-pack">
        <p class="flabel">Online forms</p>
        <div class="checks">${forms.map(fm => `<label><input type="checkbox" name="f" value="${fm.id}" ${pickedF.has(fm.id) ? "checked" : ""}><span>${esc(fm.title)}</span></label>`).join("") || `<p class="muted">No forms yet. <a href="#/forms">Make one</a></p>`}</div>
        <p class="flabel">Form files (PDF or Word)</p>
        <div class="checks">${formFiles.map(f => `<label><input type="checkbox" name="d" value="${f.id}" ${pickedD.has(f.id) ? "checked" : ""}><span>📄 ${esc(f.title)}</span></label>`).join("") || `<p class="muted">No form files yet. Upload one in <a href="#/forms">People › Forms</a>.</p>`}</div>
        <div class="actions"><button class="btn small" type="submit">Save</button><a class="btn ghost small" href="#/forms">Manage forms</a></div></form></section>
    <section class="card"><h3 style="margin-top:0">Waiting to finish (${waiting.length})</h3>
      ${waiting.length ? waiting.map(i => `<div class="hist"><span>${esc(i.name || i.email)}<span class="sub muted">${i.name ? esc(i.email) + " · " : ""}${i.sent_at ? "sent " + fmtDate(i.sent_at) : "not sent"}</span></span>
        <span class="file-actions"><button type="button" class="btn ghost small" data-ob-resend="${i.id}">Send again</button><button type="button" class="btn ghost small" data-ob-del="${i.id}">Remove</button></span></div>`).join("")
        : `<p class="muted">Nobody waiting.</p>`}
      ${joined.length ? `<p class="flabel">Recently joined</p>${joined.map(i => `<div class="hist"><span>✓ ${esc(i.name || i.email)}</span><span class="muted">${fmtDate(i.joined_at)}</span></div>`).join("")}` : ""}</section>
    <p class="note">Signing someone up yourself instead? <a href="#/student/new">Add a student by hand</a>, then use <b>Send login steps</b> on their page.</p>`;
  const send = async id => { const r = await sendEmailFn({ onboard_invite_id: id }); if (r?.error) { toast(r.error, true); return false; } return true; };
  document.getElementById("ob-send").onsubmit = guard(async e => {
    e.preventDefault(); const f = e.target, email = f.email.value.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return toast("Enter a valid email address", true);
    const row = await q(sb.from("onboard_invites").insert({ email, name: nullIfEmpty(f.name.value) }).select("id").single());
    if (await send(row.id)) { toast(`Link sent to ${email}`); route(); }
  });
  document.getElementById("ob-pack").onsubmit = guard(async e => {
    e.preventDefault(); const f = e.target;
    const onboarding = { forms: [...f.querySelectorAll("[name=f]:checked")].map(x => x.value), files: [...f.querySelectorAll("[name=d]:checked")].map(x => x.value) };
    await q(sb.from("schools").update({ onboarding }).eq("id", school.id)); school.onboarding = onboarding; toast("Saved");
  });
  v.addEventListener("click", guard(async e => {
    const r = e.target.closest("[data-ob-resend]"); if (r && await send(r.dataset.obResend)) { toast("Sent again"); route(); }
    const d = e.target.closest("[data-ob-del]");
    if (d) { await q(sb.from("onboard_invites").delete().eq("id", d.dataset.obDel)); toast("Removed"); route(); }
  }));
}

// People › Forms: the dojo's forms, with how many have been sent and completed.
async function viewForms() {
  const v = loading();
  const [forms, reqs, ownFiles] = await Promise.all([
    q(sb.from("forms").select("id,title,active,created_at").eq("active", true).order("created_at")),
    sb.from("files").select("id,title,mime,size,url,path,parents,category,kind,created_at").eq("kind", "library").eq("category", "Forms").order("created_at", { ascending: false }).then(r => r.data || []),
    fetchAll(() => sb.from("form_requests").select("id,form_id,student_id,title,sent_at,completed_at,created_at, students(first_name,last_name)").order("created_at", { ascending: false }).order("id"))
  ]);
  const waiting = reqs.filter(r => !r.completed_at);
  const missing = await fetchAll(() => sb.from("students").select("id").eq("active", true).or("dob.is.null,emergency_phone.is.null").order("id"));
  v.innerHTML = `${subnav("forms")}
    <div class="card onboard"><h3 style="margin-top:0">📋 Let families fill in their own details</h3>
      <p class="note" style="margin-top:0">Send the <b>Student details</b> form. Parents fill in birthdays, contact details, address, emergency contact and medical notes on their phone, and the answers go straight into each student's record.</p>
      ${missing.length ? `<p class="stat" style="margin:6px 0"><b>${missing.length}</b> active student${missing.length === 1 ? " is" : "s are"} missing a birthday or emergency contact.</p>` : ""}
      <div class="actions"><button type="button" class="btn" id="ob-send" ${missing.length ? "" : "data-all=1"}>${missing.length ? `Send it to those ${missing.length}` : "Send it to every active student"}</button>
        ${missing.length ? `<button type="button" class="btn ghost" id="ob-all" data-all="1">Send to everyone</button>` : ""}</div></div>
    <p class="stat">Build forms and send them to parents to fill in (and sign) on their phone: membership applications, <b>feedback surveys</b>, <b>"Are you coming to training?"</b> replies for gradings, camps or holiday classes, permission slips and more.</p>
    <div class="actions" style="margin-bottom:14px"><button class="btn" id="new-tpl">+ New form</button></div>
    <div class="list">${forms.map(fm => {
      const mine = reqs.filter(r => r.form_id === fm.id), done = mine.filter(r => r.completed_at).length;
      return `<a class="row" href="#/form-edit/${fm.id}"><span><strong>${esc(fm.title)}</strong><span class="sub">${mine.length ? `${done} of ${mine.length} filled in` : "Not sent yet"}</span></span><span aria-hidden="true">›</span></a>`;
    }).join("") || `<div class="empty"><h2>No forms yet</h2><p>Start from the membership template; you can edit every question.</p></div>`}</div>
    <p class="note">To send a form: People › Students › <b>Select</b> › tick students › <b>Send form</b>. Or use Send a form on a student's page.</p>
    <h3>Your own form files</h3>
    <p class="note" style="margin-top:0">Already have a form as a PDF or Word document (a medical form, a grading application, a tournament entry)? Upload it here.
      Parents can download it from the Library on their members page, print or fill it in, and hand it back.</p>
    <div class="card" id="own-forms">${ownFiles.map(f => `<div class="hist"><button type="button" class="linkbtn" data-ownopen="${f.id}">📄 ${esc(f.title)}</button>
        <span class="muted">${f.parents ? "Parents can download" : "Staff only"}${f.size ? " · " + fmtSize(f.size) : ""} <button type="button" class="linkbtn danger" data-owndel="${f.id}">Delete</button></span></div>`).join("")
      || `<p class="muted">No form files yet.</p>`}
      <div class="actions"><button type="button" class="btn ghost small" id="own-up">+ Upload a form file</button></div></div>
    <h3>Waiting to be filled in (${waiting.length})</h3>
    <div class="card">${waiting.slice(0, 50).map(r => `<div class="hist"><a href="#/response/${r.id}">${esc(r.students ? fullName(r.students) : "Student")} · ${esc(r.title)}</a><span class="muted">${r.sent_at ? "sent " + fmtDate(r.sent_at) : "not sent"}</span></div>`).join("") || `<p class="muted">Nothing waiting.</p>`}</div>
    <h3>Recently completed</h3>
    <div class="card">${reqs.filter(r => r.completed_at).slice(0, 30).map(r => `<div class="hist"><a href="#/response/${r.id}">${esc(r.students ? fullName(r.students) : "Student")} · ${esc(r.title)}</a><span class="muted">${fmtDate(r.completed_at)}</span></div>`).join("") || `<p class="muted">None yet.</p>`}</div>`;
  const create = guard(async tpl => {
    const rec = tpl === "details" ? detailsTemplate() : tpl === "membership" ? membershipTemplate() : tpl === "feedback" ? feedbackTemplate() : tpl === "rsvp" ? rsvpTemplate()
      : { title: "New form", intro: "", fields: [{ id: fid(), type: "text", label: "Question", required: false }] };
    const row = await q(sb.from("forms").insert(rec).select("id").single());
    location.hash = "#/form-edit/" + row.id;
  });
  const sendDetails = guard(async all => {
    let fm = (await q(sb.from("forms").select("id,title,intro,fields").eq("active", true).eq("title", "Student details").order("created_at").limit(1)))[0];
    if (!fm) fm = await q(sb.from("forms").insert(detailsTemplate()).select("id,title,intro,fields").single());
    const ids = all ? (await fetchAll(() => sb.from("students").select("id").eq("active", true).order("id"))).map(x => x.id) : missing.map(x => x.id);
    if (!ids.length) return toast("No active students yet", true);
    if (!confirm(`Create ${ids.length} link${ids.length === 1 ? "" : "s"} for the Student details form? Next you'll email or text them to each family.`)) return;
    sendLinksSheet(await createFormRequests(fm, ids));
  });
  document.getElementById("ob-send").onclick = e => sendDetails(!!e.currentTarget.dataset.all);
  const obAll = document.getElementById("ob-all"); if (obAll) obAll.onclick = () => sendDetails(true);
  document.getElementById("own-up").onclick = () => sheet("Upload a form file", `<label>Your form (PDF, Word or a photo)<input type="file" name="file" required accept="application/pdf,.pdf,.doc,.docx,image/*"></label>
      <label>Name (leave blank to use the file name)<input name="title" maxlength="150" placeholder="e.g. Medical information form"></label>
      <label class="inline-check"><input type="checkbox" name="parents" checked>Parents can download it from the Library</label>
      <p class="note">Up to ${fmtSize(MAX_UPLOAD)}. To collect answers online with signatures instead, use <b>+ New form</b> above.</p>`, async fm => {
      const file = fm.file.files[0]; if (!file) { toast("Choose a file", true); return false; }
      toast(`Uploading ${file.name}…`);
      await staffUpload(file, { kind: "library", category: "Forms", title: nullIfEmpty(fm.title.value) || undefined, parents: fm.parents.checked });
      toast("Form uploaded"); route();
    }, "Upload");
  document.getElementById("own-forms").addEventListener("click", guard(async e => {
    const o = e.target.closest("[data-ownopen]"); if (o) return openFile(ownFiles.find(f => f.id === o.dataset.ownopen));
    const d = e.target.closest("[data-owndel]");
    if (d) { if (!confirm("Delete this form file? Parents won't be able to download it any more.")) return;
      const r = await filesFn({ action: "delete", file_id: d.dataset.owndel }); if (r.error) return toast(r.error, true); toast("Deleted"); route(); }
  }));
  document.getElementById("new-tpl").onclick = () => sheet("New form", `<div class="checks">
      <label><input type="radio" name="tpl" value="details" checked><span><b>Student details</b><span class="sub muted">Birthday, contact, address, emergency contact and medical. Answers fill in the student's record</span></span></label>
      <label><input type="radio" name="tpl" value="membership"><span><b>Membership application</b><span class="sub muted">Details, medical questions, emergency contact, photo consent and signature</span></span></label>
      <label><input type="radio" name="tpl" value="feedback"><span><b>Feedback survey</b><span class="sub muted">How training's going, what to improve, would they recommend you</span></span></label>
      <label><input type="radio" name="tpl" value="rsvp"><span><b>Coming to training?</b><span class="sub muted">Yes / no replies for a grading, camp or holiday class</span></span></label>
      <label><input type="radio" name="tpl" value="blank"><span><b>Blank form</b><span class="sub muted">Start from scratch</span></span></label></div>
      <p class="note">You can change every question afterwards.</p>`, f => create(f.querySelector("[name=tpl]:checked").value), "Create form");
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
      ${["text", "textarea", "date", "email", "phone"].includes(fl.type) ? `<label class="fe-maps">Also save the answer to the student's record<select data-k="maps">${FIELD_MAPS.filter(([k]) => !k || MAP_OK[k].includes(fl.type)).map(([k, l]) => opt(k, l, fl.maps || "")).join("")}</select></label>` : ""}
    </div>`).join("") || `<p class="muted">No questions yet.</p>`;
  }
  list.oninput = list.onchange = e => {
    const card = e.target.closest(".fe"); if (!card) return;
    const fl = fields[+card.dataset.i], k = e.target.dataset.k; if (!k) return;
    dirty = true;
    if (k === "required") fl.required = e.target.checked;
    else if (k === "options") fl.options = e.target.value.split("\n").map(x => x.trim()).filter(Boolean);
    else if (k === "maps") { if (e.target.value) fl.maps = e.target.value; else delete fl.maps; }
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
  const saveForm = async () => {
    if (fields.filter(f => f.type === "signature").length > 1) throw new Error("Use only one signature per form");
    await q(sb.from("forms").update({ title: document.getElementById("fe-title").value.trim() || "Untitled form", intro: nullIfEmpty(document.getElementById("fe-intro").value), fields }).eq("id", id));
    dirty = false;
  };
  document.getElementById("fe-save").onclick = guard(async () => { await saveForm(); toast("Form saved. Forms already sent keep the version they were sent with."); });
  document.getElementById("fe-del").onclick = guard(async () => {
    if (!confirm("Delete this form? Responses already filled in are kept.")) return;
    await q(sb.from("forms").update({ active: false }).eq("id", id)); dirty = false; toast("Form deleted"); location.hash = "#/forms";
  });
  const editor = document.getElementById("fe-save");
  leaveGuard = { hash: location.hash, items: () => (dirty && document.body.contains(editor) ? [{ name: "this form", save: saveForm, discard: () => { dirty = false; } }] : []) };
  draw();
}

// Send a form to selected students: creates one link per student, then lets you email/text them (siblings grouped).
async function sendFormSheet(ids) {
  const forms = await q(sb.from("forms").select("id,title,intro,fields").eq("active", true).order("created_at"));
  if (!forms.length) { toast("Create a form first in People › Forms", true); location.hash = "#/forms"; return; }
  sheet(`Send a form to ${ids.length} student${ids.length > 1 ? "s" : ""}`, `<label>Form<select name="form_id">${forms.map(f => opt(f.id, f.title)).join("")}</select></label>
    <p class="note">Each student gets their own link. Next you'll email or text the links. Brothers and sisters are grouped into one message to their parent.</p>`, async f => {
    const fm = forms.find(x => x.id === f.form_id.value);
    const rows = await createFormRequests(fm, ids);
    setTimeout(() => sendLinksSheet(rows), 50);
  }, "Create links");
}
// One link per student. Questions that save to the record start with what's already on file (not birthday or medical details).
async function createFormRequests(fm, ids) {
  const PREFILL = ["first_name", "last_name", "email", "phone", "address", "emergency_name", "emergency_phone"];
  const mapped = (fm.fields || []).filter(x => PREFILL.includes(x.maps));
  const recs = mapped.length ? await q(sb.from("students").select("id," + PREFILL.join(",")).in("id", ids)) : [];
  const by = new Map(recs.map(r => [r.id, r]));
  return q(sb.from("form_requests").insert(ids.map(sid => { const st = by.get(sid) || {};
      const prefill = Object.fromEntries(mapped.filter(x => st[x.maps]).map(x => [x.id, st[x.maps]]));
      return { form_id: fm.id, student_id: sid, title: fm.title, form_snapshot: { intro: fm.intro, fields: fm.fields, ...(mapped.length ? { prefill } : {}) } }; }))
      .select("id,token,title,student_id, students(id,first_name,last_name,email,phone, families(name,payer_name,payer_email,payer_phone))"));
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
        <p>${r.completed_at ? "Completed " + fmtDate(r.completed_at) : "Not filled in yet"}</p>${r.updated_at ? `<p>Updated by the parent ${fmtDate(r.updated_at)}</p>` : ""}
        ${r.consent_at ? `<p>Agreed to data storage ${fmtDate(r.consent_at)}</p>` : ""}</div></div>
      ${r.completed_at ? formFieldsHtml(fields, r.answers || {}, true)
        + (r.signature ? `<p class="paper-label">Signed by ${esc(r.signed_name)}</p><img class="sig" src="${esc(r.signature)}" alt="Signature of ${esc(r.signed_name)}">` : "")
        : `<p>Waiting for the parent to fill this in.</p>`}
      ${(r.history || []).length ? `<details class="no-print"><summary class="note">Earlier versions (${r.history.length})</summary>${r.history.slice().reverse().map(h => `<div class="card"><p class="paper-label">As it was on ${fmtDate(h.at)}</p>${formFieldsHtml(fields, h.answers || {}, true)}</div>`).join("")}</details>` : ""}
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

/* ---------- home: what needs attention today ---------- */
const BLUE = "#338ced", ORANGE = "#e76624";   // chart colours, checked for colour-blind readers on the dark background
async function viewHome(mode = "home") {
  const v = loading(), today = todayIso(), owner = isOwner(), school = ctx.school.name;
  const cnt = b => b.then(r => r.count || 0);
  const [students, stats, classes, trials, reviewCount, anns, overdueN, draftN, rep] = await Promise.all([
    fetchAll(() => sb.from("students").select("id,first_name,last_name,email,phone,dob,joined,belt,stripes,family_id,hold_from,hold_until,last_contacted, families(name,payer_name,payer_email,payer_phone)").eq("active", true).order("first_name").order("id")),
    loadStats(),
    q(sb.from("classes").select("*").eq("active", true)),
    q(sb.from("leads").select("id,name,student_name").eq("trial_date", today).in("status", ["new", "booked"])),
    cnt(sb.from("students").select("id", { count: "exact", head: true }).eq("needs_review", true)),
    q(sb.from("announcements").select("*, classes(name)").order("created_at", { ascending: false }).limit(40)),
    owner ? cnt(sb.from("invoices").select("id", { count: "exact", head: true }).is("paid_on", null).eq("draft", false).lt("due_on", today)) : 0,
    owner ? cnt(sb.from("invoices").select("id", { count: "exact", head: true }).eq("draft", true)) : 0,
    owner ? sb.rpc("school_report", { p_months: 2 }).then(r => r.data || null) : null
  ]);
  const [usage, annFiles, threads, reads] = await Promise.all([owner ? loadUsage() : null,
    sb.from("files").select("*").eq("kind", "announcement").then(r => r.data || []),
    sb.from("threads").select("id,kind,title,person,last_at,last_body,last_from_staff").order("last_at", { ascending: false }).limit(50).then(r => r.data || []),
    sb.from("thread_reads").select("*").then(r => r.data || [])]);
  const unreadThreads = threads.filter(t => unreadOf(t, reads));

  // The class on now, or the next one.
  const now = new Date(), nowM = now.getHours() * 60 + now.getMinutes(), dow = now.getDay();
  const endM = c => c.end_time ? mins(c.end_time) : mins(c.start_time) + 90;
  let next = null, inDays = 0;
  for (let d = 0; d < 7 && !next; d++) {
    const wd = (dow + d) % 7;
    next = classes.filter(c => c.weekday === wd && runsOn(c, addDays(todayIso(), d)) && (d > 0 || endM(c) + 15 >= nowM)).sort((a, b) => a.start_time.localeCompare(b.start_time))[0] || null;
    inDays = d;
  }
  const onNow = next && inDays === 0 && mins(next.start_time) - 45 <= nowM;
  const when = !next ? "" : onNow ? "On now" : inDays === 0 ? "Next class today" : inDays === 1 ? "Next class tomorrow" : "Next class " + DAYS[next.weekday];

  // Missing: active, not on hold, no class for 14+ days (or never came, 14+ days after joining).
  const total = s => stats.get(s.id)?.total_classes || 0, last = s => stats.get(s.id)?.last_seen || null;
  const away = s => last(s) ? daysAgo(last(s)) : daysAgo(s.joined);
  const missing = students.filter(s => !onHold(s) && away(s) >= LAPSED_DAYS).sort((a, b) => away(a) - away(b));
  const recentlyMessaged = s => s.last_contacted && daysAgo(s.last_contacted) < 7;
  // Birthdays (next 7 days) and milestones (just reached, or next class).
  const bdays = students.map(s => ({ s, d: birthdayIn(s.dob, 7) })).filter(x => x.d >= 0).sort((a, b) => a.d - b.d);
  const reached = students.filter(s => MILESTONES.includes(total(s)) && last(s) && daysAgo(last(s)) <= 7);
  const soon = students.filter(s => MILESTONES.includes(total(s) + 1) && last(s) && daysAgo(last(s)) <= 14);
  const dayName = d => d === 0 ? "today" : d === 1 ? "tomorrow" : "on " + new Date(addDays(today, d) + "T00:00:00").toLocaleDateString(undefined, { weekday: "long" });
  const current = anns.filter(a => !a.expires_on || a.expires_on >= today), older = anns.filter(a => a.expires_on && a.expires_on < today);
  const thisM = rep?.months?.[rep.months.length - 1];

  const chips = [
    trials.length ? `<a class="chip" href="#/leads">${trials.length} trial${trials.length > 1 ? "s" : ""} today: ${esc(trials.map(t => firstWord(t.student_name || t.name)).join(", "))}</a>` : "",
    reviewCount ? `<a class="chip" href="#/students/review">${reviewCount} new sign-up${reviewCount > 1 ? "s" : ""} to check</a>` : "",
    draftN ? `<a class="chip" href="#/payments">${draftN} draft invoice${draftN > 1 ? "s" : ""} to send</a>` : "",
    overdueN ? `<a class="chip warn" href="#/payments">${overdueN} overdue invoice${overdueN > 1 ? "s" : ""}</a>` : ""
  ].filter(Boolean);
  const missRow = s => {
    const c = contactFor(s), l = last(s);
    return `<div class="inv"><a href="#/student/${s.id}"><strong>${esc(fullName(s))}</strong>
        <span class="sub">${l ? `${away(s)} days since their last class` : `Joined ${away(s)} days ago, hasn't trained yet`}${s.last_contacted ? ` · <b>Messaged ${daysAgo(s.last_contacted) === 0 ? "today" : daysAgo(s.last_contacted) + " days ago"}</b>` : ""}</span></a>
      <div class="actions">${c.email ? `<button type="button" class="btn ghost small" data-miss="${s.id}">Email</button>` : ""}${c.phone ? `<a class="btn ghost small" data-sms="${s.id}" href="${esc(smsHref(c.phone, missYouText(s)))}">Text</a>` : ""}${!c.email && !c.phone ? `<span class="note">No email or phone on file</span>` : ""}</div></div>`;
  };
  const annRow = a => `<div class="ann"><div class="inv-top"><strong>${esc(a.title)}</strong><span><button type="button" class="btn ghost small" data-ann-post="${a.id}">📣 Post</button><button type="button" class="btn ghost small" data-ann-del="${a.id}">Delete</button></span></div>
      ${a.body ? `<p class="ann-body">${esc(a.body)}</p>` : ""}
      ${annFiles.filter(f => f.announcement_id === a.id).map(f => fileRow(f)).join("")}
      <p class="sub">${a.class_id ? esc(a.classes?.name || "One class") : "Everyone"} · ${a.expires_on ? `shows until ${fmtDate(a.expires_on)}` : "no end date"} · ${a.emailed_at ? `emailed ${fmtDate(a.emailed_at)}` : `<button type="button" class="linkbtn" data-ann-mail="${a.id}">Email it now</button>`}</p></div>`;

  const hour = now.getHours(), hello = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const celebrateN = bdays.length + reached.length;
  // Home keeps only what needs doing today. Everything else is one tap away.
  const todo = [
    trials.length ? ["leads", "#/leads", `${trials.length} free trial${trials.length > 1 ? "s" : ""} today`, esc(trials.map(t => firstWord(t.student_name || t.name)).join(", "))] : null,
    reviewCount ? ["forms", "#/students/review", `${reviewCount} new sign-up${reviewCount > 1 ? "s" : ""} to check`, "Check their details and add them to a class"] : null,
    overdueN ? ["alert", "#/payments", `${overdueN} overdue invoice${overdueN > 1 ? "s" : ""}`, "Send a reminder or record a payment", "warn"] : null,
    draftN ? ["card", "#/payments", `${draftN} draft invoice${draftN > 1 ? "s" : ""} to send`, "Check them over, then send"] : null,
    unreadThreads.length ? ["chat", "#/inbox", `${unreadThreads.length} new message${unreadThreads.length > 1 ? "s" : ""}`, esc(unreadThreads.slice(0, 2).map(t => t.kind === "group" ? "Dojo chat" : t.title || t.person).join(", "))] : null,
    missing.length ? ["clock", "#/follow-ups", `${missing.length} student${missing.length > 1 ? "s" : ""} missing`, "Not seen for 2 weeks or more"] : null,
    celebrateN ? ["star", "#/follow-ups", `${celebrateN} birthday${celebrateN > 1 ? "s" : ""} and milestone${celebrateN > 1 ? "s" : ""}`, "Send a quick congratulations"] : null
  ].filter(Boolean);
  const todoRow = ([ic, href, t, sub, cls]) => `<a class="trow${cls ? " " + cls : ""}" href="${href}"><span class="trow-ic">${ico(ic)}</span><span class="trow-t"><b>${t}</b>${sub ? `<small>${sub}</small>` : ""}</span><span class="chev">${ico("chev")}</span></a>`;
  const quick = [["userplus h-blue", "#/onboard", "New student"], ["chat h-purple", "#/inbox", "Messages"], ["megaphone h-red", "#/news", "Announce"],
    owner ? ["card h-green", "#/payments", "Payments"] : ["calendar h-teal", "#/classes", "Timetable"]];
  // All of today's classes, so the hero shows the whole day.
  const todays = classes.filter(c => c.weekday === dow && runsOn(c, today)).sort((a, b) => a.start_time.localeCompare(b.start_time));
  const dayStrip = todays.length > 1 && inDays === 0 ? `<div class="hero-day">${todays.map(c => `<button type="button" class="hd-cls${endM(c) + 15 < nowM ? " done" : ""}${c.id === next.id ? " on" : ""}" data-hd="${c.id}"><b>${fmtTime(c.start_time)}</b>${esc(c.name)}</button>`).join("")}</div>` : "";

  const homeHtml = () => `${planBanner(usage)}
    <section class="hello"><p class="eyebrow">${esc(now.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }))}</p><h1>${hello}</h1></section>
    <section class="card hero">
      ${next ? `<p class="eyebrow">${when}</p><h2>${esc(next.name)}</h2><p class="hero-when">${ico("clock")}${esc(classWhen(next))}</p>
        <div class="actions"><button class="btn" id="go-checkin">${ico("check")}Check in</button><a class="btn ghost" href="#/kiosk">Self check-in</a></div>${dayStrip}`
      : `<h2>Add your classes</h2><p class="muted">Add your weekly timetable to start checking people in.</p><div class="actions"><a class="btn" href="#/classes">Add classes</a></div>`}
    </section>
    ${owner && students.length < 5 ? `<a class="card trow promo" href="#/import"><span class="trow-ic">${ico("upload")}</span><span class="trow-t"><b>Bring your members across</b><small>Import from another app or a spreadsheet, or we'll do it free</small></span><span class="chev">${ico("chev")}</span></a>` : ""}
    <h3 class="sec-h">Today</h3>
    ${todo.length ? `<div class="card tlist">${todo.map(todoRow).join("")}</div>` : `<div class="card allgood"><span class="trow-ic ok">${ico("check")}</span><span><b>You're all caught up</b><small>Nothing needs you right now.</small></span></div>`}
    <div class="quick">${quick.map(([ic, h, l]) => `<a class="qtile" href="${h}"><span class="${icHue(ic)[1].trim()}">${ico(icHue(ic)[0])}</span>${l}</a>`).join("")}</div>
    <div id="home-week"></div>
    ${owner && thisM ? `<h3 class="sec-h">This month <a class="sec-link" href="#/reports">Full report</a></h3>
      <div class="kpis card"><div><b>${thisM.active}</b><span>active</span></div><div><b>+${thisM.new}</b><span>new</span></div><div><b>${thisM.lost ? "−" + thisM.lost : "0"}</b><span>left</span></div><div><b>${money(rep.owing)}</b><span>owing</span></div></div>` : ""}`;

  const followHtml = () => `<div class="page-h"><a class="back" href="#/home">${ico("back")}Home</a><h1>Follow-ups</h1></div>
    <section class="card">
      ${head("h3", `Missing students${missing.length ? ` <span class="pill">${missing.length}</span>` : ""}`, "missing", "Not seen for 2 weeks or more. A quick message brings a lot of people back.")}
      ${missing.length ? `<div class="list">${missing.slice(0, 5).map(missRow).join("")}</div>
        ${missing.length > 5 ? `<div id="miss-more" hidden class="list">${missing.slice(5).map(missRow).join("")}</div><button type="button" class="linkbtn" id="miss-show">Show all ${missing.length}</button>` : ""}
        <div class="actions" style="margin-top:12px"><button type="button" class="btn small" id="miss-all">Email everyone</button></div>`
      : `<p class="muted">Everyone has trained in the last 2 weeks. 👏</p>`}
    </section>
    <section class="card">
      ${head("h3", "Birthdays and milestones", "celebrate", "Celebrate the little wins. Parents love it.")}
      ${bdays.map(({ s, d }) => `<div class="hist"><span>🎂 <a href="#/student/${s.id}">${esc(s.first_name)}</a> ${ageOn(s.dob, addDays(today, d)) ? `turns ${ageOn(s.dob, addDays(today, d))} ` : "has a birthday "}${dayName(d)}</span>
          ${contactFor(s).email ? `<button type="button" class="btn ghost small" data-bday="${s.id}">Send wishes</button>` : ""}</div>`).join("")}
      ${reached.map(s => `<div class="hist"><span>🎉 <a href="#/student/${s.id}">${esc(s.first_name)}</a> reached ${total(s)} classes</span>
          ${contactFor(s).email ? `<button type="button" class="btn ghost small" data-mile="${s.id}">Congratulate</button>` : ""}</div>`).join("")}
      ${soon.map(s => `<div class="hist"><span>⭐ Next class will be <a href="#/student/${s.id}">${esc(s.first_name)}</a>'s ${ordinal(total(s) + 1)}</span></div>`).join("")}
      ${bdays.length || reached.length || soon.length ? "" : `<p class="muted">No birthdays or milestones this week.</p>`}
    </section>`;

  const newsHtml = () => `<div class="page-h"><a class="back" href="#/home">${ico("back")}Home</a><h1>Announcements</h1></div>
    <p class="muted page-sub">Shown on the parents' members page, and emailed if you choose.</p>
    <div class="actions" style="margin:0 0 14px"><button type="button" class="btn" id="ann-new">${ico("plus")}New announcement</button></div>
    <section class="card">${current.map(annRow).join("") || `<p class="muted">Nothing posted right now.</p>`}
      ${older.length ? `<details><summary class="note">Ended (${older.length})</summary>${older.map(annRow).join("")}</details>` : ""}</section>
    <div id="org-home"></div>`;

  v.innerHTML = mode === "follow" ? followHtml() : mode === "news" ? newsHtml() : homeHtml();
  const ho = document.getElementById("home-out"); if (ho) ho.onclick = () => { const items = unsaved(); if (items.length) askLeave(items, signOutNow); else signOutNow(); };
  if (mode === "home") setupCard(v).catch(() => {});
  fillOrgHome(document.getElementById("org-home")).catch(() => null);

  const gc = document.getElementById("go-checkin");
  if (gc) gc.onclick = () => { ci.classId = next.id; ci.date = addDays(today, inDays); location.hash = "#/checkin"; };
  v.querySelectorAll("[data-hd]").forEach(b => b.onclick = () => { ci.classId = b.dataset.hd; ci.date = today; location.hash = "#/checkin"; });
  if (mode === "home") weekCard(document.getElementById("home-week")).catch(() => null);
  const more = document.getElementById("miss-show");
  if (more) more.onclick = () => { document.getElementById("miss-more").hidden = false; more.remove(); };
  const sOf = id => students.find(x => x.id === id);
  const greet = (s, ownText, parentText) => { const c = contactFor(s); return c.viaParent ? `Hi ${c.first},\n\n${parentText}\n\n${school}` : `Hi ${s.first_name},\n\n${ownText}\n\n${school}`; };
  v.addEventListener("click", guard(async e => {
    const t = e.target;
    const m = t.closest("[data-miss]");
    if (m) { const s = sOf(m.dataset.miss), c = contactFor(s);
      return messageSheet({ title: `Email ${c.viaParent ? c.first + " (" + s.first_name + "'s parent)" : s.first_name}`, ids: [s.id], subject: `We miss you at ${school}`, text: missYouText(s),
        markContacted: true, fallback: { email: c.email }, onSent: route }); }
    const sm = t.closest("[data-sms]");
    if (sm) { await markContacted(sm.dataset.sms); return setTimeout(route, 500); }
    if (t.closest("#miss-all")) {
      const todo = missing.filter(s => !recentlyMessaged(s));
      if (!todo.length) { toast("Everyone on the list was messaged in the last week"); return; }
      return messageSheet({ title: `Email ${todo.length} missing student${todo.length > 1 ? "s" : ""}`, ids: todo.map(s => s.id), subject: `We miss you at ${school}`,
        text: `Hi {first},\n\nWe've missed {student} at ${school} lately! Hope all is well. Classes are running as usual and we'd love to see {student} back on the mat soon. Let us know if there's anything we can help with.\n\n${school}`,
        markContacted: true, onSent: route, note: missing.length > todo.length ? `${missing.length - todo.length} messaged in the last week are left out.` : "" });
    }
    const b = t.closest("[data-bday]");
    if (b) { const s = sOf(b.dataset.bday);
      return messageSheet({ title: `Birthday wishes for ${s.first_name}`, ids: [s.id], kind: "progress", subject: `Happy birthday from ${school}! 🎂`, fallback: { email: contactFor(s).email },
        text: greet(s, `Happy birthday from everyone at ${school}! 🎂 Have a fantastic day.`, `Happy birthday to ${s.first_name} from everyone at ${school}! 🎂 We hope ${s.first_name} has a fantastic day.`) }); }
    const ml = t.closest("[data-mile]");
    if (ml) { const s = sOf(ml.dataset.mile), n = total(s);
      return messageSheet({ title: `Congratulate ${s.first_name}`, ids: [s.id], kind: "progress", subject: `${ordinal(n)} class at ${school}! 🎉`, fallback: { email: contactFor(s).email },
        text: greet(s, `You've just trained your ${ordinal(n)} class at ${school}! 🎉 That's a big effort. Keep it up!`, `${s.first_name} has just trained their ${ordinal(n)} class at ${school}! 🎉 That's a big effort. Well done, ${s.first_name}!`) }); }
    if (t.closest("#ann-new")) return announcementSheet(classes);
    const of = t.closest("[data-open]"); if (of) return openFile(annFiles.find(f => f.id === of.dataset.open));
    const ap = t.closest("[data-ann-post]");
    if (ap) { const a = anns.find(x => x.id === ap.dataset.annPost); return socialSheet({ title: "Post this announcement", file: a.title, text: `📣 ${a.title}${a.body ? "\n\n" + a.body : ""}`, image: () => textCardImage(a.title, a.body ? [a.body.slice(0, 120)] : []) }); }
    const am = t.closest("[data-ann-mail]");
    if (am) { if (!confirm("Email this announcement to everyone it's for?")) return; if (reportSend(await sendEmailFn({ announcement_id: am.dataset.annMail }))) route(); return; }
    const ad = t.closest("[data-ann-del]");
    if (ad) { if (!confirm("Delete this announcement? It disappears from the members page.")) return; await q(sb.from("announcements").delete().eq("id", ad.dataset.annDel)); toast("Announcement deleted"); route(); }
  }));
}

// Home › This week: check-ins for each day, against the same days last week.
async function weekCard(el) {
  if (!el) return;
  const today = todayIso(), mon = mondayOf(today), lastMon = addDays(mon, -7), dayN = Math.round((new Date(today) - new Date(mon)) / 864e5);
  const rows = await fetchAll(() => sb.from("attendance").select("class_date").gte("class_date", lastMon).lte("class_date", today).order("class_date"));
  const per = new Map(); rows.forEach(r => per.set(r.class_date, (per.get(r.class_date) || 0) + 1));
  const days = Array.from({ length: 7 }, (_, i) => { const d = addDays(mon, i); return { d, n: per.get(d) || 0, future: i > dayN, today: i === dayN }; });
  const thisWk = days.reduce((a, x) => a + x.n, 0), lastWk = Array.from({ length: dayN + 1 }, (_, i) => per.get(addDays(lastMon, i)) || 0).reduce((a, b) => a + b, 0);
  if (!thisWk && !lastWk) return;
  const max = Math.max(1, ...days.map(x => x.n)), diff = thisWk - lastWk;
  const L = ["M", "T", "W", "T", "F", "S", "S"];
  el.innerHTML = `<h3 class="sec-h">This week <a class="sec-link" href="#/checkin">Check-in</a></h3>
    <div class="card wk"><div class="wk-top"><div><b class="wk-n">${thisWk}</b><span class="muted"> check-in${thisWk === 1 ? "" : "s"}</span></div>
      <span class="wk-diff ${diff > 0 ? "up" : diff < 0 ? "down" : ""}">${diff > 0 ? "▲ " + diff : diff < 0 ? "▼ " + -diff : "Same"} vs last week so far</span></div>
      <div class="wk-bars" role="img" aria-label="Check-ins each day this week: ${days.filter(x => !x.future).map((x, i) => `${DAYS[(i + 1) % 7]} ${x.n}`).join(", ")}">${days.map((x, i) => `<div class="wk-col${x.today ? " today" : ""}${x.future ? " future" : ""}" title="${fmtDate(x.d)}: ${x.n} check-in${x.n === 1 ? "" : "s"}">
        <span class="wk-v">${x.future || !x.n ? "" : x.n}</span><span class="wk-bar"><i style="height:${x.future ? 0 : Math.max(x.n ? 6 : 0, Math.round(x.n / max * 100))}%"></i></span><span class="wk-l">${L[i]}</span></div>`).join("")}</div></div>`;
}

function announcementSheet(classes) {
  const sorted = [...classes].sort((a, b) => a.weekday - b.weekday || a.start_time.localeCompare(b.start_time));
  return sheet("New announcement", `
    <label>Title<input name="title" required maxlength="120" placeholder="e.g. Closed on Monday 26 January"></label>
    <label>Message<textarea name="body" rows="5" maxlength="4000" placeholder="e.g. No classes on the public holiday. See you Tuesday!"></textarea></label>
    <label>Who it's for<select name="class_id">${opt("", "Everyone")}${sorted.map(c => opt(c.id, `${classWhen(c)} ${c.name} (students who've come in the last 8 weeks)`)).join("")}</select></label>
    <label>Show on the members page until<input type="date" name="expires_on" value="${addDays(todayIso(), 14)}"></label>
    <label>Photos, videos or files (optional)<input type="file" name="files" multiple accept="${FILE_ACCEPT}"></label>
    <label class="inline-check"><input type="checkbox" name="email">Also email it now</label>
    <p class="note">Parents who turned on phone notifications get it on their phone either way.</p>`, async f => {
    const bad = [...f.files.files].map(tooBig).find(Boolean); if (bad) { toast(bad, true); return false; }
    const row = await q(sb.from("announcements").insert({ title: f.title.value.trim(), body: f.body.value.trim(), class_id: nullIfEmpty(f.class_id.value),
      expires_on: nullIfEmpty(f.expires_on.value) }).select("id").single());
    if (f.files.files.length) await uploadMany(f.files.files, { kind: "announcement", announcement_id: row.id });
    if (f.email.checked) reportSend(await sendEmailFn({ announcement_id: row.id }));
    else toast("Announcement posted");
    const cid = nullIfEmpty(f.class_id.value);
    let who = null;
    if (cid) who = [...new Set((await fetchAll(() => sb.from("attendance").select("student_id").eq("class_id", cid).gte("class_date", addDays(todayIso(), -56)).order("class_date"))).map(r => r.student_id))];
    if (!who || who.length) pushParents(who, "announcements", f.title.value.trim(), f.body.value.trim().slice(0, 160), "#/p/home");
    route();
  }, "Post");
}

/* ---------- reports (owners) ---------- */
async function viewReports() {
  const v = loading();
  const r = await q(sb.rpc("school_report", { p_months: 12 }));
  const ihCard = document.createElement("section"); ihCard.className = "card no-print"; ihCard.id = "instructor-hours";
  instructorHoursCard(ihCard);
  const M = r.months || [];
  let sel = M.length - 1;
  const mName = (m, style = "long") => new Date(m.start + "T00:00:00").toLocaleDateString("en-AU", { month: style, year: style === "long" ? "numeric" : undefined });
  const perWeek = m => { const days = (new Date(m.end) - new Date(m.start)) / 864e5 + 1; return m.training ? m.checkins / m.training / (days / 7) : 0; };
  const bars = (series, fmt) => {
    const max = Math.max(1, ...M.flatMap(m => series.map(x => Number(m[x.key]) || 0)));
    return `<div class="bars" role="img" aria-label="${esc(series.map(x => x.name).join(" and "))} by month">${M.map((m, i) => `<div class="bar-group ${i === sel ? "on" : ""}" data-m="${i}">
      <div class="bar-stack">${series.map(x => { const val = Number(m[x.key]) || 0;
        return `<span class="cbar" style="height:${Math.max(val ? 3 : 0, Math.round(val / max * 100))}%;background:${x.color}" title="${esc(mName(m))}: ${esc(x.name)} ${esc(fmt(val))}"></span>`; }).join("")}</div>
      <span class="bar-label">${mName(m, "short").slice(0, 1)}</span></div>`).join("")}</div>`;
  };
  const legend = series => series.length > 1 ? `<p class="legend">${series.map(x => `<span><i style="background:${x.color}"></i>${esc(x.name)}</span>`).join("")}</p>` : "";
  const chart = (title, series, fmt) => `<div class="card chart"><h3 style="margin-top:0">${title}</h3>${legend(series)}${bars(series, fmt)}</div>`;
  function draw() {
    const m = M[sel], prev = M[sel - 1];
    const delta = prev ? m.active - prev.active : 0;
    v.innerHTML = `<div class="no-print"><a class="link" href="#/home" style="margin-top:0">‹ Home</a></div>
      ${head("h2", "Reports", "reports", "How your dojo is tracking, month by month.")}
      <div class="no-print"><label>Month<select id="r-month">${M.map((x, i) => opt(i, mName(x) + (i === M.length - 1 ? " (so far)" : ""), sel)).join("")}</select></label>
        <button class="btn ghost small" id="r-print" style="margin:-4px 0 14px">Print or save as PDF</button></div>
      <h3 class="print-only">${esc(ctx.school.name)}: ${esc(mName(m))}</h3>
      <div class="tiles">
        <div class="tile"><span>Active members</span><b>${m.active}</b><small>${prev ? (delta > 0 ? `+${delta}` : delta < 0 ? `−${-delta}` : "no change") + " on " + mName(prev, "long").split(" ")[0] : ""}</small></div>
        <div class="tile"><span>New</span><b>${m.new}</b><small>joined</small></div>
        <div class="tile"><span>Left</span><b>${m.lost}</b><small>archived</small></div>
        <div class="tile"><span>Check-ins</span><b>${m.checkins}</b><small>${m.training} students trained</small></div>
        <div class="tile"><span>Classes per week</span><b>${perWeek(m).toFixed(1)}</b><small>per student who trained</small></div>
        <div class="tile"><span>Collected</span><b>${money(m.collected)}</b><small>invoiced ${money(m.invoiced)}</small></div></div>
      <h3>Right now</h3>
      <div class="tiles"><div class="tile"><span>Active</span><b>${r.active_now}</b><small>${r.on_hold} on hold</small></div>
        <div class="tile"><span>Owing</span><b>${money(r.owing)}</b><small>not paid yet</small></div>
        <div class="tile"><span>Overdue</span><b>${money(r.overdue)}</b><small><a href="#/payments" class="no-print">see who</a></small></div></div>
      <h3>Last 12 months</h3><p class="note no-print" style="margin-top:0">Tap a month to see it above. The highlighted bar is the month you're looking at.</p>
      ${chart("Active members", [{ key: "active", name: "Active members", color: BLUE }], x => String(x))}
      ${chart("New and left", [{ key: "new", name: "New", color: BLUE }, { key: "lost", name: "Left", color: ORANGE }], x => String(x))}
      ${chart("Collected", [{ key: "collected", name: "Collected", color: BLUE }], money)}
      <details class="card no-print"><summary><strong>Show as a table</strong></summary><div class="table-wrap"><table class="tbl">
        <thead><tr><th>Month</th><th>Active</th><th>New</th><th>Left</th><th>Check-ins</th><th>Per week</th><th>Collected</th></tr></thead>
        <tbody>${M.map(x => `<tr><td>${esc(mName(x, "short"))} ${x.month.slice(0, 4)}</td><td>${x.active}</td><td>${x.new}</td><td>${x.lost}</td><td>${x.checkins}</td><td>${perWeek(x).toFixed(1)}</td><td>${money(x.collected)}</td></tr>`).join("")}</tbody></table></div></details>`;
    document.getElementById("r-month").onchange = e => { sel = Number(e.target.value); draw(); };
    document.getElementById("r-print").onclick = () => window.print();
    v.querySelectorAll("[data-m]").forEach(g => g.onclick = () => { sel = Number(g.dataset.m); draw(); window.scrollTo({ top: 0, behavior: "smooth" }); });
    v.appendChild(ihCard);
  }
  draw();
}

/* ---------- check-in ---------- */
async function viewCheckin() {
  const v = loading();
  const today = todayIso();
  if (ctx.school.org_id) await sb.rpc("org_sync_my_sessions").then(() => null, () => null);   // combined sessions added since this club joined
  const [classes, students, isOverdue, stats, trials, reviewCount, profs] = await Promise.all([
    q(sb.from("classes").select("*").eq("active", true)),
    fetchAll(() => sb.from("students").select("id,first_name,last_name,belt,stripes,family_id,dob,rank_system,plan_id,health,medical,medications,clearance_on").eq("active", true).order("first_name")),
    overdueCheck(), loadStats(),
    q(sb.from("leads").select("id,name,student_name").eq("trial_date", today).in("status", ["new", "booked"])),
    sb.from("students").select("id", { count: "exact", head: true }).eq("needs_review", true).then(r => r.count || 0),
    loadProfiles(true).catch(() => new Map()), ensureHols().catch(() => null)
  ]);
  let allow = {};
  if (!classes.length) {
    v.innerHTML = `<div class="empty"><h2>Add your classes first</h2><p>Check-in works one class at a time.</p><a class="btn" href="#/classes">Add classes</a></div>`;
    return;
  }
  const dow = new Date().getDay(), tday = todayIso();
  const sorted = classes.filter(c => classCurrent(c, addDays(tday, -7))).sort((a, b) =>
    (runsOn(a, tday) ? 0 : 1) - (runsOn(b, tday) ? 0 : 1) || a.weekday - b.weekday || a.start_time.localeCompare(b.start_time));
  if (!sorted.length) sorted.push(...classes);
  if (!sorted.some(c => c.id === ci.classId)) ci.classId = sorted[0].id;
  if (!ci.date) ci.date = classDay(sorted.find(c => c.id === ci.classId));
  ci.touched = false;
  const present = new Map(), regular = new Map(), bk = new Map();
  let cx = null, cover = null;
  await loadClassExtras().catch(() => null);
  const total = new Map(students.map(s => [s.id, stats.get(s.id)?.total_classes || 0]));
  let search = "", ciShowAll = false;
  const plansCI = await loadPlans().catch(() => []);
  const CF = studentFilter({ key: "ci-filters", plans: plansCI, sortDefault: "regulars", more: false, onChange: () => draw(),
    sorts: [["regulars", "Regulars of this class first"], ["az", "Name A–Z"]] });

  // "Today" summary: trials, birthdays, new sign-ups, overdue payments.
  const bdays = students.map(s => ({ s, d: birthdayIn(s.dob, 6) })).filter(x => x.d >= 0).sort((a, b) => a.d - b.d);
  const overdueN = students.filter(isOverdue).length;
  const chips = [
    trials.length ? `<a class="chip" href="#/leads">${trials.length} trial${trials.length > 1 ? "s" : ""} today: ${esc(trials.map(t => firstWord(t.student_name || t.name)).join(", "))}</a>` : "",
    bdays.some(x => x.d === 0) ? `<span class="chip">🎂 ${bdays.filter(x => x.d === 0).map(({ s }) => esc(s.first_name)).join(", ")} today</span>` : ""
  ].filter(Boolean);
  void reviewCount; void overdueN;

  v.innerHTML = `${chips.length ? `<div class="chips" aria-label="Today">${chips.join("")}</div>` : ""}
    ${tipHtml("checkin", "Tap a class tile to choose the class, then tap a name to check them in (tap again to undo). <b>📅 Timetable</b> shows other days.")}
    <div class="card ci-pick">
      <div class="ci-pick-top"><label class="ci-date-l">Date<input type="date" id="ci-date" value="${ci.date}"></label>
        <button type="button" class="btn ghost small" id="ci-tt">📅 Timetable</button></div>
      <div class="ci-day" id="ci-day" role="group" aria-label="Classes on this day"></div></div>
    <div class="bar"><input type="search" id="ci-q" placeholder="Search students" aria-label="Search students"><button type="button" class="btn ghost fbtn" id="ci-filt" aria-haspopup="dialog"></button><span class="pill" id="ci-count">0</span></div>
    <p class="stat fsum" id="ci-fsum" hidden></p>
    <p class="stat ci-hidden" id="ci-hidden" hidden></p><p class="stat ci-hidden" id="ci-org" hidden></p>
    <div id="ci-extra"></div>
    <div class="list" id="ci-list"></div>
    <div class="actions" style="margin-top:14px"><a class="btn ghost small" href="#/student/new">+ New student</a><a class="btn ghost small" href="#/kiosk">Self check-in mode</a>${helpBtn("kiosk")}</div>`;

  const list = document.getElementById("ci-list");
  // The classes on the chosen day, as tiles: tap one to check people in to it.
  function drawPick() {
    const day = sorted.filter(c => runsOn(c, ci.date)).sort((a, b) => a.start_time.localeCompare(b.start_time));
    const cur = classes.find(c => c.id === ci.classId);
    const extra = cur && !day.some(c => c.id === cur.id) ? [cur] : [];
    const now = new Date(), hm = String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0");
    const isNow = c => ci.date === todayIso() && c.start_time.slice(0, 5) <= hm && (c.end_time || "23:59").slice(0, 5) > hm;
    document.getElementById("ci-day").innerHTML = (day.length ? "" : `<p class="muted ci-none">No classes on the timetable for ${esc(shortDay(ci.date))}. Pick a date, or open the timetable.</p>`)
      + [...day, ...extra].map(c => { const on = c.id === ci.classId, who = on ? teacherOf(c, cover) : c.instructor;
        return `<button type="button" class="ci-cls ${on ? "on" : ""} ${extra.includes(c) ? "off-day" : ""}" data-ccls="${c.id}" aria-pressed="${on}">
          <span class="ci-cls-t">${fmtTime(c.start_time)}${c.end_time ? "–" + fmtTime(c.end_time) : ""}${isNow(c) ? ' <span class="tag ok">On now</span>' : ""}</span>
          <strong>${esc(c.name)}</strong>${c.audience || c.eligibility ? `<span class="ci-cls-s">${esc(c.audience || eligText(c.eligibility))}</span>` : ""}${who ? `<span class="ci-cls-s">Instructor: ${esc(who)}</span>` : ""}
          ${extra.includes(c) ? `<span class="ci-cls-s">Not usually on ${esc(DAYS[dowOf(ci.date)])}s</span>` : ""}</button>`; }).join("");
  }
  async function timetablePick() {
    let ws = mondayOf(ci.date);
    const wrap = panel("Choose a class", `<div class="ci-ttbox"></div><div class="actions" style="margin-top:12px"><button type="button" class="btn ghost small" data-close>Close</button></div>`);
    wrap.querySelector(".sheet").classList.add("wide");
    const box = wrap.querySelector(".ci-ttbox");
    const show = async () => {
      box.innerHTML = `${weekNav(ws)}<p class="muted">Loading…</p>`;
      const ex = await loadWeekExtras(ws, addDays(ws, 6)).catch(() => ({ cancels: [], counts: [] }));
      box.innerHTML = weekNav(ws) + timetableHtml(sorted, ws, { editable: true, cancels: ex.cancels, counts: ex.counts, locs: kc14.locs });
      box.querySelectorAll(`[data-cls="${ci.classId}"][data-date="${ci.date}"]`).forEach(b => b.classList.add("picked"));
    };
    box.onclick = guard(async e => {
      const w = e.target.closest("[data-wk]"); if (w) { ws = w.dataset.wk === "0" ? mondayOf(todayIso()) : addDays(ws, Number(w.dataset.wk)); return show(); }
      const b = e.target.closest("[data-cls]"); if (!b) return;
      ci.classId = b.dataset.cls; ci.date = b.dataset.date; ci.touched = true;
      document.getElementById("ci-date").value = ci.date; wrap.remove(); await loadAtt();
    });
    await show();
  }
  function draw() {
    const term = search.toLowerCase();
    const clsNow = classes.find(c => c.id === ci.classId) || {};
    let rows = students.filter(s => (fullName(s) + " " + (profs.get(s.id)?.preferred_name || "")).toLowerCase().includes(term)).filter(CF.match);
    // Only the people this class is for (plus anyone already checked in or booked), unless "Show everyone" is on.
    const outside = clsNow.eligibility && !ciShowAll ? rows.filter(s => !fitsClass(clsNow, s, ci.date) && !present.has(s.id) && !bk.has(s.id)) : [];
    if (outside.length) { const out = new Set(outside.map(s => s.id)); rows = rows.filter(s => !out.has(s.id)); }
    if (CF.sort === "regulars") rows = [...rows].sort((a, b) => (bk.get(b.id) === "booked") - (bk.get(a.id) === "booked") || (regular.get(b.id) || 0) - (regular.get(a.id) || 0));
    const cls = classes.find(c => c.id === ci.classId) || {}, nb = [...bk.values()].filter(x => x === "booked").length, nw = bk.size - nb;
    document.getElementById("ci-extra").innerHTML = cx ? `<div class="card notice"><p><strong>This class is cancelled</strong>${cx.reason ? ": " + esc(cx.reason) : ""}</p><div class="actions"><button type="button" class="btn ghost small" id="ci-opts">Class options</button></div></div>`
      : `<div class="ci-meta">${teacherOf(cls, cover) ? `<span class="chip">👤 Instructor: ${esc(teacherOf(cls, cover))}</span>` : ""}${bk.size || cls.booking ? `<span class="chip">📌 ${nb}${cls.capacity ? "/" + cls.capacity : ""} booked${nw ? `, ${nw} on the waitlist` : ""}</span>` : ""}${cls.counts_to_plan === false ? `<span class="chip">Doesn't count towards plans</span>` : ""}<button type="button" class="linkbtn" id="ci-opts">Class options: bookings, cancel, who's teaching</button></div>`;
    document.getElementById("ci-filt").innerHTML = CF.label();
    const fs = document.getElementById("ci-fsum"); fs.hidden = !CF.count();
    if (CF.count()) fs.innerHTML = `${rows.length} match your filters · <button type="button" class="linkbtn" id="ci-clearf">Clear filters</button>`;
    document.getElementById("ci-count").textContent = `${present.size} in class`;
    const orgL = document.getElementById("ci-org");
    orgL.hidden = !clsNow.org_session_id;
    if (clsNow.org_session_id) orgL.innerHTML = `🤝 Combined session for the whole organisation. <a href="#/org-session/${clsNow.org_session_id}">Open the combined check-in</a> to see every club.`;
    const hid = document.getElementById("ci-hidden");
    hid.hidden = !clsNow.eligibility;
    hid.innerHTML = !clsNow.eligibility ? "" : ciShowAll ? `Showing everyone · <button type="button" class="linkbtn" data-ci-all="0">Only ${esc(eligText(clsNow.eligibility))}</button>`
      : `For ${esc(eligText(clsNow.eligibility))}${outside.length ? ` · ${outside.length} others hidden` : ""} · <button type="button" class="linkbtn" data-ci-all="1">Show everyone</button>`;
    if (!students.length) { list.innerHTML = `<div class="empty"><h2>No students yet</h2><p>Add your first student to start checking people in.</p><a class="btn" href="#/student/new">Add student</a></div>`; return; }
    list.innerHTML = rows.map(s => {
      const on = present.has(s.id), n = total.get(s.id) || 0;
      const tags = (isBirthday(s.dob, ci.date) ? ` <span class="tag new">🎂 Birthday${ageOn(s.dob, ci.date) ? ", turns " + ageOn(s.dob, ci.date) : ""}</span>` : "")
        + (on && MILESTONES.includes(n) ? ` <span class="tag ok">🎉 ${ordinal(n)} class</span>` : "")
        + (!on && MILESTONES.includes(n + 1) ? ` <span class="tag">${ordinal(n + 1)} class next</span>` : "")
        + (isOverdue(s) ? ` <span class="tag warn">Payment overdue</span>` : "") + (allow[s.id] ? " " + allowTag(allow[s.id]) : "")
        + (bk.get(s.id) === "booked" ? ` <span class="tag new">📌 Booked</span>` : bk.get(s.id) === "waitlist" ? ` <span class="tag">Waitlist</span>` : "");
      const pr = profs.get(s.id);
      return `<button class="row checkin ${on?"on":""}" data-id="${s.id}" aria-pressed="${on}">${avatar(s, pr, 42)}
      <span class="ci-main"><strong>${esc(shownName(s, pr))}</strong>${tags}<span class="sub belt-line">${beltOf(s)}<span>${esc(beltText(s))}</span></span>${pr?.instructor_note ? `<span class="sub ci-note">⚠ ${esc(pr.instructor_note)}</span>` : ""}${hasHealthNote(s) ? `<span class="sub ci-note ci-health">⚕ ${esc(healthLine(s))}${needsClearance(s) ? " · no doctor's clearance yet" : ""}</span>` : ""}</span><span class="tick">${on?"✓":""}</span></button>`;
    }).join("") || `<p class="muted">No match.</p>`;
  }
  async function loadAtt() {
    present.clear(); regular.clear();
    bk.clear();
    const [rows, recent, books, canc, cov] = await Promise.all([
      q(sb.from("attendance").select("id,student_id").eq("class_id", ci.classId).eq("class_date", ci.date)),
      // who usually comes to this class (last 8 weeks)
      fetchAll(() => sb.from("attendance").select("student_id").eq("class_id", ci.classId).gte("class_date", addDays(ci.date, -56)).lt("class_date", ci.date).order("class_date")),
      sb.from("class_bookings").select("student_id,status").eq("class_id", ci.classId).eq("class_date", ci.date).neq("status", "cancelled").then(r => r.data || []),
      sb.from("class_cancellations").select("*").eq("class_id", ci.classId).eq("class_date", ci.date).maybeSingle().then(r => r.data || null),
      sb.from("class_covers").select("*").eq("class_id", ci.classId).eq("class_date", ci.date).maybeSingle().then(r => r.data || null, () => null)
    ]);
    books.forEach(b => bk.set(b.student_id, b.status)); cx = canc; cover = cov;
    drawPick();
    rows.forEach(r => present.set(r.student_id, r.id));
    recent.forEach(r => regular.set(r.student_id, (regular.get(r.student_id) || 0) + 1));
    allow = await loadAllowances(ci.date);
    draw();
  }
  const countsNow = () => (classes.find(c => c.id === ci.classId) || {}).counts_to_plan !== false;
  list.onclick = guard(async e => {
    const b = e.target.closest(".row.checkin"); if (!b) return;
    const sid = b.dataset.id, cur = present.get(sid);
    if (cur === "pending") return;
    if (cur) {
      present.delete(sid); total.set(sid, Math.max(0, (total.get(sid) || 1) - 1));
      if (allow[sid] && !allow[sid].off && countsNow()) allow[sid].used = Math.max(0, allow[sid].used - 1);
      draw();
      const { error } = await sb.from("attendance").delete().eq("id", cur);
      if (error) { toast(error.message, true); await loadAtt(); }
    } else {
      present.set(sid, "pending"); draw();
      const { data, error } = await sb.from("attendance").insert({ student_id: sid, class_id: ci.classId, class_date: ci.date }).select("id").single();
      if (error) { present.delete(sid); draw(); toast(error.message, true); return; }
      present.set(sid, data.id); total.set(sid, (total.get(sid) || 0) + 1);
      const a = countsNow() ? allow[sid] : null; if (a && !a.off) a.used++;
      draw();
      const n = total.get(sid), st = students.find(x => x.id === sid);
      if (a && !a.off && a.used > a.limit) toast(`${st.first_name} has now used ${a.used} of ${a.limit} class${a.limit === 1 ? "" : "es"} ${a.label}.`, true);
      else if (MILESTONES.includes(n)) awardPop(st, n);
    }
  });
  document.getElementById("ci-filt").onclick = () => CF.open();
  document.getElementById("ci-fsum").onclick = e => { if (e.target.closest("#ci-clearf")) CF.clear(); };
  document.getElementById("ci-extra").onclick = guard(async e => { if (!e.target.closest("#ci-opts")) return;
    await classDateSheet(classes.find(c => c.id === ci.classId), ci.date, loadAtt); });
  document.getElementById("ci-day").onclick = guard(async e => {
    const b = e.target.closest("[data-ccls]"); if (!b || b.dataset.ccls === ci.classId) return;
    ci.classId = b.dataset.ccls; ciShowAll = false; await loadAtt();
  });
  document.getElementById("ci-tt").onclick = guard(timetablePick);
  document.getElementById("ci-date").onchange = guard(async e => {
    if (!e.target.value) return;
    ci.date = e.target.value; ci.touched = true;
    // Keep the class if it runs that day; otherwise switch to the first class that does.
    const cur = classes.find(c => c.id === ci.classId);
    if (!cur || !runsOn(cur, ci.date)) { const first = sorted.filter(c => runsOn(c, ci.date)).sort((a, b) => a.start_time.localeCompare(b.start_time))[0]; if (first) ci.classId = first.id; }
    await loadAtt();
  });
  document.getElementById("ci-q").oninput = e => { search = e.target.value; draw(); };
  document.getElementById("ci-hidden").onclick = e => { const b = e.target.closest("[data-ci-all]"); if (!b) return; ciShowAll = b.dataset.ciAll === "1"; draw(); };
  draw(); await loadAtt();
}

/* ---------- one Filters button: sort order plus kids/adults, age, belt, plan, family, joined, last seen ---------- */
// opts: { key (storage name), plans, last (Map id -> last seen date), sorts: [[key, label]], sortDefault, onChange }
function studentFilter({ key, plans = [], last = new Map(), sorts = [], sortDefault, onChange, more = true }) {
  const R = rankSet(), kidsAge = R.until || 18;
  const isKid = s => R.kids ? sysOf(s) === "kids" : (s.dob ? ageOn(s.dob) < 18 : false);
  const FL0 = { sort: sortDefault, group: "", ageMin: "", ageMax: "", belts: [], plans: [], family: "", joined: "", seen: "", bday: false, contact: false };
  let fl = { ...FL0 };
  try { fl = { ...FL0, ...JSON.parse(localStorage.getItem(key) || "{}") }; } catch { /* ignore */ }
  if (!sorts.some(([k]) => k === fl.sort)) fl.sort = sortDefault;
  const store = () => { try { localStorage.setItem(key, JSON.stringify(fl)); } catch { /* ignore */ } };
  const count = () => ["group", "family", "joined", "seen"].filter(k => fl[k]).length + (fl.ageMin !== "" || fl.ageMax !== "" ? 1 : 0)
    + (fl.belts.length ? 1 : 0) + (fl.plans.length ? 1 : 0) + (fl.bday ? 1 : 0) + (fl.contact ? 1 : 0);
  const match = s => {
    const age = s.dob ? ageOn(s.dob) : null;
    if (fl.group === "kids" && !isKid(s)) return false;
    if (fl.group === "adults" && isKid(s)) return false;
    if (fl.ageMin !== "" && (age == null || age < Number(fl.ageMin))) return false;
    if (fl.ageMax !== "" && (age == null || age > Number(fl.ageMax))) return false;
    if (fl.belts.length && !fl.belts.includes(s.belt || "")) return false;
    if (fl.plans.length && !fl.plans.includes(s.plan_id || "none")) return false;
    if (fl.family === "yes" && !s.family_id) return false;
    if (fl.family === "no" && s.family_id) return false;
    if (fl.joined && s.joined && daysAgo(s.joined) > Number(fl.joined)) return false;
    if (fl.seen) { const d = last.get(s.id) ? daysAgo(last.get(s.id)) : 99999; if (fl.seen.startsWith("-") ? d > -Number(fl.seen) : d < Number(fl.seen)) return false; }
    if (fl.bday && !(s.dob && Number(s.dob.slice(5, 7)) === new Date().getMonth() + 1)) return false;
    if (fl.contact && (s.email || s.phone || s.families?.payer_email || s.families?.payer_phone)) return false;
    return true;
  };
  const chips = (name, items, chosen, type = "checkbox") => `<div class="fchips">${items.map(([v, l, extra = ""]) => `<label class="fchip"><input type="${type}" name="${name}" value="${esc(v)}" ${(type === "radio" ? chosen === v : chosen.includes(v)) ? "checked" : ""}><span>${extra}${esc(l)}</span></label>`).join("")}</div>`;
  function open() {
    const beltItems = [...(R.kids || []), ...R.adults.filter(r => !(R.kids || []).some(k => k.n === r.n))].map(r => [r.n, r.n, beltSvg(r, 0, null, 30) + " "]);
    const f = sheet("Sort and filter", `
      ${sorts.length > 1 ? `<p class="flabel">Sort by</p>${chips("sort", sorts, fl.sort, "radio")}` : ""}
      <p class="flabel">Kids or adults</p>${chips("group", [["", "Everyone"], ["kids", R.kids ? `Kids ranks (under ${kidsAge})` : "Kids (under 18)"], ["adults", R.kids ? "Adult ranks" : "Adults (18+)"]], fl.group, "radio")}
      <p class="flabel">Age</p><div class="grid2"><label>From<input type="number" name="ageMin" min="0" max="99" value="${esc(fl.ageMin)}" placeholder="Any"></label><label>To<input type="number" name="ageMax" min="0" max="99" value="${esc(fl.ageMax)}" placeholder="Any"></label></div>
      <p class="flabel">Belt</p>${chips("belts", beltItems, fl.belts)}
      ${plans.length ? `<p class="flabel">Plan</p>${chips("plans", [...plans.map(p => [p.id, p.name]), ["none", "No plan"]], fl.plans)}` : ""}
      ${more ? `<p class="flabel">Family</p>${chips("family", [["", "Any"], ["yes", "In a family"], ["no", "Not in a family"]], fl.family, "radio")}
      <p class="flabel">Joined</p>${chips("joined", [["", "Any time"], ["30", "Last 30 days"], ["90", "Last 3 months"], ["365", "Last year"]], fl.joined, "radio")}
      <p class="flabel">Last seen</p>${chips("seen", [["", "Any time"], ["-7", "This week"], ["-30", "Last 30 days"], ["30", "Not for 30+ days"], ["90", "Not for 90+ days"]], fl.seen, "radio")}
      <p class="flabel">Other</p><div class="checks"><label><input type="checkbox" name="bday" ${fl.bday ? "checked" : ""}>Birthday this month</label><label><input type="checkbox" name="contact" ${fl.contact ? "checked" : ""}>Missing an email and phone</label></div>` : ""}
      <button type="button" class="linkbtn" data-clearf style="margin-top:10px">Clear all filters</button>`, f => {
      const val = n => f.querySelector(`[name=${n}]:checked`)?.value ?? "";
      fl = { sort: val("sort") || fl.sort, group: val("group"), ageMin: f.ageMin.value, ageMax: f.ageMax.value, belts: [...f.querySelectorAll("[name=belts]:checked")].map(x => x.value),
        plans: [...f.querySelectorAll("[name=plans]:checked")].map(x => x.value), family: more ? val("family") : "", joined: more ? val("joined") : "", seen: more ? val("seen") : "",
        bday: !!f.bday?.checked, contact: !!f.contact?.checked };
      store(); onChange();
    }, "Show students");
    f.querySelector("[data-clearf]").onclick = () => { clear(); f.closest(".sheet-wrap").remove(); };
  }
  const clear = () => { fl = { ...FL0, sort: fl.sort }; store(); onChange(); };
  // The button label says what's on: "Filters", or "Sorted: A–Z · 2 filters".
  const label = () => { const n = count(), so = sorts.find(([k]) => k === fl.sort), def = fl.sort === sortDefault;
    return `<span aria-hidden="true">⚙</span> ${n ? `Filters <b class="fcount">${n}</b>` : "Sort & filter"}${!def && so ? `<span class="fsort"> · ${esc(so[1])}</span>` : ""}`; };
  return { match, count, open, clear, label, get sort() { return fl.sort; } };
}


/* ---------- feedback about the app: goes to KyuConnect support ---------- */
function feedbackSheet() {
  const f = sheet("Send feedback", `
    <p class="note" style="margin-top:0">This goes straight to the ${esc(APP)} team (not to your ${clubWord()}). Thank you, it really helps.</p>
    <p class="flabel">What's it about?</p>
    <div class="fchips">${[["idea", "💡 An idea"], ["problem", "🐞 Something's not working"], ["praise", "🙌 Something I like"], ["other", "💬 Other"]].map(([k, l], i) => `<label class="fchip"><input type="radio" name="kind" value="${k}" ${i ? "" : "checked"}><span>${l}</span></label>`).join("")}</div>
    <p class="flabel">How would you rate ${esc(APP)}? (optional)</p>
    <div class="fchips stars">${[1, 2, 3, 4, 5].map(n => `<label class="fchip"><input type="radio" name="rating" value="${n}"><span>${"★".repeat(n)}</span></label>`).join("")}</div>
    <label>Your feedback<textarea name="message" rows="5" maxlength="4000" required placeholder="Tell us what you think, or what went wrong and what you were doing at the time."></textarea></label>
    <p class="note">We'll see your email address so we can reply, and which page you were on.</p>`, async f => {
    const rating = f.querySelector("[name=rating]:checked")?.value;
    const row = await q(sb.from("app_feedback").insert({ kind: f.querySelector("[name=kind]:checked").value, rating: rating ? Number(rating) : null,
      message: f.message.value.trim(), page: location.hash.slice(0, 200), device: navigator.userAgent.slice(0, 300) }).select("id").single());
    sb.functions.invoke("send-email", { body: { feedback_id: row.id } }).catch(() => { /* it's saved either way */ });
    toast("Thanks! Your feedback has been sent.");
  }, "Send feedback");
  return f;
}

/* ---------- deleting your own account (required for Google Play) ---------- */
async function deleteAccountSheet() {
  let soleOwner = false;
  if (ctx.school && isOwner()) { const team = await sb.rpc("staff_list").then(r => r.data || []); soleOwner = team.filter(t => t.role === "owner").length <= 1; }
  const name = ctx.school?.name || "";
  sheet("Delete my account", ctx.school ? (soleOwner
    ? `<p><b>You're the only owner of ${esc(name)}.</b> Deleting your account also deletes the ${clubWord()} and <b>everything in it</b>: students, families, attendance, gradings, invoices, forms, files and messages. This can't be undone.</p>
       <p class="note">${schoolActive(ctx.school) ? `Download a backup first (Settings › Import, Xero and backups). If you pay for ${esc(APP)}, cancel your subscription first under Settings › Subscription.` : "Download a backup first under <b>Your data</b> if you want to keep a copy."}</p>
       <label>Type <b>${esc(name)}</b> to confirm<input name="confirm" required autocomplete="off"></label>`
    : `<p>Your login will be deleted and you'll lose access to ${esc(name)}. The ${clubWord()} and its records stay, run by its other owner${isOwner() ? "s" : ""}.</p>`)
    : `<p>Your login, your profile and your notification choices will be deleted. Your ${clubWord()} keeps its own records about your children (like attendance and invoices). Ask the ${clubWord()} if you'd like those removed too.</p>`,
  async f => {
    if (!confirm("Delete your account now? This can't be undone.")) return false;
    await q(sb.rpc("delete_my_account", { p_confirm: f.confirm ? f.confirm.value : "" }));
    toast("Your account has been deleted.");
    setTimeout(() => sb.auth.signOut(), 800);
  }, "Delete my account");
}

/* ---------- feedback: a floating button in the Google Play app (testers), also in Help ---------- */
const FEEDBACK_KINDS = [["bug", "🐞 Something's broken"], ["confusing", "🤔 Something's confusing"], ["idea", "💡 An idea"], ["praise", "👍 Something I like"]];
function feedbackSheet() {
  if (!uid) return;
  sheet("Send feedback", `<p class="note">Thanks for testing ${esc(APP)}. Tell us what went wrong, what was confusing or what you'd like. We read every message and it goes straight into the next update.</p>
    <label>What's it about?<select name="kind">${FEEDBACK_KINDS.map(([k, l]) => `<option value="${k}">${l}</option>`).join("")}</select></label>
    <label>Your feedback<textarea name="message" rows="5" required minlength="3" maxlength="4000" placeholder="e.g. When I tapped Check in on the Classes page, nothing happened."></textarea></label>
    <p class="note">We'll include which page you were on (${esc((location.hash || "#/home").split("?")[0])}) so we can find it. We may reply to ${esc(ctx?.email || "your email")}.</p>`,
  async f => {
    await q(sb.from("app_feedback").insert({ kind: f.kind.value, message: f.message.value.trim(), school_id: ctx?.school?.id || ctx?.parent?.students?.find(k => k.school?.id)?.school?.id || null, email: ctx?.email || null,
      role: ctx?.role || (ctx?.school ? "staff" : "parent"), page: (location.hash || "#/home").split("?")[0], build: "63", android: IN_ANDROID_APP, device: navigator.userAgent.slice(0, 300) }));
    toast("Thanks! Your feedback has been sent.");
  }, "Send");
}
function feedbackButton() {
  let b = document.getElementById("kc-fb");
  if (!IN_ANDROID_APP || !uid) { if (b) b.remove(); return; }
  if (b) return;
  b = document.createElement("button");
  b.id = "kc-fb"; b.type = "button"; b.className = "kc-fb"; b.textContent = "💬 Feedback"; b.setAttribute("aria-label", "Send feedback");
  b.onclick = feedbackSheet;
  document.body.appendChild(b);
}
document.addEventListener("click", e => { if (e.target.closest("[data-feedback]")) { e.preventDefault(); feedbackSheet(); } });

/* ---------- notifications: a list of what needs your attention, under the 🔔 ---------- */
const STAFF_ALERTS = [["messages", "Messages from parents"], ["signups", "New online sign-ups"], ["forms", "Forms filled in"], ["trials", "Trial classes today"],
  ["leads", "New enquiries"], ["birthdays", "Birthdays today"], ["allowance", "Students who've used their classes"], ["profiles", "Profile changes by parents"], ["overdue", "Overdue payments"],
  ["homework", "Homework videos to check"], ["autopay", "Automatic payments that failed"], ["paidclaim", "Parents saying they've paid"]];
const PARENT_ALERTS = [["messages", "Messages from the dojo"], ["classnow", "A class is on now (check in)"], ["forms", "Forms to fill in"], ["invoices", "Invoices due"],
  ["announcements", "Announcements"], ["gradings", "Gradings and belts"], ["allowance", "Classes left on your plan"], ["birthdays", "Birthdays"]];
let myNotifyCache = null;
async function myNotify(force) {
  if (myNotifyCache && !force) return myNotifyCache;
  const { data } = await sb.from("parent_profiles").select("notify").eq("user_id", ctx.uid).maybeSingle();
  return (myNotifyCache = data?.notify || {});
}
const alertOn = (n, k) => (n?.app || {})[k] !== false;
const seenKey = () => "kc-alerts-seen-" + (ctx.uid || "");
const alertsSeen = () => { try { return localStorage.getItem(seenKey()) || ""; } catch { return ""; } };
const markAlertsSeen = () => { try { localStorage.setItem(seenKey(), new Date().toISOString()); } catch { /* ignore */ } };
let staffAlertCache = null;
async function staffAlerts(force) {
  if (staffAlertCache && !force && Date.now() - staffAlertCache.t < 90000) return staffAlertCache.items;
  const today = todayIso(), since = addDays(today, -14), n = await myNotify(), own = isOwner();
  const ok = r => r.data || [];
  const [studs, review, forms, threads, reads, trials, leads, overdue, allow, profs, hw, apf] = await Promise.all([
    fetchAll(() => sb.from("students").select("id,first_name,last_name,dob").eq("active", true).order("id")).catch(() => []),
    sb.from("students").select("id,first_name,last_name,created_at").eq("needs_review", true).then(ok),
    sb.from("form_requests").select("id,title,completed_at, students(first_name,last_name)").gte("completed_at", since).order("completed_at", { ascending: false }).limit(30).then(ok),
    sb.from("threads").select("id,kind,title,person,last_at,last_body,last_from_staff").order("last_at", { ascending: false }).limit(50).then(ok),
    sb.from("thread_reads").select("*").then(ok),
    sb.from("leads").select("id,name,student_name").eq("trial_date", today).in("status", ["new", "booked"]).then(ok),
    sb.from("leads").select("id,name,student_name,created_at").eq("status", "new").gte("created_at", since).then(ok),
    own ? sb.from("invoices").select("id", { count: "exact", head: true }).is("paid_on", null).eq("draft", false).lt("due_on", today).then(r => r.count || 0) : 0,
    loadAllowances(today),
    sb.from("student_profiles").select("student_id,updated_at").eq("updated_by", "parent").gte("updated_at", since).then(ok),
    sb.from("files").select("id,student_id,title,created_at").eq("category", "Homework").is("reviewed_at", null).gte("created_at", since).then(ok),
    own ? sb.from("invoices").select("id,number,autopay_tried_at").is("paid_on", null).not("autopay_error", "is", null).gte("autopay_tried_at", since).then(ok) : []]);
  const claims = own ? await sb.from("invoices").select("id,number,amount,parent_paid_at, students(first_name,last_name), families(name,payer_name)").is("paid_on", null).not("parent_paid_at", "is", null).gte("parent_paid_at", since).then(ok).catch(() => []) : [];
  const healthUp = await sb.from("students").select("id,first_name,last_name,health,medical,medications,health_updated_at,health_updated_by").in("health_updated_by", ["parent", "form", "signup"]).gte("health_updated_at", since).then(ok).catch(() => []);
  const S = new Map(studs.map(s => [s.id, s])), nm = id => S.get(id) ? fullName(S.get(id)) : "A student", items = [];
  const add = (k, icon, title, href, at) => { if (alertOn(n, k)) items.push({ k, icon, title, href, at }); };
  threads.filter(t => unreadOf(t, reads)).forEach(t => add("messages", "💬", `${t.kind === "group" ? "Dojo chat" : esc(t.title || t.person)}: ${esc((t.last_body || "").slice(0, 80))}`, "#/inbox/" + t.id, t.last_at));
  review.forEach(s => add("signups", "📝", `<b>${esc(fullName(s))}</b> signed up online. Check their details.`, "#/student/" + s.id, s.created_at));
  forms.forEach(r => add("forms", "✅", `<b>${esc(r.students ? fullName(r.students) : "A student")}</b> filled in ${esc(r.title)}`, "#/response/" + r.id, r.completed_at));
  trials.forEach(l => add("trials", "🥋", `Trial class today: <b>${esc(l.student_name || l.name)}</b>`, "#/lead/" + l.id, today + "T00:00:00"));
  leads.forEach(l => add("leads", "📨", `New enquiry from <b>${esc(l.student_name || l.name)}</b>`, "#/lead/" + l.id, l.created_at));
  studs.filter(s => isBirthday(s.dob, today)).forEach(s => add("birthdays", "🎂", `<b>${esc(fullName(s))}</b> has a birthday today${ageOn(s.dob) ? ` (${ageOn(s.dob)})` : ""}`, "#/student/" + s.id, today + "T00:00:00"));
  Object.entries(allow).filter(([, a]) => !a.off && a.used >= a.limit).forEach(([id, a]) => add("allowance", "🎫", `<b>${esc(nm(id))}</b> has used ${a.used} of ${a.limit} class${a.limit === 1 ? "" : "es"} ${esc(a.label)}`, "#/student/" + id, today + "T00:00:00"));
  profs.forEach(p => add("profiles", "👤", `A parent updated <b>${esc(nm(p.student_id))}</b>'s profile`, "#/student/" + p.student_id, p.updated_at));
  claims.forEach(i => add("paidclaim", "💸", `<b>${esc(i.families?.payer_name || i.families?.name || (i.students ? fullName(i.students) : "A parent"))}</b> says they've paid <b>${esc(invNo(i))}</b> (${money(i.amount)}). Check your bank, then confirm.`, "#/invoice/" + i.id, i.parent_paid_at));
  healthUp.forEach(st => add("profiles", "⚕", `<b>${esc(fullName(st))}</b>'s health details were ${st.health_updated_by === "signup" ? "given at sign-up" : "updated"}${healthYes(st).length ? `: ${esc(healthYes(st).map(k => HEALTH_LABEL[k]).join(", "))}` : ""}`, "#/student/" + st.id, st.health_updated_at));
  hw.forEach(f => add("homework", "🎥", `<b>${esc(nm(f.student_id))}</b> sent a homework video: ${esc(f.title)}`, "#/homework", f.created_at));
  apf.forEach(i => add("autopay", "⚠️", `Automatic payment failed for <b>${esc(invNo(i))}</b>`, "#/invoice/" + i.id, i.autopay_tried_at));
  if (own && overdue) add("overdue", "💳", `<b>${overdue}</b> invoice${overdue === 1 ? " is" : "s are"} overdue`, "#/payments", today + "T00:00:00");
  items.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  staffAlertCache = { t: Date.now(), items };
  return items;
}
function parentAlerts(data, kids) {
  const n = data.profile?.notify || {}, today = todayIso(), items = [];
  const add = (k, icon, title, href, at) => { if (alertOn(n, k)) items.push({ k, icon, title, href, at }); };
  if (data.unread) add("messages", "💬", `You have <b>${data.unread}</b> new message${data.unread > 1 ? "s" : ""} from the ${clubWord()}`, "#/p/messages", new Date().toISOString());
  kids.forEach(k => {
    if (k.class_now && !k.class_now.checked_in) add("classnow", "🥋", `<b>${esc(k.class_now.name)}</b> is on now. Check ${esc(k.first_name)} in`, "#/p/home", new Date().toISOString());
    const a = k.allowance;
    if (a && !a.off && a.used >= a.limit) add("allowance", "🎫", `${esc(k.first_name)} has used ${a.used} of ${a.limit} class${a.limit === 1 ? "" : "es"} ${esc(a.label)}`, "#/p/progress", today + "T00:00:00");
    else if (a && !a.off && a.limit - a.used === 1) add("allowance", "🎫", `${esc(k.first_name)} has 1 class left ${esc(a.label)}`, "#/p/progress", today + "T00:00:00");
    (k.gradings || []).filter(g => g.graded_on >= addDays(today, -30)).slice(0, 2).forEach(g => add("gradings", "🎉", `${esc(k.first_name)} was awarded <b>${esc(rankLabel(g.belt, k, k.school))}</b>${g.stripes ? ` (${g.stripes} stripe${g.stripes > 1 ? "s" : ""})` : ""}`, "#/p/progress", g.graded_on + "T00:00:00"));
    const g = gradingProgress(k, k.stats || {}, k.school, null);
    if (g.ready && nextRank(k, k.school)) add("gradings", "⭐", `${esc(k.first_name)} is ready for their next grading`, "#/p/progress", today + "T00:00:00");
    if (k.dob && isBirthday(k.dob, today)) add("birthdays", "🎂", `Happy birthday, ${esc(k.first_name)}!`, "#/p/home", today + "T00:00:00");
  });
  (data.forms || []).filter(x => !x.completed_at).forEach(x => add("forms", "📝", `Please fill in <b>${esc(x.title)}</b> for ${esc(x.student)}`, "#/form/" + x.token, new Date().toISOString()));
  (data.invoices || []).filter(i => !i.paid_on).forEach(i => add("invoices", "💳", `${esc(i.description)}: <b>${money(i.amount)}</b> ${i.due_on < today ? "is overdue" : "due " + fmtDate(i.due_on)}`, "#/p/me", i.issued_on + "T00:00:00"));
  (data.announcements || []).filter(x => x.created_at >= addDays(today, -21)).forEach(x => add("announcements", "📣", `<b>${esc(x.title)}</b>`, "#/p/home", x.created_at));
  return items.sort((a, b) => String(b.at).localeCompare(String(a.at)));
}
const alertList = (items, seen) => items.length ? `<div class="alerts">${items.map(x => `<a class="alert ${x.at > seen ? "new" : ""}" href="${x.href}"><span class="alert-ic" aria-hidden="true">${x.icon}</span><span class="alert-t"><span>${x.title}</span><small>${x.at ? fmtDate(x.at.slice(0, 10)) : ""}</small></span>${x.at > seen ? `<span class="tag new">New</span>` : ""}</a>`).join("")}</div>`
  : `<div class="empty"><h2>You're all caught up</h2><p>New messages, sign-ups, forms and more will show here.</p></div>`;
const bellHtml = href => `<a class="bell" href="${href}" aria-label="Notifications">${ico("bell")}<b class="bell-n" hidden></b></a>`;
function setBell(n) { document.querySelectorAll(".bell-n").forEach(b => { b.hidden = !n; b.textContent = n > 9 ? "9+" : String(n); }); document.querySelectorAll(".bell").forEach(b => b.setAttribute("aria-label", n ? `Notifications, ${n} new` : "Notifications")); }
async function updateStaffBell() { try { const items = await staffAlerts(); const seen = alertsSeen(); setBell(items.filter(x => x.at > seen).length); } catch { /* not important */ } }
async function viewAlerts() {
  const v = loading();
  const items = await staffAlerts(true), seen = alertsSeen();
  v.innerHTML = `<button type="button" class="link backlink" data-back>‹ Back</button>${head("h2", "Notifications", "", "What needs your attention, newest first.")}${alertList(items, seen)}
    <p class="note" style="margin-top:14px"><a href="#/settings/notify">Choose which notifications show here</a></p>`;
  v.querySelector("[data-back]").onclick = () => history.length > 1 ? history.back() : (location.hash = "#/home");
  markAlertsSeen(); setBell(0);
}
function pAlerts(main, data, { kids }) {
  const items = parentAlerts(data, kids), seen = alertsSeen();
  main.innerHTML = `<button type="button" class="link backlink" data-back>‹ Back</button><h1 class="ptitle">Notifications</h1>${alertList(items, seen)}
    <p class="note" style="margin-top:14px"><a href="#/p/me#notify">Choose which notifications you get</a></p>`;
  main.querySelector("[data-back]").onclick = () => history.length > 1 ? history.back() : (location.hash = "#/p/home");
  markAlertsSeen(); setBell(0);
}

/* ---------- setup guide for dojo owners ---------- */
async function setupSteps() {
  const sc = ctx.school, cnt = (t, f = x => x) => f(sb.from(t).select("id", { count: "exact", head: true })).then(r => r.count || 0);
  const [classes, plans, students, guardians, forms, anns, invites, certs, team] = await Promise.all([
    cnt("classes", x => x.eq("active", true)), cnt("plans", x => x.eq("active", true)), cnt("students", x => x.eq("active", true)), cnt("guardians"),
    cnt("forms", x => x.eq("active", true)), cnt("announcements"), cnt("staff_invites"),
    sb.from("cert_designs").select("id").limit(1).then(r => r.error ? sb.from("certificate_templates").select("school_id").maybeSingle().then(x => !!x.data) : !!(r.data || []).length), sb.rpc("staff_list").then(r => (r.data || []).length)]);
  let manual = {};
  try { manual = JSON.parse(localStorage.getItem("kc-setup-" + sc.id) || "{}"); } catch { /* ignore */ }
  const pm = sc.payment_methods || {};
  return [
    ["classes", "Add your classes", "Days and times, so check-in knows what's on.", "#/classes", classes > 0],
    ["ranks", "Set up your belts", "Your grades, colours and stripes, and kids ranks if you use them.", "#/settings/grading", !!sc.ranks],
    ["plans", "Add membership plans", "Prices for each kind of membership, and how many classes each includes.", "#/settings/plans", plans > 0],
    ["pay", "Choose how members pay", "Bank transfer, PayID, cash or a payment link. Shown on every invoice.", "#/settings/fees", Object.values(pm).some(v => v && (v.on || v === true))],
    ["students", "Bring in your students", "Import them from your old app or a spreadsheet (there's a ready-made Excel template on the import page), or add them one by one. (Or ask us to do it for free.)", "#/import", students > 0],
    ["parents", "Give parents access", "Add each family's email so parents can see progress, pay and message you.", "#/families", guardians > 0],
    ["forms", "Set up your membership form", "Parents fill it in and sign on their phone.", "#/forms", forms > 0],
    ["certs", "Design your grading certificate", "Use the standard design or upload your own.", "#/cert-design", certs],
    ["staff", "Invite your instructors", "Each gets their own login. They can't see payments.", "#/settings/staff", team > 1 || invites > 0, true],
    ["kiosk", "Try self check-in", "A tablet at the door, or the QR code poster.", "#/settings/checkin", !!manual.kiosk, true],
    ["announce", "Post your first announcement", "Parents see it on their members page and can get it by email.", "#/home", anns > 0, true],
    ["phone", "Add the app to your phone", "iPhone: Share › Add to Home Screen. Android: install from Google Play, or Chrome menu › Install app.", "", !!manual.phone, true]
  ].map(([k, title, text, href, done, optional]) => ({ k, title, text, href, done: !!done || !!manual[k], optional: !!optional }));
}
async function viewSetupGuide() {
  const v = loading();
  if (!isOwner()) { v.innerHTML = `<div class="empty"><h2>The setup guide is for the ${clubWord()} owner</h2></div>`; return; }
  const steps = await setupSteps(), done = steps.filter(s => s.done).length;
  v.innerHTML = `${head("h2", "Setup guide", "", `Get ${esc(ctx.school.name)} ready in about 30 minutes. Ticks appear by themselves as you go.`)}
    <a class="card video-card" href="${VIDEOS_URL}" target="_blank" rel="noopener"><span class="video-ic">${ico("video")}</span><span><b>Watch the setup videos</b><span class="sub">Short step-by-step guides on YouTube</span></span></a>
    <div class="card"><p class="stat" style="margin-top:0"><b>${done}</b> of ${steps.length} done</p><span class="meter" aria-hidden="true"><span style="width:${Math.round(done / steps.length * 100)}%"></span></span></div>
    <ol class="setup-list">${steps.map((s, i) => `<li class="setup-step ${s.done ? "done" : ""}"><span class="setup-n" aria-hidden="true">${s.done ? "✓" : i + 1}</span>
      <div><strong>${esc(s.title)}</strong>${s.optional ? ' <span class="tag off">Optional</span>' : ""}<p class="note">${esc(s.text)}</p>
        <div class="actions">${s.href ? `<a class="btn small ${s.done ? "ghost" : ""}" href="${s.href}">${s.done ? "Open" : "Start"}</a>` : ""}${!s.done && ["kiosk", "phone"].includes(s.k) ? `<button type="button" class="btn ghost small" data-done="${s.k}">Mark as done</button>` : ""}</div></div></li>`).join("")}</ol>
    <div class="card"><p style="margin-top:0"><strong>Rather we did it?</strong> Setup is free: send us your old app's export and we'll bring everything across.</p>
      <div class="actions"><a class="btn ghost small" href="${esc(freeSetupMail())}">🎁 Ask for free setup</a><button type="button" class="btn ghost small" id="sg-fb">Send feedback</button></div></div>`;
  v.onclick = e => {
    const b = e.target.closest("[data-done]");
    if (b) { let m = {}; try { m = JSON.parse(localStorage.getItem("kc-setup-" + ctx.school.id) || "{}"); m[b.dataset.done] = true; localStorage.setItem("kc-setup-" + ctx.school.id, JSON.stringify(m)); } catch { /* ignore */ } route(); }
    if (e.target.closest("#sg-fb")) feedbackSheet();
  };
}
// A card on Home until the setup guide is finished (or hidden).
async function setupCard(v) {
  if (!isOwner()) return;
  try { if (localStorage.getItem("kc-setup-hide-" + ctx.school.id)) return; } catch { /* ignore */ }
  const steps = await setupSteps(), need = steps.filter(s => !s.optional), done = need.filter(s => s.done).length;
  if (done === need.length || !v.isConnected) return;
  const next = need.find(s => !s.done), el = document.createElement("div");
  el.className = "card setup-card";
  el.innerHTML = `<div class="hrow-wrap"><strong>🚀 Setup guide: ${done} of ${need.length} done</strong><button type="button" class="linkbtn" data-hide>Hide</button></div>
    <span class="meter" aria-hidden="true"><span style="width:${Math.round(done / need.length * 100)}%"></span></span>
    <p class="note">Next: <b>${esc(next.title)}</b>. ${esc(next.text)}</p><div class="actions"><a class="btn small" href="${next.href || "#/setup"}">${esc(next.title)}</a><a class="btn ghost small" href="#/setup">See all steps</a></div>`;
  el.querySelector("[data-hide]").onclick = () => { try { localStorage.setItem("kc-setup-hide-" + ctx.school.id, "1"); } catch { /* ignore */ } el.remove(); };
  const hi = v.querySelector(".hero") || v.querySelector(".hello"); if (hi) hi.after(el); else v.prepend(el);
}

/* ---------- a guide for parents: what's where in the app ---------- */
function pGuide(main, data, { kids }) {
  const k = kids[0]?.first_name || "your child";
  const sec = (ic, t, body, href) => `<section class="card guide-sec"><h2><span aria-hidden="true">${ic}</span> ${t}</h2>${body}${href ? `<a class="btn ghost small" href="${href}">Open ${t}</a>` : ""}</section>`;
  main.innerHTML = `<h1 class="ptitle">How to use the app</h1>
    <p class="muted">Everything is in the tabs at the bottom of the screen. Here's what each one does.</p>
    ${sec("🏠", "Home", `<p>News from the ${clubWord()}, forms waiting for you, and a card for each child. When a class is on, a <b>Check in</b> button appears here.</p>`, "#/p/home")}
    ${sec("🥋", "Progress", `<p>${esc(k)}'s belt, how close they are to their next grading, classes attended, badges, and what to practise for the next grading.</p>`, "#/p/progress")}
    ${sec("📚", "Library", `<p>Syllabus sheets, technique videos and grading information from the ${clubWord()}.</p>`, "#/p/library")}
    ${sec("💬", "Messages", `<p>Ask the ${clubWord()} a question privately, or join the ${clubWord()} chat if your ${clubWord()} has it turned on.</p>`, "#/p/messages")}
    ${sec("👤", "Me", `<p>Your child's profile (photo, preferred name, anything instructors should know), invoices and how to pay, forms, documents, your contact details and which emails you get.</p>`, "#/p/me")}
    ${sec("📅", "Timetable", `<p>Every class this week, plus holiday classes and one-off sessions. Open it from the card on Home.</p>`, "#/p/timetable")}
    ${sec("🏆", "Events", `<p>Special trainings, seminars, competitions and the ${clubWord()}'s calendars. Tap <b>I'm interested</b> to let the ${clubWord()} know your child would like to go. Open it from the card on Home.</p>`, "#/p/events")}
    ${sec("🔔", "Notifications", `<p>The bell at the top shows what needs your attention: new messages, forms to fill in, invoices, gradings and more.</p>`, "#/p/alerts")}
    <section class="card guide-sec"><h2><span aria-hidden="true">📱</span> Tips</h2><ul>
      <li><b>Add it to your phone:</b> on iPhone tap Share › Add to Home Screen; on Android install it from Google Play or tap the Chrome menu › Install app.</li>
      <li><b>Checking in:</b> scan the QR code poster at the ${clubWord()}, or tap Check in on Home when a class is on.</li>
      <li><b>Signing in:</b> use the email address the ${clubWord()} has for you. We'll email you a code each time, so there's no password to remember.</li>
      <li><b>Something not right?</b> Message the ${clubWord()}, or tap Send feedback on the Me tab to tell the app team.</li></ul></section>`;
  try { localStorage.setItem("kc-pguide-seen", "1"); } catch { /* ignore */ }
}

/* ---------- students list ---------- */
async function viewStudents(startFilter) {
  const v = loading();
  const [students, stats, isOverdue, plans, usage] = await Promise.all([
    fetchAll(() => sb.from("students").select("id,first_name,last_name,email,phone,dob,belt,stripes,active,joined,family_id,plan_id,needs_review,last_contacted,hold_from,hold_until,rank_system,health,medical,medications,clearance_on,auto_invoice, families(name,payer_name,payer_email,payer_phone)").order("first_name").order("id")),
    loadStats(), overdueCheck(), loadPlans(), isOwner() ? loadUsage() : null
  ]);
  const P = new Map(plans.map(p => [p.id, p]));
  const last = new Map([...stats].filter(([, st]) => st.last_seen).map(([id, st]) => [id, st.last_seen]));
  const belts = allBelts();
  const SORTS = { name: (a, b) => fullName(a).localeCompare(fullName(b)),
    seen: (a, b) => (last.get(a.id) || "0").localeCompare(last.get(b.id) || "0"),
    belt: (a, b) => (belts.indexOf(b.belt) - belts.indexOf(a.belt)) || ((b.stripes || 0) - (a.stripes || 0)) || fullName(a).localeCompare(fullName(b)),
    age: (a, b) => !a.dob - !b.dob || (b.dob || "").localeCompare(a.dob || "") };
  const away = s => { const l = last.get(s.id); return l ? daysAgo(l) : daysAgo(s.joined); };
  const isLapsed = s => s.active && !onHold(s) && away(s) >= LAPSED_DAYS;
  // The same person in twice (same name, and the same birthday or none), usually from importing twice.
  const dupIds = new Set(); {
    const groups = new Map();
    students.forEach(s => { const k = `${s.first_name} ${s.last_name}`.toLowerCase().replace(/[^a-z0-9]/g, ""); if (k) groups.set(k, [...(groups.get(k) || []), s]); });
    groups.forEach(g => { if (g.length < 2) return; const dobs = new Set(g.map(s => s.dob).filter(Boolean)); if (dobs.size <= 1) g.forEach(s => dupIds.add(s.id)); });
  }
  const FILTERS = [["active","Active"],["lapsed","Not seen"],["review","New sign-ups"],...(isOwner() ? [["overdue","Overdue"]] : []),["hold","On hold"],...(isOwner() ? [["autoinv","Auto invoicing"]] : []),["health","Health"],...(dupIds.size ? [["dupes","Doubled up"]] : []),["archived","Archived"]];
  const match = { active: s => s.active, lapsed: isLapsed, review: s => s.needs_review, overdue: s => s.active && isOverdue(s), hold: s => s.active && (onHold(s) || !!holdTag(s)), dupes: s => dupIds.has(s.id), health: s => s.active && hasHealthNote(s), autoinv: s => s.active && s.auto_invoice, archived: s => !s.active };
  const counts = Object.fromEntries(FILTERS.map(([k]) => [k, students.filter(match[k]).length]));
  let term = "", filter = match[startFilter] ? startFilter : counts.review ? "review" : "active", selecting = false;
  const sel = new Set();
  const SF = studentFilter({ key: "s-filters", plans, last, sortDefault: "name", onChange: () => draw(),
    sorts: [["name", "Name A–Z"], ["seen", "Least recently seen"], ["belt", "Belt (highest first)"], ["age", "Age (youngest first)"]] });

  v.innerHTML = `${subnav("students")}${planBanner(usage)}
    ${tipHtml("people-select", "Tap <b>Select</b> next to the search box to pick several people, then message, bill, archive or put them on hold together. <b>Sort &amp; filter</b> finds people who haven't been in, are on hold or owe money.")}
    <div class="bar"><input type="search" id="s-q" placeholder="Search students" aria-label="Search students"><button type="button" class="btn ghost fbtn" id="s-filt" aria-haspopup="dialog">Sort & filter</button><span id="sel-slot">${selectToggle(false)}</span><a class="btn" href="#/student/new">Add</a></div>
    <div id="s-active-f"></div>
    <div class="seg" id="s-seg" role="group" aria-label="Show">${FILTERS.map(([k,l]) => `<button type="button" data-f="${k}">${l}${counts[k] && k !== "active" && k !== "archived" ? ` <b>${counts[k]}</b>` : ""}</button>`).join("")}</div>
    <div class="stat" id="s-stat" style="margin:0 0 6px"></div>
    <div class="list" id="s-list"></div>`;
  const list = document.getElementById("s-list");
  let shown = [];
  function draw() {
    document.querySelectorAll("#s-seg button").forEach(b => b.classList.toggle("on", b.dataset.f === filter));
    const t = term.toLowerCase();
    const rows = shown = students.filter(match[filter]).filter(s => fullName(s).toLowerCase().includes(t)).filter(SF.match).sort(SORTS[SF.sort] || SORTS.name);
    const nf = SF.count();
    document.getElementById("s-filt").innerHTML = SF.label();
    document.getElementById("s-active-f").innerHTML = nf ? `<p class="stat fsum">${rows.length} match your filters · <button type="button" class="linkbtn" id="s-clearf">Clear filters</button></p>` : "";
    document.getElementById("sel-slot").innerHTML = selectToggle(selecting);
    bulkBar(selecting ? sel.size : 0, studentBulk(), guard(async k => {
      if (k === "clear") { sel.clear(); return draw(); }
      await bulkStudents(k, students.filter(x => sel.has(x.id)));
    }));
    document.getElementById("s-stat").innerHTML = (selecting ? `<button type="button" class="linkbtn" id="sel-all">${rows.length && rows.every(x => sel.has(x.id)) ? "Unselect all shown" : `Select all ${rows.length} shown`}</button> · ` : "") + {
      active: `<b>${counts.active}</b> active students`,
      lapsed: `<b>${counts.lapsed}</b> not seen in ${LAPSED_DAYS}+ days (not counting holds). A quick message brings a lot of people back.`,
      hold: `<b>${counts.hold}</b> on hold. Billing skips them. ${helpBtn("hold")}`,
      review: `<b>${counts.review}</b> signed up online. Open each one to check their details.`,
      overdue: `<b>${counts.overdue}</b> with an overdue payment`,
      archived: `<b>${counts.archived}</b> archived`,
      autoinv: `<b>${counts.autoinv}</b> active student${counts.autoinv === 1 ? " is" : "s are"} invoiced automatically. ${(ctx.school.billing?.mode || "off") === "off" ? `Automatic billing is off: <a href="#/settings/fees">turn it on</a>.` : ctx.school.billing?.who === "all" ? `(Your club currently invoices <b>everyone</b>: change it in <a href="#/settings/fees">Settings</a>.)` : ""} To add more, tap <b>Select</b>, tick them, then <b>Automatic invoicing</b>.`,
      health: `<b>${counts.health}</b> active student${counts.health === 1 ? "" : "s"} with a health condition, allergy, injury or medication${(() => { const n = students.filter(x => x.active && needsClearance(x)).length; return n ? `, <b>${n}</b> still need a doctor's clearance` : ""; })()}.`,
      dupes: `<b>${counts.dupes}</b> students who appear more than once (same name and birthday), usually from importing twice. Open each copy to see which has their classes, then select the extra copies and tap <b>Delete</b>.`
    }[filter];
    if (!students.length) { list.innerHTML = `<div class="empty"><h2>No students yet</h2><p>Add your first student, or share your online sign-up form from Settings.</p><a class="btn" href="#/student/new">Add student</a></div>`; return; }
    list.innerHTML = rows.map(s => {
      const l = last.get(s.id);
      const seen = l ? (daysAgo(l) === 0 ? "Today" : daysAgo(l) + " days ago") : "Never attended";
      const tags = (s.active ? "" : ' <span class="tag off">Archived</span>')
        + (s.needs_review ? ' <span class="tag new">New sign-up</span>' : "")
        + (isLapsed(s) && filter !== "lapsed" ? ' <span class="tag warn">Not seen</span>' : "") + holdTag(s)
        + (isOverdue(s) ? ' <span class="tag warn">Payment overdue</span>' : "")
        + (s.active && hasHealthNote(s) ? ` <span class="tag health" title="${esc(healthLine(s))}">⚕ Health</span>` : "") + (s.active && needsClearance(s) ? ' <span class="tag warn">Needs clearance</span>' : "");
      const plan = (s.dob ? ", age " + ageOn(s.dob) : "") + (s.plan_id && P.get(s.plan_id) ? ", " + P.get(s.plan_id).name : "");
      const fam = (s.families ? ", " + s.families.name : "") + (filter === "dupes" ? `, ${stats.get(s.id)?.total_classes || 0} classes` : "");
      if (selecting) return `<label class="inv pick ${sel.has(s.id) ? "on" : ""}"><input type="checkbox" data-sel="${s.id}" ${sel.has(s.id) ? "checked" : ""}>
        <span><strong>${esc(fullName(s))}</strong>${tags}<span class="sub belt-line">${beltOf(s)}<span>${esc(beltText(s))}${esc(plan)}${esc(fam)}</span></span></span></label>`;
      const nudge = filter === "lapsed" ? `<div class="actions">${nudgeButtons(s)}${s.last_contacted ? `<span class="note">Messaged ${daysAgo(s.last_contacted) === 0 ? "today" : daysAgo(s.last_contacted) + " days ago"}</span>` : ""}</div>` : "";
      return `<div class="inv"><a class="srow" href="#/student/${s.id}">${initialsAv(s)}<span class="srow-t"><strong>${esc(fullName(s))}</strong>${tags}
        <span class="sub belt-line">${beltOf(s)}<span>${esc(beltText(s))}${esc(plan)}${esc(fam)}</span></span>${filter === "health" ? `<span class="sub hline">⚕ ${esc(healthLine(s) || "Answered")}</span>` : ""}<span class="sub">Last seen: ${seen}</span></span></a>${nudge}</div>`;
    }).join("") || `<p class="muted">Nobody here.</p>`;
  }
  document.getElementById("s-q").oninput = e => { term = e.target.value; draw(); };
  document.getElementById("s-seg").onclick = e => { const b = e.target.closest("[data-f]"); if (b) { filter = b.dataset.f; draw(); } };
  list.onclick = guard(async e => {
    const n = e.target.closest("[data-nudge]"); if (!n) return;
    const s = students.find(x => x.id === n.dataset.nudge);
    await markContacted(s.id); s.last_contacted = todayIso(); setTimeout(draw, 300);
  });
  list.onchange = e => { const c = e.target.closest("[data-sel]"); if (!c) return; c.checked ? sel.add(c.dataset.sel) : sel.delete(c.dataset.sel); draw(); };
  v.addEventListener("click", e => {
    if (e.target.closest("#sel-toggle")) { selecting = !selecting; if (!selecting) sel.clear(); draw(); }
    if (e.target.closest("#s-filt")) SF.open();
    if (e.target.closest("#s-clearf")) SF.clear();
    if (e.target.closest("#sel-all")) { const all = shown.every(x => sel.has(x.id)); shown.forEach(x => all ? sel.delete(x.id) : sel.add(x.id)); draw(); }
  });
  draw();
}


/* ---------- student page extras: profile, class allowance, mid-term plan upgrade ---------- */
function profileCardHtml(s, prof) {
  const p = prof || {};
  return `<div class="card prof-card"><div class="prof-top">${avatar(s, p, 64)}<div><p style="margin:0"><strong>${esc(shownName(s, p))}</strong></p>
      ${p.instructor_note ? `<p class="ci-note" style="margin:4px 0 0">⚠ ${esc(p.instructor_note)}</p>` : `<p class="note" style="margin:2px 0 0">No note for instructors.</p>`}
      ${p.updated_by === "parent" ? `<p class="note" style="margin:2px 0 0">Updated by a parent ${fmtDate(p.updated_at)}</p>` : ""}</div></div>
    <details class="prof-edit"><summary class="linkbtn">Edit profile</summary>
      <form id="prof-f" style="margin-top:10px"><div class="grid2"><label>Preferred name (shown at check-in)<input name="preferred_name" maxlength="40" value="${esc(p.preferred_name)}" placeholder="e.g. Johnny"></label>
        <label>Photo<input type="file" name="photo" accept="image/*"></label></div>
        <label>Note for instructors (allergies, medical, anything to know)<input name="instructor_note" maxlength="300" value="${esc(p.instructor_note)}" placeholder="e.g. Asthma: inhaler in bag"></label>
        <div class="actions"><button class="btn small" type="submit">Save profile</button>${p.photo ? `<button class="btn ghost small" type="button" id="prof-nophoto">Remove photo</button>` : ""}</div>
        <p class="note">Parents can change this from their members page too. It shows when checking in.</p></form></details></div>`;
}
function bindProfileCard(s, prof) {
  const f = document.getElementById("prof-f"); if (!f) return;
  const save = async photo => {
    const row = { student_id: s.id, preferred_name: nullIfEmpty(f.preferred_name.value), instructor_note: nullIfEmpty(f.instructor_note.value), updated_at: new Date().toISOString(), updated_by: "staff" };
    if (photo !== undefined) row.photo = photo;
    await q(sb.from("student_profiles").upsert(row, { onConflict: "student_id" }));
    profileCache = null; toast("Profile saved"); route();
  };
  f.onsubmit = guard(async e => { e.preventDefault(); const file = f.photo.files[0]; await save(file ? await photoToDataUrl(file) : undefined); });
  const np = document.getElementById("prof-nophoto");
  if (np) np.onclick = guard(() => save(null));
}
function allowanceCardHtml(s, a, plan) {
  const own = s.allow_limit != null;
  const per = own ? s.allow_period || "week" : plan?.limit_period || "week";
  return `${head("h3", "Classes allowed", "allowance", "")}
    <div class="card">${a ? `<p>${allowTag(a)} <span class="note">${own ? "Set for this student" : `From their plan (${esc(plan?.name || "")})`}</span></p>`
      : `<p class="note" style="margin-top:0">${plan?.class_limit != null ? "" : "No limit. "}Set a limit on their plan (Settings › Membership plans) or just for this student below.</p>`}
      <details ${own ? "" : ""}><summary class="linkbtn">${own ? "Change this student's allowance" : "Set an allowance just for this student"}</summary>
      <form id="allow-f" style="margin-top:10px"><div class="grid2"><label>Classes<input type="number" name="allow_limit" min="0" max="1000" value="${own ? s.allow_limit : ""}" placeholder="e.g. 5" required></label>
        <label>Per<select name="allow_period">${ALLOW_PERIODS.map(([k, l]) => opt(k, l, per)).join("")}</select></label></div>
        <div class="grid2 allow-dates"><label>From<input type="date" name="allow_from" value="${esc(s.allow_from || "")}"></label><label>Until<input type="date" name="allow_to" value="${esc(s.allow_to || "")}"></label></div>
        <div class="allow-terms"></div>
        <div class="actions"><button class="btn small" type="submit">Save allowance</button>${own ? `<button class="btn ghost small" type="button" id="allow-clear">Use their plan instead</button>` : ""}</div></form></details></div>`;
}
async function bindAllowanceCard(s) {
  const f = document.getElementById("allow-f"); if (!f) return;
  const showDates = () => { f.querySelector(".allow-dates").hidden = !["dates", "total"].includes(f.allow_period.value); f.querySelector(".allow-terms").hidden = f.allow_period.value !== "dates"; };
  f.allow_period.onchange = showDates; showDates();
  // Quick picks for school terms, e.g. "Term 1 2027".
  const terms = await sb.from("school_terms").select("*").eq("state", ctx.school.state || "NSW").gte("ends", todayIso()).order("starts").limit(4).then(r => r.data || []);
  f.querySelector(".allow-terms").innerHTML = terms.length ? `<p class="note">Quick pick: ${terms.map(t => `<button type="button" class="btn ghost small" data-term="${t.starts}|${t.ends}">Term ${t.term} ${t.year}</button>`).join(" ")}</p>` : "";
  f.querySelector(".allow-terms").onclick = e => { const b = e.target.closest("[data-term]"); if (!b) return; const [a, z] = b.dataset.term.split("|"); f.allow_from.value = a; f.allow_to.value = z; };
  f.onsubmit = guard(async e => {
    e.preventDefault();
    const per = f.allow_period.value;
    if (per === "dates" && (!f.allow_from.value || !f.allow_to.value)) { toast("Choose the start and end dates", true); return; }
    await q(sb.from("students").update({ allow_limit: Number(f.allow_limit.value), allow_period: per,
      allow_from: ["dates", "total"].includes(per) ? nullIfEmpty(f.allow_from.value) : null, allow_to: per === "dates" ? nullIfEmpty(f.allow_to.value) : null }).eq("id", s.id));
    toast("Allowance saved"); route();
  });
  const c = document.getElementById("allow-clear");
  if (c) c.onclick = guard(async () => { await q(sb.from("students").update({ allow_limit: null, allow_period: null, allow_from: null, allow_to: null }).eq("id", s.id)); toast("Using their plan's allowance"); route(); });
}
// Upgrade (or change) a plan part way through a billing period: charge the difference for the time that's left.
async function planChangeSheet(s, plans) {
  const fam = s.families, curId = s.plan_id || null, cur = plans.find(p => p.id === curId) || null, today = todayIso();
  const invQ = sb.from("invoices").select("period_start,period_end,period_label").lte("period_start", today).gte("period_end", today).order("issued_on", { ascending: false }).limit(1);
  const inv = (await q(s.family_id ? invQ.or(`student_id.eq.${s.id},family_id.eq.${s.family_id}`) : invQ.eq("student_id", s.id)))[0];
  let start, end, label;
  if (inv) { start = inv.period_start; end = inv.period_end; label = inv.period_label || `${fmtDate(start)} – ${fmtDate(end)}`; }
  else {
    const term = ctx.school.billing?.cycle === "term"
      ? (await sb.from("school_terms").select("*").eq("state", ctx.school.state || "NSW").lte("starts", today).gte("ends", today).limit(1).then(r => r.data || []))[0] : null;
    if (term) { start = term.starts; end = term.ends; label = `Term ${term.term} ${term.year}`; }
    else { const d = new Date(today + "T00:00:00"); start = today.slice(0, 8) + "01"; end = iso(new Date(d.getFullYear(), d.getMonth() + 1, 0)); label = d.toLocaleDateString("en-AU", { month: "long", year: "numeric" }); }
  }
  const days = (a, b) => Math.round((new Date(b + "T00:00:00") - new Date(a + "T00:00:00")) / 86400000) + 1;
  const total = days(start, end), left = Math.max(0, Math.min(total, days(today, end))), frac = total ? left / total : 0;
  const weeksLeft = Math.ceil(left / 7), weeksAll = Math.ceil(total / 7);
  const others = plans.filter(p => p.id !== curId);
  if (!others.length) { toast("Add another plan in Settings › Membership plans first", true); return; }
  const diff = p => Math.round(((Number(p.amount) || 0) - (Number(cur?.amount ?? ctx.school.default_fee ?? 0) || 0)) * frac * 100) / 100;
  const f = sheet(`Change ${s.first_name}'s plan`, `
    <p class="stat">Now: <b>${esc(cur ? planLabel(cur) : "No plan (usual fee)")}</b></p>
    <label>New plan<select name="plan">${others.map(p => opt(p.id, planLabel(p))).join("")}</select></label>
    <p class="note">${esc(label)}: <b>${weeksLeft}</b> of ${weeksAll} week${weeksAll === 1 ? "" : "s"} left (${Math.round(frac * 100)}%).</p>
    <label class="inline-check"><input type="checkbox" name="charge" checked>Charge the difference for the rest of ${esc(label)}</label>
    <div class="grid2 up-charge"><label>Amount<input type="number" name="amount" min="0" step="0.01"></label><label>Due<input type="date" name="due_on" value="${addDays(today, 7)}"></label></div>
    <p class="note up-why"></p>
    <p class="note">${s.family_id && fam ? `The invoice goes to the ${esc(fam.name)}. ` : ""}From the next billing period they're billed the new plan's price.${others.some(p => p.per_family) ? " For a whole-family plan, change it on the family page." : ""}</p>`, async f => {
    const p = plans.find(x => x.id === f.plan.value);
    await q(sb.from("students").update({ plan_id: p.id }).eq("id", s.id));
    const amt = Number(f.amount.value);
    if (f.charge.checked && amt > 0) {
      await q(sb.from("invoices").insert({ student_id: s.family_id ? null : s.id, family_id: s.family_id || null, due_on: f.due_on.value, amount: amt,
        description: `Plan upgrade – ${s.first_name}: ${cur ? cur.name : "usual fee"} → ${p.name} (rest of ${label})` }));
      toast(`Plan changed and ${money(amt)} invoiced`);
    } else toast("Plan changed");
    route();
  }, "Change plan");
  const sync = () => { const p = plans.find(x => x.id === f.plan.value), d = diff(p);
    f.amount.value = d > 0 ? d.toFixed(2) : "0.00"; f.charge.checked = d > 0;
    f.querySelector(".up-why").textContent = d > 0 ? `${money(Number(p.amount))} − ${money(Number(cur?.amount ?? ctx.school.default_fee ?? 0))} = ${money(Number(p.amount) - Number(cur?.amount ?? ctx.school.default_fee ?? 0))} a period, × ${Math.round(frac * 100)}% left = ${money(d)}. You can change the amount.`
      : "This plan costs the same or less, so there's nothing extra to charge now.";
    f.querySelector(".up-charge").hidden = !f.charge.checked; };
  f.plan.onchange = sync; f.charge.onchange = () => { f.querySelector(".up-charge").hidden = !f.charge.checked; }; sync();
}

/* ---------- one student ---------- */
async function viewStudent(id, leadId) {
  const v = loading(), isNew = !id || id === "new";
  if (isNew && !allBelts().length && !ctx.school.ranks?.none) return beltsFirst(v, () => viewStudent(id, leadId));
  let belts = beltsFor({}), prof = null, allowNow = null;
  let s = { first_name:"", last_name:"", email:"", phone:"", dob:"", emergency_name:"", emergency_phone:"", belt: belts[0] || "", stripes:0, notes:"", active:true, joined: todayIso(), plan_id: null, family_id: null };
  let att = [], grades = [], classMap = new Map(), invs = [], waivers = [], lead = null, st = null, freqs = [], sylItems = [], mySkills = new Set(), docs = [], consent = null;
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
    s = row; att = a; grades = g; cl.forEach(c => classMap.set(c.id, c)); belts = beltsFor(s);
    const invQ = sb.from("invoices").select("*").order("issued_on", { ascending: false }).limit(100);
    const nb = nextRank(s);
    let skillRows;
    [invs, waivers, freqs, sylItems, skillRows] = await Promise.all([
      isOwner() ? q(s.family_id ? invQ.or(`student_id.eq.${id},family_id.eq.${s.family_id}`) : invQ.eq("student_id", id)) : [],
      q(sb.from("waivers").select("*").eq("student_id", id).order("signed_at", { ascending: false })),
      q(sb.from("form_requests").select("id,title,sent_at,completed_at,created_at").eq("student_id", id).order("created_at", { ascending: false })),
      nb ? q(sb.from("syllabus_items").select("*").eq("belt", nb).order("sort").order("created_at")) : [],
      q(sb.from("student_skills").select("item_id").eq("student_id", id))
    ]);
    mySkills = new Set(skillRows.map(r => r.item_id));
    [docs, consent, prof, allowNow] = await Promise.all([q(sb.from("files").select("*").eq("kind", "student").eq("student_id", id).order("created_at", { ascending: false })),
      sb.rpc("student_consent", { p_student: id }).then(r => r.data || null),
      sb.from("student_profiles").select("*").eq("student_id", id).maybeSingle().then(r => r.data || null),
      loadAllowances(todayIso()).then(m => m[id] || null)]);
  }
  const beltOpts = (sel) => { const list = [...belts]; if (sel && !list.includes(sel)) list.unshift(sel);
    return list.map(b => `<option value="${esc(b)}" ${b===sel?"selected":""}>${esc(rankLabel(b, s))}</option>`).join(""); };
  const RS = rankSet(), sysPick = RS.kids ? `<label>Belt ranks<select name="rank_system">${opt("", `Automatic (kids ranks until ${RS.until})`, s.rank_system || "")}${opt("kids", "Kids ranks", s.rank_system)}${opt("adults", "Adult ranks", s.rank_system)}</select></label>` : "";
  const gp = isNew ? null : gradingProgress(s, st, ctx.school, sylItems.length ? { total: sylItems.length, done: sylItems.filter(x => mySkills.has(x.id)).length } : null);
  const nb = isNew ? null : nextRank(s);
  const sylGroups = [...new Set(sylItems.map(x => x.category))];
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
    <h2 style="margin-bottom:2px" class="stu-h">${isNew ? "New student" : `${avatar(s, prof, 40)}<span>${esc(fullName(s))}</span>`}</h2>
    ${isNew ? "" : `<p class="stat">${age != null ? `Age ${age}${isBirthday(s.dob, todayIso()) ? " 🎂 birthday today!" : ""} · ` : ""}Training since ${fmtDate(s.joined)} · ${totalClasses} classes <button type="button" class="linkbtn" id="cls-adj">Change</button></p>
    ${c.email || c.phone ? `<div class="actions" style="margin:-4px 0 14px">${c.phone ? `<a class="btn ghost small" href="tel:${esc(c.phone.replace(/[^\d+]/g, ""))}">Call${c.viaParent ? " parent" : ""}</a><a class="btn ghost small" href="${esc(smsHref(c.phone, ""))}">Text${c.viaParent ? " parent" : ""}</a>` : ""}${c.email ? `<a class="btn ghost small" href="mailto:${esc(c.email)}">Email${c.viaParent ? " parent" : ""}</a>` : ""}</div>` : ""}`}
    ${lead ? `<p class="note" style="margin-bottom:12px">From the enquiry by ${esc(lead.name)}. Saving marks it as joined.</p>` : ""}
    ${s.needs_review ? `<div class="card notice"><p><strong>Signed up online ${fmtDate(s.created_at)}.</strong> Check their details, belt and plan below, then mark as checked.</p>
      <button class="btn small" id="reviewed" style="margin-top:10px">Mark as checked</button></div>` : ""}
    ${!isNew && s.active && awayDays > LAPSED_DAYS ? `<div class="card notice"><p><strong>Not seen for ${awayDays} days.</strong>${s.last_contacted ? ` Messaged ${fmtDate(s.last_contacted)}.` : ""}</p>
      <div class="actions" id="nudge">${nudgeButtons(s)}</div></div>` : ""}
    ${isNew ? "" : healthCardHtml(s)}
    ${isNew ? "" : parentAccessBox()}
    <form id="sf" class="card">
      <p class="flabel sf-h">Details</p>
      <div class="grid2"><label>First name<input name="first_name" required value="${esc(s.first_name)}"></label>
      <label>Last name<input name="last_name" value="${esc(s.last_name)}"></label></div>
      <div class="grid2"><label>Email<input type="email" name="email" value="${esc(s.email)}"></label>
      <label>Phone<input type="tel" name="phone" value="${esc(s.phone)}"></label></div>
      <div class="grid2"><label>Date of birth<input type="date" name="dob" value="${esc(s.dob)}"></label>
      <label>Joined<input type="date" name="joined" required value="${esc(s.joined)}"></label></div>
      ${isNew ? "" : `<div class="actions sec-save"><button class="btn small" type="submit">Save</button></div>`}
      <p class="flabel sf-h">Emergency contact</p>
      <div class="grid2"><label>Name<input name="emergency_name" value="${esc(s.emergency_name)}" aria-label="Emergency contact name"></label>
      <label>Phone<input type="tel" name="emergency_phone" value="${esc(s.emergency_phone)}" aria-label="Emergency phone"></label></div>
      <label>Home address<input name="address" maxlength="300" value="${esc(s.address)}" autocomplete="street-address"></label>
      <h3 class="fh">Health</h3>
      <div id="s-health">${healthBlockHtml("sh", s)}</div>
      <label>Doctor's clearance received<input type="date" name="clearance_on" value="${esc(s.clearance_on || "")}" max="${todayIso()}"></label>
      <p class="note" style="margin-top:-6px">Keep a copy on their record under Documents.</p>
      ${isNew ? "" : `<div class="actions sec-save"><button class="btn small" type="submit">Save</button></div>`}
      <p class="flabel sf-h">Membership</p>
      <div class="grid2"><label>Plan<select name="plan_id">${opt("", plans.length ? "No plan (usual fee)" : "No plans yet", s.plan_id)}${plans.map(p => opt(p.id, planLabel(p), s.plan_id)).join("")}</select></label>
      <label>Family<select name="family_id">${opt("", "Not in a family", s.family_id)}${families.map(f => opt(f.id, f.name, s.family_id)).join("")}</select></label></div>
      ${isOwner() ? `<label class="inline-check auto-inv"><input type="checkbox" name="auto_invoice" ${s.auto_invoice ? "checked" : ""}><span><b>Invoice automatically</b>
        <span class="sub muted">${(ctx.school.billing?.mode || "off") === "off" ? `Automatic billing is off. <a href="#/settings/fees">Turn it on</a>.` : ctx.school.billing?.who === "all" ? "Your club currently invoices every active member automatically." : "They'll get an invoice each billing period, emailed with how to pay."}</span></span></label>` : ""}
      ${isNew ? `<div class="grid2"><label>Belt<select name="belt">${beltOpts(s.belt)}</select></label>
      <label>Stripes<select name="stripes">${stripeOpts(s.stripes)}</select></label></div>` : ""}
      ${sysPick}
      ${isNew ? "" : `<div class="actions sec-save"><button class="btn small" type="submit">Save</button></div>`}
      <p class="flabel sf-h">Notes</p>
      <label>Injuries, goals, anything useful<textarea name="notes" aria-label="Notes">${esc(s.notes)}</textarea></label>
      <div class="actions">${isNew ? `<button class="btn" type="submit">Add student</button>` : `<button class="btn small" type="submit">Save</button>`}</div>
    </form>
    ${isNew ? "" : `
    ${profileCardHtml(s, prof)}
    <h3>Belt and grading</h3>
    <div class="card"><p class="belt-line big">${beltOf(s)}<strong>${esc(beltText(s))}</strong> ${gp.ready ? `<span class="tag ok">Ready to grade</span>` : ""}
        ${maxStripes() > 0 && (s.stripes || 0) < maxStripes() ? `<button type="button" class="btn ghost small" id="stripe-up" style="margin-left:6px">+1 stripe</button>${helpBtn("stripes")}` : ""}</p>
      <p class="stat">Since ${grades[0] ? "last grading" : "joining"} (${fmtDate(gp.since)}): <b>${gp.classes}</b> of ${gp.needC} classes, <b>${gp.months}</b> of ${gp.needM} months${gp.syl ? `, syllabus <b>${gp.syl.done}</b> of ${gp.syl.total}` : ""}</p>
      ${nb ? `<details class="syl" ${sylItems.length && gp.syl.done < gp.syl.total ? "open" : ""}><summary><strong>Syllabus for ${esc(nb)}</strong> ${sylItems.length ? `<span class="pill">${gp.syl.done}/${gp.syl.total}</span>` : ""}</summary>
        ${sylItems.length ? sylGroups.map(g => `${g ? `<p class="flabel">${esc(g)}</p>` : ""}<div class="checks">${sylItems.filter(x => x.category === g).map(x => `<label><input type="checkbox" data-skill="${x.id}" ${mySkills.has(x.id) ? "checked" : ""}>${esc(x.name)}</label>`).join("")}</div>`).join("")
          : `<p class="note">No syllabus for ${esc(nb)} yet. <a href="#/syllabus/${encodeURIComponent(nb)}">Add one</a></p>`}
        ${sylItems.length ? `<div class="actions sec-save"><button type="button" class="btn small" id="syl-save" disabled>Save syllabus</button><span class="note syl-st"></span></div>` : ""}</details>` : ""}
      <form id="gf"><div class="grid2"><label>New belt<select name="belt">${beltOpts(s.belt)}</select></label>
        <label>Stripes<select name="stripes">${stripeOpts(s.stripes)}</select></label></div>
        <div class="grid2"><label>Date<input type="date" name="graded_on" value="${todayIso()}" required></label>
        <label>Note<input name="notes" placeholder="optional"></label></div>
        ${gradingFeeField()}
        <div class="actions"><button class="btn small" type="submit">Save grading</button><a class="btn ghost small" href="#/certificate/student/${s.id}">🏅 Create certificate</a><button type="button" class="btn ghost small" data-awards14="${s.id}">🏆 Awards</button>${isOwner() ? `<button type="button" class="btn ghost small" data-sell14="${s.id}">🛍 Sell an item</button>` : ""}</div></form>
      ${RS.kids ? `<p class="note">Using the <b>${sysOf(s) === "kids" ? "kids" : "adult"}</b> ranks${s.rank_system ? " (chosen for this student)" : s.dob ? ` (age ${ageOn(s.dob)})` : ""}.</p>` : ""}
      ${grades.length ? `<h3>History</h3>${grades.map(g => `<div class="hist"><span>${esc(g.belt)}${g.stripes ? ` (${g.stripes} stripe${g.stripes>1?"s":""})` : ""}${g.notes ? ` – ${esc(g.notes)}` : ""}</span>
        <span class="muted">${fmtDate(g.graded_on)} <a class="btn ghost small" href="#/certificate/grading/${g.id}">Certificate</a> <button type="button" class="btn ghost small" data-ungrade="${g.id}" aria-label="Remove grading on ${fmtDate(g.graded_on)}">Remove</button></span></div>`).join("")}` : ""}
    </div>
    ${allowanceCardHtml(s, allowNow, plans.find(p => p.id === (s.plan_id || fam?.plan_id)))}
    ${isOwner() ? `<h3>Payments</h3>
    <div class="card"><p class="stat">${owed ? `Owing: <b>${money(owed)}</b>` : "Nothing owing"}${fam ? ` · Billed with the <a href="#/family/${fam.id}">${esc(fam.name)}</a>` : (s.email ? "" : ` · <span style="color:var(--warn)">Add an email to send invoices</span>`)}</p>
      ${invs.slice(0, 20).map(i => `<a class="hist" href="#/invoice/${i.id}" style="text-decoration:none"><span>${esc(i.description)} ${statusTag(i)}</span><span>${money(i.amount)}</span></a>`).join("") || `<p class="muted">No invoices yet.</p>`}
      <div class="actions" style="margin-top:12px"><a class="btn small" href="#/invoice/new/${fam ? "f_" + fam.id : "s_" + s.id}">New invoice</a>${plans.length ? `<button type="button" class="btn ghost small" id="plan-up">Upgrade or change plan</button>` : ""}</div></div>
    ${fam ? "" : autopayCard({ kind: "s", id: s.id, autopay: s.autopay, email: s.email, first_name: s.first_name, plan_id: s.plan_id }, plans)}` : ""}
    ${head("h3", "Documents", "docs", "")}
    <div class="card">${docs.map(f => fileRow(f, `<span class="file-actions"><button type="button" class="btn ghost small" data-deldoc="${f.id}">Delete</button></span>`)).join("") || `<p class="muted" style="margin-top:0">No documents yet.</p>`}
      <form id="doc-f" class="bar" style="margin-top:12px"><input type="file" name="file" required accept="${FILE_ACCEPT}" aria-label="Choose a document" style="margin-top:0"><button class="btn small" type="submit">Upload</button></form>
      <p class="note">${(() => { const c = consent || {}; const when = [c.signup, c.form, c.members_page].filter(Boolean).sort().pop();
        return when ? `✓ Family agreed to their details being stored (${fmtDate(when)}).` : c.declined ? `<span style="color:var(--warn)">The family chose not to agree to their details being stored online (${fmtDate(c.declined)}). Keep paper records.</span>` : "No record yet of the family agreeing to their details being stored. They're asked on the sign-up form, every form, and the members page."; })()}</p></div>
    <h3>Forms</h3>
    <div class="card">${freqs.map(r => `<a class="hist" href="#/response/${r.id}" style="text-decoration:none"><span>${esc(r.title)} ${r.completed_at ? '<span class="tag ok">Filled in</span>' : '<span class="tag warn">Waiting</span>'}</span>
      <span class="muted">${fmtDate(r.completed_at || r.sent_at || r.created_at)}</span></a>`).join("") || `<p class="muted">No forms sent yet.</p>`}
      <div class="actions" style="margin-top:12px"><button type="button" class="btn small" id="send-form">Send a form</button><button type="button" class="btn ghost small" id="send-login">Send login steps</button></div></div>
    ${waivers.length ? `<h3>Waiver</h3><div class="card">${waivers.map(w => `<p>Signed by <b>${esc(w.signed_name)}</b> on ${fmtDate(w.signed_at)}</p>
      <img class="sig" src="${esc(w.signature)}" alt="Signature of ${esc(w.signed_name)}">
      <details><summary class="note">Waiver text they agreed to</summary><p class="note" style="white-space:pre-line">${esc(w.waiver_text)}</p></details>`).join("<hr>")}</div>` : ""}
    <h3>Attendance (${totalClasses} total)</h3>
    <div class="card">${att.length ? `<p class="stat">Time training: <b>${fmtHours(trained)}</b>${noFinish ? ` <span class="note">(${noFinish} class${noFinish > 1 ? "es" : ""} without a finish time not counted. Add finish times in <a href="#/classes">Classes</a>.)</span>` : ""}</p>`
      + att.slice(0, 10).map(attRow).join("")
      + (att.length > 10 ? `<div id="att-more" hidden>${att.slice(10).map(attRow).join("")}${totalClasses > att.length ? `<p class="note">Showing the latest ${att.length}. Download everything from Settings.</p>` : ""}</div><button type="button" class="btn ghost small" id="att-show" style="margin-top:10px">Show all ${totalClasses}</button>` : "")
      : `<p class="muted">No classes attended yet.</p>`}</div>
    ${head("h3", "Membership hold", "hold", "")}
    <div class="card">${onHold(s) || holdTag(s) ? `<p>${holdTag(s)}${s.hold_reason ? ` <span class="muted">${esc(s.hold_reason)}</span>` : ""}</p>` : `<p class="note" style="margin-top:0">Pause billing for an injury or a break. They won't show as missing while on hold.</p>`}
      <form id="hold-f"><div class="grid2"><label>From<input type="date" name="hold_from" value="${esc(s.hold_from || todayIso())}"></label><label>Until<input type="date" name="hold_until" required value="${esc(s.hold_until || addDays(todayIso(), 28))}"></label></div>
        <label>Reason (optional)<input name="hold_reason" maxlength="100" value="${esc(s.hold_reason)}" placeholder="e.g. Broken wrist"></label>
        <div class="actions"><button class="btn small" type="submit">${s.hold_until ? "Update hold" : "Put on hold"}</button>${s.hold_until ? `<button class="btn ghost small" type="button" id="hold-end">End hold</button>` : ""}</div></form></div>
    <h3>Manage</h3>
    <div class="actions"><button class="btn ghost" id="arch">${s.active ? "Archive student" : "Restore student"}</button>
      <button class="btn danger" id="del">Delete permanently</button></div>`}`;

  async function saveStudentForm(f) {
    const rec = {
      first_name: f.first_name.value.trim(), last_name: f.last_name.value.trim(),
      email: nullIfEmpty(f.email.value), phone: nullIfEmpty(f.phone.value), dob: nullIfEmpty(f.dob.value),
      joined: f.joined.value, emergency_name: nullIfEmpty(f.emergency_name.value),
      emergency_phone: nullIfEmpty(f.emergency_phone.value), notes: nullIfEmpty(f.notes.value),
      address: nullIfEmpty(f.address.value), clearance_on: nullIfEmpty(f.clearance_on.value),
      ...(() => { const h = readHealthBlock(document.getElementById("s-health")), health = healthBool(h.checks);
        const sig = o => Object.keys(HEALTH_LABEL).filter(k => o?.[k] === true).join() + "|" + Object.keys(HEALTH_LABEL).some(k => o?.[k] === false);
        const changed = sig(health) !== sig(s.health) || (h.other || null) !== (s.medical || null) || (h.meds || null) !== (s.medications || null);
        return { health, medical: nullIfEmpty(h.other), medications: nullIfEmpty(h.meds), ...(changed ? { health_updated_at: new Date().toISOString(), health_updated_by: "staff" } : {}) }; })(),
      plan_id: nullIfEmpty(f.plan_id.value), family_id: nullIfEmpty(f.family_id.value), ...(f.auto_invoice ? { auto_invoice: f.auto_invoice.checked } : {})
    };
    if (f.rank_system) rec.rank_system = nullIfEmpty(f.rank_system.value);
    if (isNew) {
      rec.belt = f.belt.value; rec.stripes = Number(f.stripes.value);
      const row = await q(sb.from("students").insert(rec).select("id").single());
      if (lead) await q(sb.from("leads").update({ status: "joined", student_id: row.id }).eq("id", lead.id));
      toast("Student added"); location.hash = "#/student/" + row.id;
    } else {
      await q(sb.from("students").update(rec).eq("id", id));
      const big = rec.family_id !== (s.family_id || null) || rec.plan_id !== (s.plan_id || null) || rec.first_name !== s.first_name || rec.last_name !== s.last_name;
      commitForm(f); Object.assign(s, rec); toast("Saved");
      if (big && location.hash.startsWith("#/student/")) { leaveGuard = null; route(); }
    }
  }
  document.getElementById("sf").onsubmit = guard(async e => { e.preventDefault(); await saveStudentForm(e.target); });
  if (isNew) return;
  bindProfileCard(s, prof); bindAllowanceCard(s);
  const pu = document.getElementById("plan-up"); if (pu) pu.onclick = guard(() => planChangeSheet(s, plans));
  bindAutopay({ kind: "s", id: s.id, email: s.email, first_name: s.first_name }, plans);
  bindParentAccess(fam ? { familyId: fam.id, defaultEmail: fam.payer_email || "", names: [s.first_name], famName: fam.name } : { studentId: s.id, defaultEmail: s.email || "", names: [s.first_name] });
  v.querySelectorAll("[data-ungrade]").forEach(b => b.onclick = guard(() => undoGrading(grades.find(g => g.id === b.dataset.ungrade), grades, s)));
  document.getElementById("send-form").onclick = guard(() => sendFormSheet([id]));
  // How to sign in to the app, emailed to the family (or the student) with the email on file.
  document.getElementById("send-login").onclick = () => messageSheet({ title: "Send login steps", ids: [id],
    subject: `How to use the ${ctx.school.name} app`, note: "Sent to the email on file. That's the email they sign in with.",
    text: `Hi {first},

You can see {student}'s belt progress, attendance, the timetable, announcements and invoices in the ${ctx.school.name} app.

1. Open ${appUrl()}
2. Tap Parents and enter this email address
3. We'll email you a code to type in. No password needed.

Tip: add it to your phone's home screen so it opens like an app.

See you on the mat!
${ctx.school.name}` });
  const more = document.getElementById("att-show");
  if (more) more.onclick = () => { document.getElementById("att-more").hidden = false; more.remove(); };
  const rv = document.getElementById("reviewed");
  if (rv) rv.onclick = guard(async () => { await q(sb.from("students").update({ needs_review: false }).eq("id", id)); toast("Marked as checked"); route(); });
  const nudge = document.getElementById("nudge");
  if (nudge) nudge.onclick = guard(async e => { if (e.target.closest("[data-nudge]")) await markContacted(id); });
  const sylBoxes = [...v.querySelectorAll("[data-skill]")], sylBtn = document.getElementById("syl-save");
  const sylChanged = () => sylBoxes.filter(c => c.checked !== mySkills.has(c.dataset.skill));
  sylBoxes.forEach(c => c.onchange = () => { const n = sylChanged().length; if (sylBtn) { sylBtn.disabled = !n; v.querySelector(".syl-st").textContent = n ? `${n} change${n > 1 ? "s" : ""} not saved yet` : ""; } });
  const saveSyl = async () => {
    for (const c of sylChanged()) {
      if (c.checked) await q(sb.from("student_skills").upsert({ student_id: id, item_id: c.dataset.skill }, { onConflict: "student_id,item_id", ignoreDuplicates: true }));
      else await q(sb.from("student_skills").delete().eq("student_id", id).eq("item_id", c.dataset.skill));
      c.checked ? mySkills.add(c.dataset.skill) : mySkills.delete(c.dataset.skill);
    }
    if (sylBtn) { sylBtn.disabled = true; v.querySelector(".syl-st").textContent = "✓ Saved"; }
    const pill = v.querySelector(".syl .pill"); if (pill) pill.textContent = `${sylItems.filter(x => mySkills.has(x.id)).length}/${sylItems.length}`;
  };
  if (sylBtn) sylBtn.onclick = guard(async () => { await saveSyl(); toast("Syllabus saved"); });
  // Leaving with unsaved changes: offer to save them.
  const sfEl = document.getElementById("sf"), gfEl = document.getElementById("gf");
  leaveGuard = { hash: location.hash, items: () => !document.body.contains(sfEl) ? [] : [
    ...(formDirty(sfEl) ? [{ name: "the student's details", save: () => saveStudentForm(sfEl), discard: () => {} }] : []),
    ...(sylChanged().length ? [{ name: "the syllabus ticks", save: saveSyl, discard: () => {} }] : []),
    ...(gfEl && (gfEl.belt.value !== (s.belt || gfEl.belt.options[0]?.value) || Number(gfEl.stripes.value) !== (s.stripes || 0))
      ? [{ name: "the grading (not saved yet)", save: () => new Promise(r => { gfEl.addEventListener("submit", () => setTimeout(r, 1500), { once: true }); gfEl.requestSubmit(); }), discard: () => {} }] : [])] };
  const df = document.getElementById("doc-f");
  if (df) df.onsubmit = guard(async e => {
    e.preventDefault(); const file = e.target.file.files[0]; if (!file) return;
    await uploadMany([file], { kind: "student", student_id: id, category: "Documents" }); toast("Document added"); route();
  });
  v.addEventListener("click", guard(async e => {
    const o = e.target.closest("[data-open]"); if (o) return openFile(docs.find(f => f.id === o.dataset.open));
    const d = e.target.closest("[data-deldoc]");
    if (d) { if (!confirm("Delete this document?")) return; const r = await filesFn({ action: "delete", file_id: d.dataset.deldoc }); if (r.error) return toast(r.error, true); toast("Deleted"); route(); }
  }));
  const su = document.getElementById("stripe-up");
  if (su) su.onclick = guard(async () => {
    const stripes = (s.stripes || 0) + 1;
    await q(sb.from("gradings").insert({ student_id: id, belt: s.belt || beltsFor(s)[0], stripes, graded_on: todayIso(), notes: "Stripe", prev_belt: s.belt, prev_stripes: s.stripes || 0 }));
    await q(sb.from("students").update({ stripes }).eq("id", id));
    toast(`${s.first_name} now has ${stripes} stripe${stripes > 1 ? "s" : ""} 🎉`); route();
  });
  document.getElementById("hold-f").onsubmit = guard(async e => {
    e.preventDefault(); const f = e.target;
    if (f.hold_from.value && f.hold_until.value < f.hold_from.value) { toast("The end date must be after the start date", true); return; }
    await q(sb.from("students").update({ hold_from: nullIfEmpty(f.hold_from.value), hold_until: f.hold_until.value, hold_reason: nullIfEmpty(f.hold_reason.value) }).eq("id", id));
    toast(`On hold until ${fmtDate(f.hold_until.value)}`); route();
  });
  const he = document.getElementById("hold-end");
  if (he) he.onclick = guard(async () => { await q(sb.from("students").update({ hold_from: null, hold_until: null, hold_reason: null }).eq("id", id)); toast("Hold ended"); route(); });
  document.getElementById("gf").onsubmit = guard(async e => {
    e.preventDefault();
    const f = e.target, belt = f.belt.value, stripes = Number(f.stripes.value);
    await q(sb.from("gradings").insert({ student_id: id, belt, stripes, graded_on: f.graded_on.value, notes: nullIfEmpty(f.notes.value), prev_belt: s.belt, prev_stripes: s.stripes || 0 }));
    await q(sb.from("students").update({ belt, stripes }).eq("id", id));
    const fee = gradingFeeValue(f);
    if (fee) await invoiceGradingFees([{ s, belt }], fee, f.graded_on.value);
    toast(fee ? "Grading recorded and fee invoiced" : "Grading recorded"); route();
  });
  const adj = document.getElementById("cls-adj");
  if (adj) adj.onclick = () => {
    const extra = s.classes_adjust || 0, recorded = totalClasses - extra;
    sheet(`${s.first_name}'s total classes`, `<p style="margin-top:0">${recorded} class${recorded === 1 ? " is" : "es are"} recorded in ${esc(APP)}${extra ? `, plus ${extra > 0 ? extra : `minus ${-extra}`} added by hand` : ""}.</p>
      <label>Total classes<input type="number" name="total" min="0" max="20000" required value="${totalClasses}" inputmode="numeric"></label>
      <p class="note">Use this for classes from before you used ${esc(APP)}, or a paper roll. It changes their total and milestones. Classes since their last grading still come from the roll.</p>`, async f => {
      const want = Math.max(0, Math.round(Number(f.total.value) || 0));
      await q(sb.from("students").update({ classes_adjust: want - recorded }).eq("id", id));
      toast(`${s.first_name}'s total is now ${want} classes`); route();
    }, "Save");
  };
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
      <label ${isOwner() ? "" : "hidden"}>Family plan<select name="plan_id">${opt("", "None: add up each member's plan", f.plan_id)}${plans.map(p => opt(p.id, planLabel(p), f.plan_id)).join("")}</select></label>
      <label>Notes<textarea name="notes" rows="2">${esc(f.notes)}</textarea></label>
      <button class="btn" type="submit">Save family</button></form>
    ${!isOwner() ? "" : `<h3>Payments</h3>
    <div class="card"><p class="stat">${owed ? `Owing: <b>${money(owed)}</b>` : "Nothing owing"}</p>
      ${invs.slice(0, 20).map(i => `<a class="hist" href="#/invoice/${i.id}" style="text-decoration:none"><span>${esc(i.description)} ${statusTag(i)}</span><span>${money(i.amount)}</span></a>`).join("") || `<p class="muted">No invoices yet.</p>`}
      <a class="btn small" href="#/invoice/new/f_${f.id}" style="margin-top:12px">New invoice</a></div>`}
    ${!isOwner() ? "" : autopayCard({ kind: "f", id: f.id, autopay: f.autopay, email: f.payer_email, first_name: firstWord(f.payer_name || f.name), plan_id: f.plan_id }, plans)}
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
    fetchAll(() => sb.from("students").select("id,first_name,last_name,belt,stripes,joined,family_id,dob,rank_system").eq("active", true).order("first_name").order("id")),
    loadStats()
  ]);
  const syl = await loadSyllabusProgress(students);
  const rows = students.map(s => ({ s, g: gradingProgress(s, stats.get(s.id), ctx.school, syl.get(s.id)) }))
    .sort((a, b) => (b.g.ready - a.g.ready) || (b.g.pct - a.g.pct));
  const ready = rows.filter(r => r.g.ready).length;
  let onlyReady = false, selecting = false, shown = [];
  const sel = new Set();

  v.innerHTML = `${trainNav("grading")}
    <div class="hrow-wrap">${head("h2", "Grading readiness", "readiness", "")}<span class="rk-head-btns"><a class="btn ghost small" href="#/belt-check">Belt check</a><a class="btn ghost small" href="#/certificate/pick">🏅 Create certificate</a></span></div>
    <p class="stat"><b>${ready}</b> of ${rows.length} students are ready: at least <b>${ctx.school.grading_min_classes}</b> classes and <b>${ctx.school.grading_min_months}</b> months since their last grading${ctx.school.grading_need_syllabus ? ", and their syllabus finished" : ""}.${isOwner() ? ` <a href="#/settings">Change</a>` : ""}</p>
    ${tipHtml("grade-select", "Tap <b>Select</b> to pick several students, then record their grading or make certificates for all of them at once.")}
    <div class="bar" style="justify-content:space-between"><label style="margin:0"><input type="checkbox" id="g-only">Only show students who are ready</label><span id="sel-slot"></span></div>
    <p class="stat" id="g-selall"></p>
    <div class="list" id="g-list"></div>`;
  function draw() {
    shown = rows.filter(r => !onlyReady || r.g.ready).map(r => r.s);
    document.getElementById("sel-slot").innerHTML = selectToggle(selecting);
    document.getElementById("g-selall").innerHTML = selecting ? `<button type="button" class="linkbtn" id="sel-all">${shown.length && shown.every(x => sel.has(x.id)) ? "Unselect all shown" : `Select all ${shown.length} shown`}</button> · tick everyone who passed, then Record grading` : "";
    bulkBar(selecting ? sel.size : 0, [["grade","Record grading"],["cert","🏅 Certificates"],["clear","Clear"]], guard(async k => {
      if (k === "clear") { sel.clear(); return draw(); }
      if (k === "cert") return certsFor([...sel]);
      await bulkGrading(students.filter(x => sel.has(x.id)));
    }));
    document.getElementById("g-list").innerHTML = rows.filter(r => !onlyReady || r.g.ready).map(({ s, g }) => {
      const next = nextRank(s);
      if (selecting) return `<label class="inv pick ${sel.has(s.id) ? "on" : ""}"><input type="checkbox" data-sel="${s.id}" ${sel.has(s.id) ? "checked" : ""}>
        <span><strong>${esc(fullName(s))}</strong> ${g.ready ? '<span class="tag ok">Ready</span>' : ""}<span class="sub">${esc(beltText(s))}${next ? " → " + esc(next) : ""} · ${g.classes}/${g.needC} classes · ${g.months}/${g.needM} months${g.syl?.total ? ` · syllabus ${g.syl.done}/${g.syl.total}` : ""}</span></span></label>`;
      return `<a class="row" href="#/student/${s.id}"><span style="flex:1"><strong>${esc(fullName(s))}</strong> ${g.ready ? '<span class="tag ok">Ready</span>' : ""}
        <span class="sub">${esc(beltText(s))}${next ? " → " + esc(next) : ""} · ${g.classes}/${g.needC} classes · ${g.months}/${g.needM} months${g.syl?.total ? ` · syllabus ${g.syl.done}/${g.syl.total}` : ""}</span>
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

/* ---------- files: photos, videos and documents, stored privately ---------- */
const FILE_CATS = ["Syllabus", "Grading", "Videos", "Forms", "General"];
const MAX_UPLOAD = (cfg.MAX_UPLOAD_MB || 200) * 1048576;
const FILE_ACCEPT = "image/*,video/*,application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt";
const fileKind = f => {
  if (f.url) return /youtu\.?be|vimeo\.com/.test(f.url) ? "video-link" : "link";
  const m = f.mime || "";
  return m.startsWith("image/") ? "image" : m.startsWith("video/") ? "video" : m === "application/pdf" ? "pdf" : "doc";
};
const fileIcon = f => ({ image: "🖼️", video: "🎬", "video-link": "▶️", pdf: "📄", link: "🔗", doc: "📎" })[fileKind(f)];
const fmtSize = n => !n ? "" : n < 1048576 ? Math.max(1, Math.round(n / 1024)) + " KB" : (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + " MB";
const safeName = n => (n || "file").replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 80);
const youtubeId = u => (String(u).match(/(?:youtu\.be\/|[?&]v=|shorts\/|embed\/)([\w-]{11})/) || [])[1];
async function filesFn(body) {
  const { data, error } = await sb.functions.invoke("files", { body });
  if (error) { let msg; try { msg = (await error.context.json()).error; } catch { msg = error.message; } return { error: msg || "File storage isn't set up yet" }; }
  return data;
}
async function fileUrls(ids, download = false) {
  if (!ids.length) return {};
  const r = await filesFn({ action: "urls", file_ids: ids, download });
  if (r.error) { toast(r.error, true); return {}; }
  return r.urls || {};
}
// Sends a browser File to storage for a files row that already exists.
async function putFile(id, file) {
  const r = await filesFn({ action: "upload", file_id: id });
  if (r.error) throw new Error(r.error);
  const { error } = await sb.storage.from("dojo-files").uploadToSignedUrl(r.path, r.token, file, { contentType: file.type || "application/octet-stream" });
  if (error) throw new Error(/exceeded|too large|413/i.test(error.message) ? `${file.name} is bigger than your storage allows. Try a smaller file, or add a YouTube link instead.` : error.message);
  const d = await filesFn({ action: "done", file_id: id });
  if (d.error) throw new Error(d.error);
}
const tooBig = file => file.size > MAX_UPLOAD
  ? `${file.name} is ${fmtSize(file.size)}. The most is ${fmtSize(MAX_UPLOAD)}. For long videos, upload to YouTube as "Unlisted" and add the link instead.` : "";
// Staff: creates the file record, then uploads. rec = { kind, category, belt, ... }.
async function staffUpload(file, rec) {
  const big = tooBig(file); if (big) throw new Error(big);
  const id = crypto.randomUUID();
  const { title, ...rest } = rec;
  await q(sb.from("files").insert({ ...rest, id, path: `${ctx.school.id}/${id}/${safeName(file.name)}`, mime: file.type || null, size: file.size,
    title: (title || file.name.replace(/\.[^.]+$/, "")).slice(0, 150) }));
  try { await putFile(id, file); } catch (e) { await filesFn({ action: "delete", file_id: id }); throw e; }
  return id;
}
async function uploadMany(list, rec) {
  const files = [...(list || [])];
  for (let i = 0; i < files.length; i++) {
    toast(files.length > 1 ? `Uploading ${i + 1} of ${files.length}: ${files[i].name}…` : `Uploading ${files[i].name}…`);
    await staffUpload(files[i], files.length > 1 ? { ...rec, title: undefined } : rec);
  }
  return files.length;
}
// Opens a file: photos and videos play inside the app; everything else opens in a new tab.
async function openFile(f) {
  const k = fileKind(f), yt = k === "video-link" && youtubeId(f.url);
  const url = f.url || (await fileUrls([f.id]))[f.id];
  if (!url) { toast("That file isn't available right now", true); return; }
  const wrap = document.createElement("div");
  wrap.className = "sheet-wrap viewer-wrap";
  const media = k === "image" ? `<img class="viewer-media" src="${esc(url)}" alt="${esc(f.title)}">`
    : k === "video" ? `<video class="viewer-media" src="${esc(url)}" controls playsinline preload="metadata"></video>`
    : yt ? `<div class="viewer-yt"><iframe src="https://www.youtube-nocookie.com/embed/${esc(yt)}" title="${esc(f.title)}" allow="accelerometer; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>`
    : `<p class="viewer-icon" aria-hidden="true">${fileIcon(f)}</p>`;
  wrap.innerHTML = `<div class="sheet viewer" role="dialog" aria-modal="true" aria-label="${esc(f.title)}"><h2>${esc(f.title)}</h2>
    ${f.description ? `<p class="muted">${esc(f.description)}</p>` : ""}${media}
    <div class="actions" style="margin-top:12px"><a class="btn" href="${esc(url)}" target="_blank" rel="noopener">${k === "image" || k === "video" ? "Open full size" : k === "video-link" ? "Watch" : "Open"}</a>
    <button type="button" class="btn ghost" data-close>Close</button></div></div>`;
  document.body.appendChild(wrap);
  const close = () => { wrap.querySelector("video")?.pause(); wrap.remove(); };
  wrap.addEventListener("click", e => { if (e.target === wrap || e.target.closest("[data-close]")) close(); });
  wrap.addEventListener("keydown", e => { if (e.key === "Escape") close(); });
}
const fileRow = (f, actions = "") => `<div class="filerow"><button type="button" class="file-open" data-open="${f.id}"><span class="file-icon" aria-hidden="true">${fileIcon(f)}</span>
    <span class="file-main"><strong>${esc(f.title)}</strong><span class="sub">${[f.category !== "General" && f.kind === "library" ? f.category : "", f.belt ? f.belt + " belt" : "",
      fmtSize(f.size), f.parents === false ? "Staff only" : "", f.by_parent ? "Added by parent" : ""].filter(Boolean).map(esc).join(" · ")}</span>
      ${f.description ? `<span class="sub">${esc(f.description)}</span>` : ""}</span></button>${actions}</div>`;

// Training › Library: the dojo's syllabus sheets, grading info, videos and forms for parents.
async function viewLibrary(beltArg) {
  const v = loading(), belts = allBelts();
  const files = await q(sb.from("files").select("*").eq("kind", "library").order("created_at", { ascending: false }));
  let cat = "All";
  const preBelt = belts.includes(decodeURIComponent(beltArg || "")) ? decodeURIComponent(beltArg) : "";
  const recFields = (f = {}) => `<div class="grid2"><label>Category<select name="category">${FILE_CATS.map(c => opt(c, c, f.category || (preBelt ? "Syllabus" : "General"))).join("")}</select></label>
      <label>Belt (optional)<select name="belt">${opt("", "Any belt", f.belt)}${belts.map(b => opt(b, b, f.belt ?? preBelt)).join("")}</select></label></div>
    <label>Description (optional)<textarea name="description" rows="2" maxlength="1000">${esc(f.description)}</textarea></label>
    <label class="inline-check"><input type="checkbox" name="parents" ${f.parents === false ? "" : "checked"}>Parents can see this on the members page</label>`;
  const readRec = fm => ({ category: fm.category.value, belt: nullIfEmpty(fm.belt.value), description: nullIfEmpty(fm.description.value), parents: fm.parents.checked });
  function draw() {
    const shown = files.filter(f => cat === "All" || f.category === cat);
    v.innerHTML = `${trainNav("library")}
      ${head("h2", "Library", "library", "Syllabus sheets, grading information, videos and forms. Parents see them on the members page.")}
      <div class="actions" style="margin-bottom:12px"><button class="btn" id="lib-add">+ Upload files</button><button class="btn ghost" id="lib-link">+ Add a video link</button></div>
      <div class="seg" role="group" aria-label="Category">${["All", ...FILE_CATS].map(c => `<button type="button" data-cat="${c}" class="${c === cat ? "on" : ""}">${c}${c === "All" ? "" : ` (${files.filter(f => f.category === c).length})`}</button>`).join("")}</div>
      <div class="card">${shown.map(f => fileRow(f, `<span class="file-actions"><button type="button" class="btn ghost small" data-edit="${f.id}">Edit</button></span>`)).join("")
        || `<p class="muted">${files.length ? "Nothing in this category." : "Nothing here yet. Upload your syllabus, a grading checklist or a technique video to get started."}</p>`}</div>`;
  }
  draw();
  v.onclick = guard(async e => {
    const c = e.target.closest("[data-cat]"); if (c) { cat = c.dataset.cat; return draw(); }
    const o = e.target.closest("[data-open]"); if (o) return openFile(files.find(f => f.id === o.dataset.open));
    if (e.target.closest("#lib-add")) return sheet("Upload files", `<label>Files (photos, videos, PDFs or documents)<input type="file" name="file" multiple required accept="${FILE_ACCEPT}"></label>
        <label>Title (for a single file; leave blank to use the file name)<input name="title" maxlength="150"></label>${recFields()}
        <p class="note">Up to ${fmtSize(MAX_UPLOAD)} each. Long videos are better on YouTube as "Unlisted", then add the link.</p>`, async fm => {
      const list = fm.file.files; if (!list.length) { toast("Choose at least one file", true); return false; }
      const n = await uploadMany(list, { kind: "library", title: nullIfEmpty(fm.title.value) || undefined, ...readRec(fm) });
      toast(`${n} file${n > 1 ? "s" : ""} added`); route();
    }, "Upload");
    if (e.target.closest("#lib-link")) return sheet("Add a video or web link", `<label>Title<input name="title" required maxlength="150" placeholder="e.g. Taikyoku Sono Ichi"></label>
        <label>Link<input name="url" type="url" required placeholder="https://youtu.be/…"></label>${recFields({ category: "Videos" })}
        <p class="note">YouTube videos play inside the app. Upload them as "Unlisted" so only people with the link can find them.</p>`, async fm => {
      const url = fm.url.value.trim(); if (!/^https:\/\//.test(url)) { toast("The link must start with https://", true); return false; }
      await q(sb.from("files").insert({ kind: "library", title: fm.title.value.trim(), url, ...readRec(fm) })); toast("Link added"); route();
    }, "Add");
    const ed = e.target.closest("[data-edit]");
    if (ed) { const f = files.find(x => x.id === ed.dataset.edit);
      const sh = sheet("Edit", `<label>Title<input name="title" required maxlength="150" value="${esc(f.title)}"></label>${recFields(f)}
          <button type="button" class="btn danger small" id="lib-del" style="margin-top:8px">Delete</button>`, async fm => {
        await q(sb.from("files").update({ title: fm.title.value.trim(), ...readRec(fm) }).eq("id", f.id)); toast("Saved"); route();
      }, "Save");
      sh.querySelector("#lib-del").onclick = guard(async () => {
        if (!confirm(`Delete "${f.title}"? Parents won't see it any more.`)) return;
        const r = await filesFn({ action: "delete", file_id: f.id }); if (r.error) { toast(r.error, true); return; }
        sh.closest(".sheet-wrap")?.remove(); toast("Deleted"); route();
      });
    }
  });
}

/* ---------- messages: private conversations with parents, and the dojo chat ---------- */
const timeAgo = t => { const m = Math.round((Date.now() - new Date(t)) / 60000);
  return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : fmtDate(t); };
let staffNameCache = null;
async function staffName() {
  if (staffNameCache !== null) return staffNameCache || ctx.school.name;
  const { data } = await sb.from("parent_profiles").select("display_name").eq("user_id", ctx.uid).maybeSingle();
  staffNameCache = data?.display_name || ""; return staffNameCache || ctx.school.name;
}
const bubbles = (msgs, isMine, canDelete) => msgs.map(m => `<div class="msg ${isMine(m) ? "mine" : ""} ${m.from_staff ? "staff" : ""}">
    ${isMine(m) ? "" : `<span class="msg-from">${esc(m.sender_name || (m.from_staff ? "Dojo" : "Parent"))}</span>`}
    <div class="msg-body">${m.deleted || m.deleted_at ? `<i class="muted">Message removed</i>` : esc(m.body)}</div>
    <span class="msg-time">${timeAgo(m.created_at)}${canDelete && !m.deleted_at && !m.deleted ? ` · <button type="button" class="linkbtn" data-delmsg="${m.id}">Remove</button>` : ""}</span></div>`).join("")
  || `<p class="muted" style="text-align:center;padding:20px 0">No messages yet. Say hello!</p>`;
const unreadOf = (t, reads) => { const r = reads.find(x => x.thread_id === t.id); return !t.last_from_staff && t.last_body && (!r || r.read_at < t.last_at); };

async function viewInbox(threadId) {
  if (threadId) return viewThread(threadId);
  const v = loading();
  const [threads, reads] = await Promise.all([q(sb.from("threads").select("*").order("last_at", { ascending: false })), q(sb.from("thread_reads").select("*"))]);
  const group = threads.find(t => t.kind === "group"), direct = threads.filter(t => t.kind === "direct" && t.last_body);
  const mode = ctx.school.chat_mode || "off";
  v.innerHTML = `<a class="link" href="#/home" style="margin-top:0">‹ Home</a>
    ${head("h2", "Messages", "messages", "Parents can message the dojo privately from the members page. Replies are emailed to them.")}
    <div class="actions" style="margin-bottom:12px"><button class="btn" id="msg-new">+ Message a parent</button></div>
    ${mode !== "off" ? `<button type="button" class="row thread ${group && unreadOf(group, reads) ? "unread" : ""}" id="open-group"><span><strong>💬 Dojo chat</strong>
      <span class="sub">${group?.last_body ? esc(group.last_body) : mode === "staff" ? "Only staff can post. Parents can read." : "Everyone can post"}</span></span><span class="muted">${group?.last_body ? timeAgo(group.last_at) : ""}</span></button>` : ""}
    <div class="card">${direct.map(t => `<a class="row thread ${unreadOf(t, reads) ? "unread" : ""}" href="#/inbox/${t.id}"><span><strong>${esc(t.title || t.person)}</strong>
      <span class="sub">${t.last_from_staff ? "You: " : ""}${esc(t.last_body)}</span></span><span class="muted">${timeAgo(t.last_at)}</span></a>`).join("")
      || `<p class="muted">No messages from parents yet.</p>`}</div>
    ${mode === "off" ? `<p class="note">The ${clubWord()} chat is off. ${isOwner() ? `Turn it on in <a href="#/settings">Settings › Members page</a>.` : ""}</p>` : ""}`;
  const og = document.getElementById("open-group");
  if (og) og.onclick = guard(async () => { const id = group?.id || await q(sb.rpc("staff_group_thread")); location.hash = "#/inbox/" + id; });
  document.getElementById("msg-new").onclick = guard(async () => {
    const students = await fetchAll(() => sb.from("students").select("id,first_name,last_name,email,family_id, families(name,payer_name,payer_email)").eq("active", true).order("first_name").order("id"));
    const people = new Map();
    students.forEach(s => { const c = contactFor(s); if (c.email && !people.has(c.email.toLowerCase())) people.set(c.email.toLowerCase(), { email: c.email.toLowerCase(), title: c.viaParent ? `${c.first || "Parent"} (${s.first_name})` : fullName(s) }); });
    const list = [...people.values()].sort((a, b) => a.title.localeCompare(b.title));
    sheet("Message a parent", list.length ? `<label>Who<select name="who">${list.map(p => opt(p.email, `${p.title} · ${p.email}`)).join("")}</select></label>
      <p class="note">They'll see it on the members page and get an email. They need a parent login (Parent access on the student or family page).</p>`
      : `<p class="muted">No students with an email on file yet.</p>`, async f => {
      const p = people.get(f.who.value); location.hash = "#/inbox/" + await q(sb.rpc("staff_thread_for", { p_person: p.email, p_title: p.title }));
    }, "Open");
  });
}
async function viewThread(id) {
  const v = loading();
  const t = await q(sb.from("threads").select("*").eq("id", id).maybeSingle());
  if (!t) { v.innerHTML = `<div class="empty"><h2>Conversation not found</h2><a class="btn" href="#/inbox">Back</a></div>`; return; }
  const me = await staffName();
  v.innerHTML = `<a class="link" href="#/inbox" style="margin-top:0">‹ Messages</a><h2 style="margin-bottom:4px">${t.kind === "group" ? "💬 Dojo chat" : esc(t.title || t.person)}</h2>
    <p class="stat">${t.kind === "group" ? (ctx.school.chat_mode === "staff" ? "Only staff can post. Every parent can read." : "Every parent can read and post. You can remove messages.") : `Private · ${esc(t.person)}`}</p>
    <div class="chat" id="chat" aria-live="polite"></div>
    <form id="send" class="chat-send"><textarea name="body" rows="2" maxlength="2000" required placeholder="Write a message…" aria-label="Message"></textarea><button class="btn" type="submit">Send</button></form>
    <p class="note">Posting as <b>${esc(me)}</b>. <a href="#/settings">Change your name</a></p>`;
  const box = document.getElementById("chat");
  let last = "";
  async function load() {
    if (!document.body.contains(box)) return false;
    const msgs = await q(sb.from("messages").select("*").eq("thread_id", id).order("created_at").limit(300));
    const sig = msgs.map(m => m.id + (m.deleted_at || "")).join();
    if (sig !== last) { last = sig; const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
      box.innerHTML = bubbles(msgs, m => m.sender === ctx.uid, true); if (atEnd || !box.dataset.done) { box.scrollTop = box.scrollHeight; box.dataset.done = 1; } }
    await sb.from("thread_reads").upsert({ thread_id: id, user_id: ctx.uid, read_at: new Date().toISOString() }, { onConflict: "thread_id,user_id" });
    return true;
  }
  await load();
  const timer = setInterval(async () => { if (!(await load().catch(() => false))) clearInterval(timer); }, 8000);
  document.getElementById("send").onsubmit = guard(async e => {
    e.preventDefault(); const f = e.target, body = f.body.value.trim(); if (!body) return;
    f.querySelector("button").disabled = true;
    const m = await q(sb.from("messages").insert({ thread_id: id, from_staff: true, sender: ctx.uid, sender_name: me, body }).select("id").single());
    f.reset(); f.querySelector("button").disabled = false; await load(); box.scrollTop = box.scrollHeight;
    if (t.kind === "direct") sendEmailFn({ notify_message: m.id });   // emails the parent (at most every 30 minutes)
    if (t.kind === "direct" && /@/.test(t.person || "")) pushFn({ action: "send_person", email: t.person, kind: "messages", title: `Message from ${ctx.school.name}`, body: body.slice(0, 140), url: "#/p/messages" });
  });
  document.querySelector("#send textarea").addEventListener("keydown", e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) document.getElementById("send").requestSubmit(); });
  box.onclick = guard(async e => {
    const d = e.target.closest("[data-delmsg]"); if (!d) return;
    if (!confirm("Remove this message for everyone?")) return;
    await q(sb.from("messages").update({ deleted_at: new Date().toISOString() }).eq("id", d.dataset.delmsg)); last = ""; load();
  });
}

/* ---------- a blank Excel spreadsheet to fill in for setup ---------- */
// A tiny .xlsx writer (stored zip, inline strings), so the template opens straight in Excel, Numbers or Google Sheets.
function makeXlsx(sheets) {
  const enc = new TextEncoder(), x = v => String(v ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const col = i => { let s = ""; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
  const sheetXml = (rows, widths) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`
    + `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
    + `<cols>${(widths || []).map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>`
    + rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => `<c r="${col(ci)}${ri + 1}" t="inlineStr"${ri === 0 ? ' s="1"' : ""}><is><t xml:space="preserve">${x(v)}</t></is></c>`).join("")}</row>`).join("")
    + `</sheetData></worksheet>`;
  const files = [
    ["[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`],
    ["_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${x(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ["xl/styles.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
    ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s.rows, s.widths)])];
  // zip, no compression
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = crcT[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  const parts = [], central = []; let off = 0;
  for (const [name, text] of files) {
    const nb = enc.encode(name), db = enc.encode(text), c = crc(db);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint32(14, c, true); h.setUint32(18, db.length, true); h.setUint32(22, db.length, true); h.setUint16(26, nb.length, true);
    parts.push(new Uint8Array(h.buffer), nb, db);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
    ch.setUint32(16, c, true); ch.setUint32(20, db.length, true); ch.setUint32(24, db.length, true); ch.setUint16(28, nb.length, true); ch.setUint32(42, off, true);
    central.push(new Uint8Array(ch.buffer), nb);
    off += 30 + nb.length + db.length;
  }
  const csize = central.reduce((a, b) => a + b.length, 0), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, csize, true); end.setUint32(16, off, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
// The headings match what the importer recognises, so everything lines up by itself when it's brought back in.
const TEMPLATE_COLS = ["First name", "Last name", "Date of birth", "Email", "Mobile", "Parent name", "Parent email", "Parent phone", "Family",
  "Belt", "Stripes", "Join date", "Membership", "Emergency contact", "Emergency phone", "Medical", "Notes"];
function downloadSetupTemplate() {
  const belt = (allBelts()[1] || allBelts()[0] || "White"), first = allBelts()[0] || "White";
  const rows = [TEMPLATE_COLS,
    ["John", "Smith", "14/03/2015", "", "", "Sarah Smith", "sarah.smith@example.com", "0400 000 000", "Smith", belt, "1", "01/02/2024", "", "Sarah Smith", "0400 000 000", "Asthma (has a puffer)", "Example row: delete me"],
    ["Jane", "Smith", "02/09/2017", "", "", "Sarah Smith", "sarah.smith@example.com", "0400 000 000", "Smith", first, "0", "05/08/2025", "", "Sarah Smith", "0400 000 000", "", "Same family as John: same Family name"],
    ["Alex", "Brown", "21/11/1990", "alex@example.com", "0411 111 111", "", "", "", "", first, "", "10/01/2026", "", "Sam Brown", "0422 222 222", "", "An adult student: no parent needed"]];
  const help = [["How to fill this in"],
    ["1. One row per student. Delete the three example rows (John, Jane and Alex) first."],
    ["2. Only First name and Last name are needed. Leave anything you don't know empty."],
    ["3. Dates: day/month/year, e.g. 14/03/2015."],
    ["4. Brothers and sisters: give them the same Family name so they share one invoice and one parent login."],
    ["5. Children: put the parent's name, email and phone in the Parent columns. The parent email is how they log in to see progress."],
    ["6. Belt: type it the way you say it (e.g. Orange). You can match it to your belts when you import."],
    [`7. Save it, then in ${APP} go to People › Import (or Settings › Import, Xero and backups) and choose this file.`],
    ["Stuck? Email it to us and we'll set it up for you for free: " + SUPPORT]];
  const a = document.createElement("a");
  a.href = URL.createObjectURL(makeXlsx([{ name: "Students", rows, widths: TEMPLATE_COLS.map(c => Math.max(12, c.length + 4)) }, { name: "How to fill this in", rows: help, widths: [110] }]));
  a.download = `${APP} students template.xlsx`; document.body.appendChild(a); a.click(); a.remove();
  toast("Template downloaded. Open it in Excel or Google Sheets.");
}
const templateCard = () => `<div class="card tpl-card"><p style="margin:0"><strong>📄 Starting from scratch, or from paper?</strong> Download our ready-made spreadsheet, fill in your students, then bring it back here.</p>
  <div class="actions" style="margin-top:10px"><button type="button" class="btn small" data-setup-tpl>⬇ Download the Excel template</button></div></div>`;
document.addEventListener("click", e => { if (e.target.closest("[data-setup-tpl]")) { e.preventDefault(); downloadSetupTemplate(); } });

/* ---------- import from another app: members and attendance history ---------- */
const GENERIC_STEPS = `<ol><li>Look for <b>Export</b> or <b>Download</b> on your member list, or in <b>Reports</b>.</li>
  <li>Include everyone you want to keep (current and past members), then download it as <b>CSV</b> or <b>Excel</b>.</li>
  <li>Can't find it? Ask their support team for a full member export. It's your data, and they have to give it to you.</li></ol>`;
const IMPORT_APPS = [
  { id: "gymdesk", name: "Gymdesk", dates: "mdy", steps: `<ol><li>In Gymdesk go to <b>Settings › Members › Import / Export / Merge</b>.</li>
    <li>Download the <b>full customer export</b> (it has members, visitors and leads; KyuConnect sorts them out).</li>
    <li>For attendance history: <b>Members › Attendance › Check-ins</b>, choose a long date range, and export.</li></ol>
    <p class="note">Gymdesk's attendance export also has each member's <b>current rank</b> and birthday. Import it after your members and ${"KyuConnect"} sets everyone's belt from it, and adds anyone who's missing.</p>` },
  { id: "revolutionise", name: "Revolutionise Sport", dates: "dmy", steps: GENERIC_STEPS },
  { id: "clubworx", name: "Clubworx", dates: "dmy", steps: GENERIC_STEPS },
  { id: "spark", name: "Spark Membership", dates: "mdy", steps: `<ol><li>In Spark, open your <b>Students</b> list and select <b>All Members</b>.</li><li>Click <b>Export as CSV</b>.</li></ol>` },
  { id: "kicksite", name: "Kicksite", dates: "mdy", steps: `<ol><li>In Kicksite go to <b>Dashboard › Profiles › Students</b>.</li><li>Remove the <b>Active only</b> filter and click <b>Apply</b>.</li><li>Click <b>Export</b> to download the CSV.</li></ol>` },
  { id: "zenplanner", name: "Zen Planner", dates: "mdy", steps: GENERIC_STEPS },
  { id: "mindbody", name: "Mindbody", dates: "mdy", steps: `<ol><li>In Mindbody go to <b>Reports › Clients › Members</b> (new version).</li><li>Include all statuses, then <b>Export</b>.</li></ol>` },
  { id: "sheet", name: "Excel, Google Sheets or another app", dates: "dmy", steps: `<ol><li>One row per student, with column headings in the first row.</li>
    <li>Save it as <b>CSV</b> or <b>Excel (.xlsx)</b>. In Google Sheets: <b>File › Download › CSV</b>.</li><li>Or just select the rows (with headings), copy, and paste them below.</li></ol>` }];
// [field, label, header names it's often called]. Order matters: specific fields claim their column first.
const IMPORT_FIELDS = [
  ["parent_email", "Parent's email", ["parent email", "guardian email", "parent guardian email", "account holder email", "billing email", "payer email", "primary contact email", "parent 1 email", "mother email", "father email", "contact email"]],
  ["parent_phone", "Parent's mobile", ["parent phone", "parent mobile", "guardian phone", "guardian mobile", "parent guardian phone", "billing phone", "payer phone", "primary contact phone", "parent 1 phone", "parent 1 mobile", "contact phone"]],
  ["parent_name", "Parent's name", ["parent", "parent name", "guardian", "guardian name", "parent guardian", "parent guardian name", "account holder", "account holder name", "payer", "payer name", "billing contact", "primary contact", "responsible party", "parent 1 name", "parent 1"]],
  ["emergency_phone", "Emergency phone", ["emergency phone", "emergency contact phone", "emergency number", "emergency mobile", "emergency contact number", "emergency contact mobile"]],
  ["emergency_name", "Emergency contact", ["emergency contact", "emergency contact name", "emergency name", "emergency contact 1", "in case of emergency"]],
  ["family", "Family or household", ["family", "household", "family name", "household name", "family id", "household id", "family group", "account id", "account number"]],
  ["first_name", "First name", ["first name", "firstname", "first", "given name", "forename", "student first name", "member first name", "fname", "given names"]],
  ["last_name", "Last name", ["last name", "lastname", "surname", "family name", "student last name", "member last name", "lname"]],
  ["full_name", "Full name (first and last together)", ["name", "full name", "student name", "member name", "student", "member", "client name", "client", "athlete", "athlete name", "participant"]],
  ["email", "Student's email", ["email", "e mail", "email address", "student email", "member email", "client email"]],
  ["phone", "Student's mobile", ["mobile", "phone", "cell", "mobile phone", "cell phone", "phone number", "mobile number", "home phone", "telephone", "contact number"]],
  ["dob", "Date of birth", ["dob", "date of birth", "birthday", "birth date", "birthdate", "d o b", "born"]],
  ["joined", "Date joined", ["join date", "joined", "joined on", "start date", "member since", "date joined", "signup date", "sign up date", "created", "created at", "date created", "date added", "enrolment date", "enrollment date", "first visit", "membership start"]],
  ["belt", "Belt or rank", ["rank", "belt", "current rank", "grade", "level", "current belt", "rank name", "belt rank", "kyu", "current grade", "current level", "program rank"]],
  ["stripes", "Stripes", ["stripes", "stripe", "tips", "degrees", "stripe count"]],
  ["status", "Status (active or not)", ["status", "member status", "membership status", "client status", "active", "contact type", "member type", "type", "student status"]],
  ["plan", "Membership or plan", ["membership", "plan", "membership name", "program", "programme", "pricing option", "membership type", "package", "membership plan", "current membership"]],
  ["medical", "Medical, allergies or injuries", ["medical", "medical conditions", "medical notes", "medical information", "allergies", "injuries", "health", "health conditions", "other conditions", "any other diseases/conditions"]],
  ["medications", "Medications", ["medication", "medications", "medicines", "medication taken", "medications taken", "please list the medication you are taking"]],
  ["notes", "Notes", ["notes", "note", "comments", "comment", "additional information", "other information"]],
  ["address", "Address (any address columns)", ["address", "street", "street address", "address 1", "address line 1", "address line 2", "suburb", "city", "town", "postcode", "post code", "zip", "zip code", "state"]]];
const ATT_FIELDS = [
  ["date", "Date of the class", ["date", "check in date", "checkin date", "class date", "attendance date", "visit date", "check in", "checked in", "date time", "datetime", "time"]],
  ["email", "Student's email", ["email", "e mail", "email address", "member email", "student email"]],
  ["first_name", "First name", ["first name", "firstname", "given name"]],
  ["last_name", "Last name", ["last name", "lastname", "surname"]],
  ["full_name", "Student name", ["name", "full name", "student name", "member name", "student", "member", "client", "client name"]],
  ["class", "Class name (optional)", ["class", "class name", "program", "programme", "session", "event", "appointment", "class type", "location"]],
  ["belt", "Belt or rank (optional)", ["rank level", "rank", "belt", "current rank", "level", "grade", "current belt", "rank name", "belt rank"]],
  ["dob", "Date of birth (optional)", ["date of birth", "dob", "birthday", "birth date", "birthdate"]]];
const normHead = h => String(h || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// Splits a CSV (or tab / semicolon separated text) into rows.
function parseCsv(text) {
  text = String(text).replace(/^﻿/, "");
  const firstLine = text.split(/\r?\n/)[0] || "";
  const delim = [",", "\t", ";"].map(d => [d, firstLine.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; continue; }
    if (c === '"' && cell === "") quoted = true;
    else if (c === delim) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(x => String(x).trim() !== ""));
}
// Reads the first sheet of an Excel (.xlsx) file in the browser.
async function readXlsx(buf) {
  const bytes = new Uint8Array(buf), dv = new DataView(buf), dec = new TextDecoder();
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("That doesn't look like an Excel (.xlsx) file. Try saving it as CSV.");
  const files = {}; let p = dv.getUint32(eocd + 16, true);
  for (let k = 0, n = dv.getUint16(eocd + 10, true); k < n; k++) {
    const nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
    files[dec.decode(bytes.subarray(p + 46, p + 46 + nl))] = { method: dv.getUint16(p + 10, true), size: dv.getUint32(p + 20, true), off: dv.getUint32(p + 42, true) };
    p += 46 + nl + el + cl;
  }
  const get = async name => {
    const f = files[name]; if (!f) return null;
    const start = f.off + 30 + dv.getUint16(f.off + 26, true) + dv.getUint16(f.off + 28, true), data = bytes.slice(start, start + f.size);
    if (f.method === 0) return dec.decode(data);
    return dec.decode(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
  };
  const xml = s => new DOMParser().parseFromString(s, "application/xml");
  const shared = [], ss = await get("xl/sharedStrings.xml");
  if (ss) for (const si of xml(ss).getElementsByTagName("si")) shared.push([...si.getElementsByTagName("t")].map(t => t.textContent).join(""));
  const sheet = Object.keys(files).filter(x => /^xl\/worksheets\/sheet\d+\.xml$/.test(x)).sort((a, b) => parseInt(a.match(/\d+/)) - parseInt(b.match(/\d+/)))[0];
  if (!sheet) throw new Error("No sheet found in that Excel file.");
  const col = ref => { let n = 0; for (const ch of ref.replace(/\d+/g, "")) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
  const rows = [];
  for (const r of xml(await get(sheet)).getElementsByTagName("row")) {
    const out = [];
    for (const c of r.getElementsByTagName("c")) {
      const t = c.getAttribute("t"), v = c.getElementsByTagName("v")[0]?.textContent ?? "";
      out[col(c.getAttribute("r") || "A")] = t === "s" ? shared[+v] ?? "" : t === "inlineStr" ? [...c.getElementsByTagName("t")].map(x => x.textContent).join("") : v;
    }
    rows.push(Array.from(out, x => x ?? ""));
  }
  return rows.filter(r => r.some(x => String(x).trim() !== ""));
}
// Dates come as 2015-12-25, 25/12/2015 (Australia), 12/25/2015 (US apps), "Dec 25, 2015" or Excel day numbers.
function parseDateAny(v, order) {
  v = String(v ?? "").trim(); if (!v) return null;
  const ymd = (y, m, d) => { y = +y; m = +m; d = +d; const t = new Date(Date.UTC(y, m - 1, d));
    return m >= 1 && m <= 12 && d >= 1 && d <= 31 && t.getUTCDate() === d && y > 1900 && y < 2100 ? t.toISOString().slice(0, 10) : null; };
  if (/^\d{4,5}(\.\d+)?$/.test(v) && +v > 1000 && +v < 80000) return new Date(Date.UTC(1899, 11, 30) + Math.floor(+v) * 864e5).toISOString().slice(0, 10);
  let m = v.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/); if (m) return ymd(m[1], m[2], m[3]);
  m = v.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/);
  if (m) { let y = m[3]; if (y.length === 2) y = (+y > 40 ? "19" : "20") + y; return order === "dmy" ? ymd(y, m[2], m[1]) : ymd(y, m[1], m[2]); }
  const t = Date.parse(v.replace(/(\d)(st|nd|rd|th)\b/, "$1"));
  return isNaN(t) ? null : iso(new Date(t));
}
// Works out day-first or month-first from the dates themselves (25/12 can only be day-first).
function guessDateOrder(values, fallback) {
  let dmy = 0, mdy = 0;
  values.forEach(v => { const m = String(v || "").trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}/); if (!m) return; if (+m[1] > 12) dmy++; if (+m[2] > 12) mdy++; });
  return dmy > mdy ? "dmy" : mdy > dmy ? "mdy" : fallback;
}
const importStatus = v => { const s = String(v || "").toLowerCase();
  if (!s) return "active";
  if (/lead|prospect|visitor|enquir|inquir|guest|not yet/.test(s)) return "lead";
  if (/inactive|former|cancel|expired|lapsed|archiv|suspend|terminat|deleted|quit|\bleft\b|ended|closed|\bpast\b|no$|false|^0$/.test(s)) return "inactive";
  return "active"; };
function autoMatch(headers, fields) {
  const used = new Set(), map = {}, H = headers.map(normHead);
  for (const [k, , syn] of fields) {
    let i = H.findIndex((h, j) => !used.has(j) && syn.includes(h));
    if (i < 0 && !["full_name", "status", "family", "phone", "email", "plan", "address", "class", "date"].includes(k))
      i = H.findIndex((h, j) => !used.has(j) && h && syn.some(s => s.length > 3 && (` ${h} `).includes(` ${s} `)));
    if (k === "address") { const all = H.map((h, j) => j).filter(j => !used.has(j) && syn.includes(H[j])); if (all.length) { map[k] = all; all.forEach(j => used.add(j)); } continue; }
    if (i >= 0) { map[k] = i; used.add(i); }
  }
  if (map.first_name !== undefined || map.last_name !== undefined) { if (map.full_name !== undefined) { used.delete(map.full_name); delete map.full_name; } }
  return map;
}

let lastImportView = null;
async function viewImport() {
  const v = loading(), school = ctx.school;
  let belts = allBelts();
  const rankList = () => { const R = rankSet(); const seen = new Set(); return [...R.adults, ...(R.kids || [])].filter(r => !seen.has(r.n) && seen.add(r.n)); };
  let last = null; try { last = JSON.parse(localStorage.getItem("kc-import-" + school.id) || "null"); } catch { /* ignore */ }
  const st = { step: 0, what: "members", app: "gymdesk", headers: [], rows: [], map: {}, order: "mdy", beltMap: {}, beltSure: {}, allBelt: "", allStripes: 0,
    opts: { inactive: true, leads: true, access: true, skipDupes: true, updateBelts: false } };
  async function useNewRanks(res) {
    ctx.school.ranks = res.ranks; ctx.school.belts = res.belts; belts = allBelts(); st.beltMap = {}; st.beltSure = {};
    try { localStorage.removeItem("kc-set-index"); } catch { /* ignore */ }
    toast("Belts set up. Check the matches below."); draw();
  }
  const appOf = () => IMPORT_APPS.find(a => a.id === st.app);
  const fields = () => st.what === "members" ? IMPORT_FIELDS : ATT_FIELDS;
  const attBelts = () => st.what === "attendance" && st.map.belt !== undefined && st.map.belt !== "";
  const val = (r, k) => { const i = st.map[k]; if (Array.isArray(i)) return i.map(j => String(r[j] ?? "").trim()).filter(Boolean).join(", "); return i === undefined || i === "" ? "" : String(r[i] ?? "").trim(); };
  const freeSetup = `<div class="card notice free-setup"><p style="margin:0"><strong>🎁 Rather we did it? Setup is free.</strong> Send us your export and we'll bring everything across for you.</p>
    <a class="btn ghost small" style="margin-top:10px" href="${esc(freeSetupMail())}">Ask for free setup</a></div>`;

  async function loadFile(file) {
    const name = file.name.toLowerCase();
    if (/\.xls$/.test(name)) throw new Error("That's an old Excel file (.xls). In Excel, choose File › Save As › CSV or .xlsx, then try again.");
    const rows = /\.xlsx$/.test(name) ? await readXlsx(await file.arrayBuffer()) : parseCsv(await file.text());
    useRows(rows);
  }
  function useRows(rows) {
    if (rows.length < 2) throw new Error("We couldn't find any rows. Make sure the first row has column headings and there's at least one student.");
    st.headers = rows[0].map((h, i) => String(h).trim() || `Column ${i + 1}`);
    st.rows = rows.slice(1);
    const hs = st.headers.map(normHead);
    if (st.what === "members" && hs.some(h => /^(checked in|check in|check in date|checkin date|attendance date|visit date)$/.test(h)) && hs.some(h => /^(session|class|class name)$/.test(h)) && !hs.includes("email")) {
      st.what = "attendance"; toast("This looks like an attendance file, so we'll bring in attendance history.");
    }
    st.map = autoMatch(st.headers, fields());
    const dateCols = (st.what === "members" ? ["dob", "joined"] : ["date", "dob"]).map(k => st.map[k]).filter(i => i !== undefined);
    st.order = guessDateOrder(st.rows.flatMap(r => dateCols.map(i => r[i])), appOf().dates);
    st.step = 1; draw();
  }

  function draw() {
    const steps = st.what === "members" || attBelts() ? ["Your file", "Columns", "Belts", "Check and import"] : ["Your file", "Columns", "Check and import"];
    const bar = `<ol class="wiz">${steps.map((s, i) => `<li class="${i === st.step ? "on" : i < st.step ? "done" : ""}">${s}</li>`).join("")}</ol>`;
    const back = st.step ? `<button type="button" class="btn ghost" id="im-back">Back</button>` : "";
    let body = "";
    if (st.step === 0) body = `
      ${last && daysAgo(last.at.slice(0, 10)) <= 14 ? `<div class="card"><p style="margin-top:0">Last import ${fmtDate(last.at)}: ${esc(last.summary)}.</p><button type="button" class="btn ghost small" id="im-undo">Undo that import</button></div>` : ""}
      ${st.what === "members" ? templateCard() : ""}
      <div class="card"><label style="margin-top:0">What are you bringing across?<select id="im-what">${opt("members", "Members (students and families)", st.what)}${opt("attendance", "Attendance history (also sets belts from Gymdesk)", st.what)}</select></label>
        <label>Where from?<select id="im-app">${IMPORT_APPS.map(a => opt(a.id, a.name, st.app)).join("")}</select></label>
        <div class="im-steps"><p class="flabel">How to get your file out of ${esc(appOf().name)}</p>${appOf().steps}</div>
        <label>Your file (CSV or Excel)<input type="file" id="im-file" accept=".csv,.txt,.tsv,.xlsx,text/csv"></label>
        <details><summary class="note">Or paste from a spreadsheet</summary><textarea id="im-paste" rows="5" placeholder="Copy the rows (including the headings) from Excel or Google Sheets and paste here"></textarea>
          <button type="button" class="btn small" id="im-paste-go">Use pasted rows</button></details></div>
      ${freeSetup}`;
    if (st.step === 1) {
      const sample = st.rows.slice(0, 3);
      body = `<p class="stat"><b>${st.rows.length}</b> rows found. We've matched the columns we recognised. Check them, and pick any we missed.</p>
        <div class="card">${fields().map(([k, label]) => `<div class="map-row"><label>${esc(label)}<select data-map="${k}" ${k === "address" ? "multiple size=3" : ""}>
            ${k === "address" ? "" : opt("", "Not in my file")}${st.headers.map((h, i) => `<option value="${i}" ${(Array.isArray(st.map[k]) ? st.map[k].includes(i) : st.map[k] === i) ? "selected" : ""}>${esc(h)}</option>`).join("")}</select></label>
            <span class="map-eg">${esc(sample.map(r => val(r, k)).filter(Boolean).slice(0, 2).join(" · ").slice(0, 60))}</span></div>`).join("")}
          <label>Dates in the file look like<select id="im-order">${opt("dmy", "25/12/2015 (day first, Australian)", st.order)}${opt("mdy", "12/25/2015 (month first, American)", st.order)}</select></label></div>
        <p class="note">Columns you don't match are left behind. Medical, medications and address columns go into each student's health and contact details; notes go into their notes.</p>`;
    }
    if (st.step === 2 && (st.what === "members" || attBelts())) {
      const raw = [...new Set(st.rows.map(r => cleanRank(val(r, "belt"))).filter(Boolean))].sort((a, b) => rankSortKey(a) - rankSortKey(b) || a.localeCompare(b));
      const setup = !belts.length ? `<div class="card notice im-belts-setup"><h3 style="margin-top:0">First, set up your belts</h3>
          <p class="note" style="margin-top:0">You haven't set up your belt ranks yet. Pick your style${raw.length ? ", or use the ranks from your file" : ""}. You can change them later in Settings › Grading.</p>
          ${styleFieldsHtml("im-art", "im-sys", "im-prev")}
          <div class="actions"><button type="button" class="btn" id="im-use-tpl">Use these belts</button>${raw.length ? `<button type="button" class="btn ghost" id="im-use-file">Use the ${raw.length} ranks in my file</button>` : ""}</div></div>` : "";
      const R = rankList(), rankBy = n => R.find(r => r.n === n);
      raw.forEach(b => { if (!(b in st.beltMap)) { const m = matchRank(b, R); st.beltMap[b] = m.belt; st.beltSure[b] = m.sure; } });
      const count = b => st.rows.filter(r => cleanRank(val(r, "belt")) === b).length;
      const row = b => { const rk = rankBy(st.beltMap[b]);
        return `<div class="map-row im-belt"><span class="im-bp">${rk ? beltSvg(rk, 0, null, 40) : `<span class="im-bp-none">?</span>`}</span><label>${esc(b)} <span class="muted">(${count(b)})</span>
          <select data-belt="${esc(b)}">${belts.map(x => opt(x, x, st.beltMap[b])).join("")}${opt("__keep", `Keep as "${b}"`, st.beltMap[b])}${opt("__none", "No belt", st.beltMap[b])}</select></label></div>`; };
      const sure = raw.filter(b => st.beltSure[b]), unsure = raw.filter(b => !st.beltSure[b]);
      body = raw.length ? `${setup}${belts.length ? `<p class="stat">We matched <b>${sure.length}</b> of ${raw.length} rank${raw.length === 1 ? "" : "s"} from your file${unsure.length ? `. Check the ${unsure.length} we weren't sure about` : ""}.</p>
        ${unsure.length ? `<div class="card"><p class="flabel" style="margin-top:0">Check these</p>${unsure.map(row).join("")}</div>` : ""}
        ${sure.length ? `<details class="card im-sure"${unsure.length ? "" : " open"}><summary><b>${sure.length} matched automatically</b> <span class="muted">· tap to check</span></summary>${sure.map(row).join("")}</details>` : ""}
        <p class="note">Your belts are in <a href="#/settings/grading">Settings › Grading</a>. Ranks you keep as written don't count for grading readiness. Stripes in the rank (e.g. "Blue, 2 stripes") come across too.</p>` : ""}`
        : `${setup}${belts.length ? `<div class="card"><p class="stat" style="margin-top:0">There's no belt or rank column in this file.</p>
          <div class="grid2"><label>Everyone in this file is<select id="im-allbelt">${opt("", `On their first belt (${belts[0]})`, st.allBelt)}${belts.map(b => opt(b, b, st.allBelt)).join("")}</select></label>
          <label>Stripes<select id="im-allst">${stripeOpts(st.allStripes)}</select></label></div>
          <p class="note">Handy when your old app can export a list of everyone on one belt: import each list and pick its belt. You can also fix belts afterwards in People › Belt check.</p></div>` : ""}`;
    }
    const lastStep = st.what === "members" || attBelts() ? 3 : 2;
    if (st.step === lastStep) body = `<div id="im-preview"><p class="muted">Checking…</p></div>`;
    v.innerHTML = `<a class="link" href="#/settings" style="margin-top:0">‹ Settings</a>${head("h2", "Import from another app", "import", "")}${bar}${body}
      <div class="actions sticky-actions">${back}${st.step && st.step < lastStep ? `<button type="button" class="btn" id="im-next">Next</button>` : ""}</div>`;
    if (st.step === lastStep) preview();
    const ia = document.getElementById("im-art-sel");
    if (ia) bindStyleFields(ia, document.getElementById("im-sys-sel"), document.getElementById("im-prev"));
  }
  // Gymdesk can export the whole rank history in one cell: "Mukyu - Ballina Dojo [31/08/2020]⏎10th Kyu - Ballina Dojo [02/03/2021]". Keep the latest.
function latestRank(b) {
  const raw = String(b || "").trim();
  const parts = raw.split(/\r?\n|;|\|/).map(x => x.trim()).filter(Boolean);
  if (parts.length < 2 && !/\[[^\]]*\d[^\]]*\]\s*$/.test(raw)) return raw;
  const dated = parts.map((x, i) => { const m = x.match(/\[([^\]]+)\]\s*$/); const d = m ? parseDateAny(m[1], "dmy") || parseDateAny(m[1], "mdy") : null; return { x, i, d }; });
  const pick = dated.every(p => p.d) ? dated.sort((a, b) => a.d.localeCompare(b.d) || a.i - b.i).pop() : dated[dated.length - 1];
  return pick.x.replace(/\s*\[[^\]]*\]\s*$/, "").replace(/\s+-\s+[^-]+$/, "").trim();
}
function cleanRank(b) {
  b = latestRank(b); return String(b || "").replace(/[-–(,]?\s*\d+\s*(stripes?|tips?|degrees?)\)?/i, "").trim().replace(/\s+belt$/i, "").trim(); }
  function guessBelt(raw, list) {
    const r = raw.toLowerCase();
    return list.find(x => x.toLowerCase() === r) || list.find(x => r.includes(x.toLowerCase()) || x.toLowerCase().includes(r)) || "__keep";
  }
  const stripesOf = r => { const n = parseInt(val(r, "stripes"), 10); if (Number.isFinite(n)) return Math.max(0, Math.min(10, n));
    const m = val(r, "belt").match(/(\d+)\s*(stripe|tip|degree)/i); return m ? Math.min(10, +m[1]) : 0; };
  const nameOf = r => { let f = val(r, "first_name"), l = val(r, "last_name");
    if (!f && !l) { const full = val(r, "full_name").replace(/\s+/g, " "); const c = full.split(","); if (c.length === 2) { l = c[0].trim(); f = c[1].trim(); } else { const p = full.split(" "); l = p.length > 1 ? p.pop() : ""; f = p.join(" "); } }
    return { first: f.slice(0, 60), last: l.slice(0, 60) }; };

  // Works out exactly what will be created, without saving anything.
  async function plan() {
    const existing = await fetchAll(() => sb.from("students").select("id,first_name,last_name,email,dob,family_id,belt,stripes").order("id"));
    const plans = await loadPlans();
    const key = (f, l, d) => `${f} ${l}`.toLowerCase().replace(/\s+/g, " ").trim() + "|" + (d || "");
    const have = new Set(existing.flatMap(s => [key(s.first_name, s.last_name, s.dob), s.email ? "e|" + s.email.toLowerCase() : null]).filter(Boolean));
    // Same name where one side has no birthday also counts as already here.
    const names = new Map(); existing.forEach(s => { const n = key(s.first_name, s.last_name, ""); names.set(n, (names.get(n) || []).concat(s.dob || "")); });
    const sameName = (f, l, d) => (names.get(key(f, l, "")) || []).some(x => !x || !d);
    const findExisting = (f, l, d, em) => existing.find(s => key(s.first_name, s.last_name, s.dob) === key(f, l, d))
      || (em && existing.find(s => (s.email || "").toLowerCase() === em))
      || (() => { const m = existing.filter(s => key(s.first_name, s.last_name, "") === key(f, l, "") && (!s.dob || !d)); return m.length === 1 ? m[0] : null; })();
    const out = { students: [], leads: [], dupes: 0, bad: [], families: new Map(), updates: [] };
    const seen = new Set(), app = appOf().name, today = todayIso();
    st.rows.forEach((r, i) => {
      const { first, last } = nameOf(r);
      if (!first) { out.bad.push(`Row ${i + 2}: no name`); return; }
      const status = st.map.status === undefined ? "active" : importStatus(val(r, "status"));
      const email = val(r, "email").toLowerCase(), pemail = val(r, "parent_email").toLowerCase();
      const dob = parseDateAny(val(r, "dob"), st.order), joined = parseDateAny(val(r, "joined"), st.order);
      if (val(r, "dob") && !dob) out.bad.push(`Row ${i + 2} (${first}): couldn't read date of birth "${val(r, "dob")}"`);
      if (status === "lead") {
        if (st.opts.leads) out.leads.push({ name: (val(r, "parent_name") || `${first} ${last}`).trim().slice(0, 100), student_name: val(r, "parent_name") ? `${first} ${last}`.trim() : null,
          email: pemail || email || null, phone: val(r, "parent_phone") || val(r, "phone") || null, source: `Imported from ${app}`, status: "new", notes: nullIfEmpty(val(r, "notes")) });
        return;
      }
      if (status === "inactive" && !st.opts.inactive) return;
      const k = key(first, last, dob);
      const rawBelt = cleanRank(val(r, "belt")), mapped = rawBelt ? st.beltMap[rawBelt] || "__keep" : null;
      const fromAll = !rawBelt && st.allBelt;
      const belt = fromAll ? st.allBelt : mapped === "__none" ? null : mapped === "__keep" ? rawBelt.slice(0, 60) : mapped || belts[0] || null;
      const stripes = fromAll ? Number(st.allStripes) || 0 : stripesOf(r);
      if (seen.has(k) || (st.opts.skipDupes && (have.has(k) || sameName(first, last, dob) || (email && have.has("e|" + email))))) {
        out.dupes++;
        // Already here: optionally bring their belt up to date from this file.
        const ex = !seen.has(k) && findExisting(first, last, dob, email);
        if (ex && st.opts.updateBelts && (rawBelt || fromAll) && belt && belts.includes(belt) && (ex.belt !== belt || (ex.stripes || 0) !== stripes))
          out.updates.push({ id: ex.id, belt, stripes, name: `${first} ${last}`.trim(), from: ex.belt });
        seen.add(k); return;
      }
      seen.add(k);
      const planName = val(r, "plan"), pl = planName && plans.find(p => p.name.toLowerCase() === planName.toLowerCase());
      const notes = [planName && !pl && `Plan in ${app}: ${planName}`, val(r, "notes"), `Imported from ${app} on ${fmtDate(today)}.`].filter(Boolean).join("\n");
      // Family: a family column, else the parent's email, else the parent's name and phone.
      const pname = val(r, "parent_name"), pphone = val(r, "parent_phone"), fam = val(r, "family");
      const fkey = fam ? "f|" + fam.toLowerCase() : pemail ? "e|" + pemail : pname && pphone ? "p|" + (pname + pphone).toLowerCase() : null;
      if (fkey && !out.families.has(fkey)) out.families.set(fkey, { name: (fam && !/^\d+$/.test(fam) ? fam : (pname.split(" ").pop() || last || first) + " family").slice(0, 100),
        payer_name: pname || null, payer_email: pemail || null, payer_phone: pphone || null });
      if (fkey) { const F = out.families.get(fkey); F.payer_email = F.payer_email || pemail || null; F.payer_phone = F.payer_phone || pphone || null; F.payer_name = F.payer_name || pname || null; }
      out.students.push({ fkey, row: { first_name: first, last_name: last, email: email || null, phone: val(r, "phone") || null, dob, joined: joined || today,
        belt, stripes, address: nullIfEmpty(val(r, "address").slice(0, 300)), medical: nullIfEmpty(val(r, "medical").slice(0, 2000)), medications: nullIfEmpty(val(r, "medications").slice(0, 1000)), emergency_name: nullIfEmpty(val(r, "emergency_name")), emergency_phone: nullIfEmpty(val(r, "emergency_phone")),
        plan_id: pl?.id || null, notes, active: status !== "inactive", archived_on: status === "inactive" ? today : null } });
    });
    return out;
  }
  async function preview() {
    const box = document.getElementById("im-preview");
    if (st.what === "attendance") return previewAttendance(box);
    const p = await plan(), active = p.students.filter(s => s.row.active).length, inactive = p.students.length - active;
    const usage = await loadUsage(), over = usage?.limit && usage.used + active > usage.limit;
    const kept = [...new Set(p.students.map(s => s.row.belt).filter(b => b && !belts.includes(b)))];
    box.innerHTML = `<div class="tiles"><div class="tile"><span>Students</span><b>${active}</b><small>active</small></div>
        <div class="tile"><span>Former members</span><b>${inactive}</b><small>${st.opts.inactive ? "archived" : "left out"}</small></div>
        <div class="tile"><span>Families</span><b>${p.families.size}</b><small>parents linked</small></div>
        <div class="tile"><span>Leads</span><b>${p.leads.length}</b><small>${st.opts.leads ? "to People › Leads" : "left out"}</small></div></div>
      ${p.updates.length ? `<div class="tile-note card"><p style="margin:0"><b>${p.updates.length}</b> student${p.updates.length === 1 ? "" : "s"} already in ${esc(APP)} will move to the belt in this file${p.updates.length <= 6 ? `: ${esc(p.updates.map(u => `${u.name} (${u.belt})`).join(", "))}` : ""}.</p></div>` : ""}
      ${p.dupes ? `<p class="note">${p.dupes} already in ${esc(APP)} (same name and birthday, or same email) ${p.updates.length ? "won't be added again" : "will be skipped"}.</p>` : ""}
      ${p.bad.length ? `<details class="card"><summary><strong>${p.bad.length} thing${p.bad.length > 1 ? "s" : ""} to check</strong></summary>${p.bad.slice(0, 50).map(x => `<p class="note">${esc(x)}</p>`).join("")}</details>` : ""}
      ${kept.length ? `<p class="note">Kept as written (not in your belt list): ${esc(kept.join(", "))}.</p>` : ""}
      ${over ? `<div class="card notice warnbox"><p>Your ${esc(planOf(usage.plan)?.name || "")} plan covers ${usage.limit} active students. You have ${usage.used}, and this adds ${active}. <a href="#/settings/subscription">Move up a plan</a> first, or untick some below.</p></div>` : ""}
      <div class="card"><div class="checks">
        <label><input type="checkbox" data-opt="inactive" ${st.opts.inactive ? "checked" : ""}>Bring former members across as archived (keeps their history; they don't count towards your plan)</label>
        <label><input type="checkbox" data-opt="leads" ${st.opts.leads ? "checked" : ""}>Add leads and visitors to People › Leads</label>
        <label><input type="checkbox" data-opt="access" ${st.opts.access ? "checked" : ""}>Give parents (and adult students) access to the members page</label>
        <label><input type="checkbox" data-opt="skipDupes" ${st.opts.skipDupes ? "checked" : ""}>Skip people already in ${esc(APP)}</label>
        ${st.opts.skipDupes && (st.map.belt !== undefined || st.allBelt) ? `<label><input type="checkbox" data-opt="updateBelts" ${st.opts.updateBelts ? "checked" : ""}>Already in ${esc(APP)}: update their belt to the one in this file</label>` : ""}</div></div>
      <p class="flabel">First few students</p><div class="card">${p.students.slice(0, 5).map(s => `<div class="hist"><span><strong>${esc(s.row.first_name)} ${esc(s.row.last_name)}</strong>
        <span class="sub muted">${[s.row.belt, s.row.dob ? "born " + fmtDate(s.row.dob) : "", s.fkey ? "family: " + p.families.get(s.fkey).name : "", s.row.active ? "" : "archived"].filter(Boolean).map(esc).join(" · ")}</span></span></div>`).join("")}</div>
      <button class="btn" id="im-go" ${p.students.length + p.leads.length + p.updates.length && !over ? "" : "disabled"}>${importLabel(p)}</button>`;
    box.querySelectorAll("[data-opt]").forEach(c => c.onchange = () => { st.opts[c.dataset.opt] = c.checked; preview(); });
    const go = document.getElementById("im-go"); if (go) go.onclick = guard(() => runImport(p));
  }
  function importLabel(p) {
    const parts = [];
    if (p.students.length || !p.updates.length) parts.push(`Import ${p.students.length} student${p.students.length === 1 ? "" : "s"}`);
    if (p.leads.length && st.opts.leads) parts.push(`${p.leads.length} lead${p.leads.length === 1 ? "" : "s"}`);
    if (p.updates.length) parts.push(`${parts.length ? "update" : "Update"} ${p.updates.length} belt${p.updates.length === 1 ? "" : "s"}`);
    return parts.length > 1 ? parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1] : parts[0];
  }
  async function applyBeltUpdates(list) {
    const groups = new Map();
    list.forEach(u => { const k = u.belt + "|" + u.stripes; groups.set(k, (groups.get(k) || []).concat(u.id)); });
    for (const [k, ids] of groups) { const [belt, stripes] = [k.slice(0, k.lastIndexOf("|")), +k.slice(k.lastIndexOf("|") + 1)];
      for (let i = 0; i < ids.length; i += 200) await q(sb.from("students").update({ belt, stripes }).in("id", ids.slice(i, i + 200))); }
  }
  async function runImport(p) {
    const batch = crypto.randomUUID(), go = document.getElementById("im-go");
    go.disabled = true; go.textContent = "Importing…";
    if (p.updates.length) await applyBeltUpdates(p.updates);
    if (!p.students.length && !(p.leads.length && st.opts.leads)) {
      v.innerHTML = `<h2>Belts updated ✅</h2><p class="stat">${p.updates.length} student${p.updates.length === 1 ? "" : "s"} moved to their belt from this file.</p>
        <div class="actions"><a class="btn" href="#/belt-check">Open Belt check</a><button type="button" class="btn ghost" id="im-again">Import another file</button></div>`;
      document.getElementById("im-again").onclick = () => { st.step = 0; st.headers = []; st.rows = []; st.allBelt = ""; st.beltMap = {}; st.beltSure = {}; draw(); };
      return;
    }
    const chunks = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
    const famIds = new Map(), famList = [...p.families.entries()];
    for (const part of chunks(famList, 200)) {
      const made = await q(sb.from("families").insert(part.map(([, f]) => ({ ...f, import_batch: batch }))).select("id"));
      part.forEach(([k], i) => famIds.set(k, made[i].id));
    }
    const ids = [];
    for (const part of chunks(p.students, 200)) {
      const made = await q(sb.from("students").insert(part.map(s => ({ ...s.row, family_id: s.fkey ? famIds.get(s.fkey) : null, import_batch: batch }))).select("id"));
      ids.push(...made.map(m => m.id));
    }
    if (p.leads.length && st.opts.leads) for (const part of chunks(p.leads, 200)) await q(sb.from("leads").insert(part.map(l => ({ ...l, import_batch: batch }))));
    let access = 0;
    if (st.opts.access) {
      const g = [...famList.filter(([, f]) => f.payer_email).map(([k, f]) => ({ email: f.payer_email, family_id: famIds.get(k) })),
        ...p.students.map((s, i) => !s.fkey && s.row.email && s.row.active ? { email: s.row.email, student_id: ids[i] } : null).filter(Boolean)]
        .filter(x => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x.email));
      for (const part of chunks(g, 200)) {
        const { error } = await sb.from("guardians").insert(part);
        if (!error) access += part.length;
        else for (const one of part) { const r = await sb.from("guardians").insert(one); if (!r.error) access++; }
      }
    }
    const active = p.students.filter(s => s.row.active).length;
    const summary = `${p.students.length} students (${active} active), ${famList.length} families${p.leads.length && st.opts.leads ? `, ${p.leads.length} leads` : ""}${p.updates.length ? `, ${p.updates.length} belts updated` : ""}`;
    try { localStorage.setItem("kc-import-" + school.id, JSON.stringify({ batch, at: new Date().toISOString(), summary })); } catch { /* ignore */ }
    const activeIds = ids.filter((id, i) => p.students[i].row.active);
    v.innerHTML = `<h2>Done! 🎉</h2><p class="stat">Imported ${esc(summary)}.${access ? ` ${access} parent login${access === 1 ? "" : "s"} set up.` : ""}</p>
      <div class="card"><h3 style="margin-top:0">Next steps</h3><ol class="next-steps">
        <li><b>Tell parents.</b> Email everyone how to see their child's progress and invoices in ${esc(APP)}.<br><button type="button" class="btn small" id="im-welcome" style="margin-top:8px">Email parents their login steps</button></li>
        <li><b>Bring attendance across</b> so grading readiness is right from day one. <button type="button" class="linkbtn" id="im-att">Import attendance history</button></li>
        <li><b>Check belts.</b> See everyone grouped by belt and move anyone on the wrong one in a few taps. <a href="#/belt-check">Open Belt check</a></li>
        <li><b>Check People</b> for anything that needs tidying. <a href="#/students">Open People</a></li>
        <li><b>Plans and billing:</b> give students their plans (People › Select › Set plan), then set up Payments.</li></ol>
        <p class="note">Something wrong? You can undo this whole import from Settings › Import for the next two weeks.</p></div>`;
    document.getElementById("im-welcome").onclick = () => messageSheet({ title: "Welcome email to parents", ids: activeIds,
      subject: `${school.name} has a new members app`, note: "One email per family. Parents sign in with the email address you have for them.",
      text: `Hi {first},\n\n${school.name} now uses ${APP} to run classes, gradings and payments.\n\nYou can see {student}'s belt progress, attendance, announcements and invoices online:\n1. Open ${appUrl()}\n2. Tap Parents and enter this email address\n3. We'll email you a code to sign in. No password needed.\n\nSee you on the mat!\n${school.name}` });
    document.getElementById("im-att").onclick = () => { st.what = "attendance"; st.step = 0; st.headers = []; st.rows = []; draw(); };
  }

  // ---- matching names that are spelled a little differently in another app ----
  const nameNorm = x => String(x || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/['’`.]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const lev = (a, b) => { if (a === b) return 0; if (!a.length) return b.length; if (!b.length) return a.length;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) { const cur = [i]; for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
    return prev[b.length]; };
  // How sure we are that a name in the file is this student: 3 = same name, 2 = close spelling, 0 = no.
  function nameScore(fileName, fileDob, s) {
    const a = nameNorm(fileName), b = nameNorm(`${s.first_name} ${s.last_name}`);
    if (!a || !b) return 0;
    if (fileDob && s.dob && fileDob !== s.dob) return 0;
    if (a === b || a.replace(/ /g, "") === b.replace(/ /g, "")) return 3;
    const ta = a.split(" "), tb = b.split(" "), fa = ta[0], la = ta[ta.length - 1], fb = tb[0], lb = tb[tb.length - 1];
    const sameDob = fileDob && s.dob && fileDob === s.dob;
    if (fa === fb && la === lb) return 3;                                              // middle names
    const nick = (x, y) => x.length >= 3 && y.length >= 3 && (x.startsWith(y) || y.startsWith(x));
    const lastClose = la === lb || a.endsWith(lb) || b.endsWith(la) || lev(la, lb) <= (Math.min(la.length, lb.length) >= 6 ? 2 : 1);
    const firstClose = fa === fb || nick(fa, fb) || lev(fa, fb) <= (Math.min(fa.length, fb.length) >= 6 ? 2 : 1);
    if (sameDob && (fa === fb || la === lb || (firstClose && lastClose))) return 3;
    if (firstClose && lastClose) return 2;
    const ca = a.replace(/ /g, ""), cb = b.replace(/ /g, "");
    if (lev(ca, cb) <= (Math.min(ca.length, cb.length) >= 10 ? 2 : 1)) return 2;
    return 0;
  }
  // Best student for a name in the file: { s, how } or null. Ties go to the fuller record (email, family).
  function bestStudent(fileName, fileDob, students) {
    let top = 0, hits = [];
    for (const s of students) { const sc = nameScore(fileName, fileDob, s); if (sc > top) { top = sc; hits = [s]; } else if (sc && sc === top) hits.push(s); }
    if (!top) return null;
    if (hits.length > 1) { const act = hits.filter(s => s.active !== false); if (act.length >= 1) hits = act; }
    if (hits.length > 1) { const rich = hits.filter(s => s.email || s.family_id); if (rich.length === 1) hits = rich; else return { amb: hits }; }
    return { s: hits[0], how: nameNorm(fileName) === nameNorm(`${hits[0].first_name} ${hits[0].last_name}`) ? "same" : "close" };
  }
  const suggest = (fileName, students) => students.map(s => [s, lev(nameNorm(fileName).replace(/ /g, ""), nameNorm(`${s.first_name} ${s.last_name}`).replace(/ /g, ""))])
    .sort((x, y) => x[1] - y[1]).slice(0, 6).map(x => x[0]);

  // ---- attendance history (plus, from Gymdesk-style files, each person's current rank and birthday) ----
  async function planAttendance() {
    const students = await fetchAll(() => sb.from("students").select("id,first_name,last_name,email,dob,belt,stripes,family_id,active").order("id"));
    const classes = await q(sb.from("classes").select("id,name,weekday"));
    const low = x => String(x || "").toLowerCase().replace(/\s+/g, " ").trim();
    const fuzzy = new Map();   // name|dob in the file -> result, worked out once per person
    const byEmail = new Map(), byName = new Map(), byNameDob = new Map(), byId = new Map(students.map(s => [s.id, s]));
    const better = (oldId, s) => { const o = byId.get(oldId); return !o || (!o.active && s.active); };
    const group = new Map();
    students.forEach(s => { if (s.email && (!byEmail.has(s.email.toLowerCase()) || better(byEmail.get(s.email.toLowerCase()), s))) byEmail.set(s.email.toLowerCase(), s.id);
      const n = low(`${s.first_name} ${s.last_name}`); group.set(n, [...(group.get(n) || []), s]);
      if (s.dob && (!byNameDob.has(n + "|" + s.dob) || better(byNameDob.get(n + "|" + s.dob), s))) byNameDob.set(n + "|" + s.dob, s.id); });
    // Same name twice: use the active one if exactly one is active; otherwise ask.
    group.forEach((g, n) => { const act = g.filter(s => s.active); byName.set(n, g.length === 1 ? g[0].id : act.length === 1 ? act[0].id : null); });
    const rows = [], people = new Map(), badDates = [], classNames = new Map();
    st.rows.forEach((r, i) => {
      const date = parseDateAny(val(r, "date"), st.order);
      if (!date) { badDates.push(i + 2); return; }
      const { first, last } = nameOf(r), n = low(`${first} ${last}`), em = val(r, "email").toLowerCase();
      const dob = st.map.dob !== undefined ? parseDateAny(val(r, "dob"), st.order) : null;
      let sid = (em && byEmail.get(em)) || (dob && byNameDob.get(n + "|" + dob)) || byName.get(n) || null, how = sid ? "same" : "";
      if (!sid && !n) return;
      if (!sid) {
        const fk = n + "|" + (dob || "");
        if (!fuzzy.has(fk)) fuzzy.set(fk, bestStudent(`${first} ${last}`, dob, students));
        const m = fuzzy.get(fk);
        if (m?.s) { sid = m.s.id; how = m.how; }
      }
      const pk = sid || `new|${n}|${dob || ""}`;
      let p = people.get(pk);
      if (!p) people.set(pk, p = { pk, sid, how, fileName: `${first} ${last}`.trim(), first, last, dob, rank: "", rankDate: "", firstDate: date, lastDate: date, n: 0 });
      p.n++; if (date < p.firstDate) p.firstDate = date; if (date > p.lastDate) p.lastDate = date;
      const rk = cleanRank(val(r, "belt")); if (rk && date >= p.rankDate) { p.rank = rk; p.rankDate = date; }
      const raw = String(val(r, "class") || "").replace(/\s+/g, " ").trim(), ck = raw.toLowerCase();
      if (ck && !classNames.has(ck)) classNames.set(ck, raw);
      rows.push({ pk, class_date: date, cname: ck ? classNames.get(ck) : "Past classes (imported)" });
    });
    const list = [...people.values()];
    const beltFor = p => { if (!p.rank) return null; const m = st.beltMap[p.rank] || "__keep"; return m === "__none" ? null : m === "__keep" ? p.rank.slice(0, 60) : m; };
    const updates = list.filter(p => p.sid && p.rank).map(p => ({ p, s: byId.get(p.sid), belt: beltFor(p) }))
      .filter(x => x.belt && belts.includes(x.belt) && x.s && x.s.belt !== x.belt).map(x => ({ id: x.p.sid, belt: x.belt, stripes: 0, name: `${x.s.first_name} ${x.s.last_name}`.trim(), from: x.s.belt }));
    const fresh = list.filter(p => !p.sid);
    const close = list.filter(p => p.sid && p.how === "close").map(p => ({ p, s: byId.get(p.sid) }));
    fresh.forEach(p => { p.sugg = suggest(p.fileName, students); });
    return { rows, people: list, fresh, close, students, byId, updates, badDates, classNames: [...new Set([...classNames.values(), ...(rows.some(r => r.cname === "Past classes (imported)") ? ["Past classes (imported)"] : [])])], classes, beltFor };
  }
  async function previewAttendance(box) {
    const p = await planAttendance();
    if (st.opts.attAdd === undefined) st.opts.attAdd = true;
    if (st.opts.attBelts === undefined) st.opts.attBelts = true;
    st.pick = st.pick || {};
    // Your choices win: a close match can be changed, and an unmatched name can be pointed at the right student.
    const pickOf = x => st.pick[x.pk] ?? (x.sid ? x.sid : st.opts.attAdd ? "__new" : "__skip");
    p.people.forEach(x => { const c = pickOf(x); x.target = c; });
    const sidFor = pk => { const x = p.people.find(y => y.pk === pk); return x && x.target !== "__new" && x.target !== "__skip" ? x.target : null; };
    const take = r => { const t = p.people.find(y => y.pk === r.pk)?.target; return t && t !== "__skip"; };
    p.fresh = p.people.filter(x => x.target === "__new");
    const nm = s => `${s.first_name} ${s.last_name}`.trim();
    const pickRow = (x, opts) => `<div class="map-row im-pick"><label><b>${esc(x.fileName)}</b>${x.dob ? ` <span class="muted">· born ${esc(fmtDate(x.dob))}</span>` : ""} <span class="muted">· ${x.n} check-in${x.n === 1 ? "" : "s"}</span>
      <select data-pick="${esc(x.pk)}">${opts.map(s => opt(s.id, `${nm(s)}${s.dob ? ` (born ${fmtDate(s.dob)})` : ""}${s.active === false ? " · archived" : ""}`, x.target)).join("")}
        ${opt("__new", "Add as a new student", x.target)}${opt("__skip", "Skip their check-ins", x.target)}</select></label></div>`;
    const closeList = p.close.filter(c => c.s), unmatched = p.people.filter(x => !x.sid);
    const nameCards = `${closeList.length ? `<details class="card"><summary><strong>${closeList.length} matched by a close spelling</strong> <span class="muted">· tap to check</span></summary>
        <p class="note" style="margin-top:6px">Names spelled a little differently in the file (a hyphen, a middle name, a short name, a typo). Change any that are wrong.</p>
        ${closeList.map(c => pickRow(c.p, [c.s, ...suggest(c.p.fileName, p.students).filter(s => s.id !== c.s.id).slice(0, 5)])).join("")}</details>` : ""}
      ${unmatched.length ? `<div class="card"><p class="flabel" style="margin-top:0">${unmatched.length} name${unmatched.length === 1 ? "" : "s"} we couldn't match</p>
        <p class="note" style="margin-top:0">Pick who each one is, or add them as a new student.</p>${unmatched.map(x => pickRow(x, x.sugg || [])).join("")}</div>` : ""}`;
    const recs = p.rows.filter(take), dates = recs.map(r => r.class_date).sort();
    const newClasses = [...new Set(recs.map(r => r.cname))].filter(n => !p.classes.some(c => c.name.toLowerCase() === n.toLowerCase()));
    const allUps = p.people.filter(x => x.rank && p.byId.has(x.target)).map(x => ({ s: p.byId.get(x.target), belt: p.beltFor(x) }))
      .filter(u => u.belt && belts.includes(u.belt) && u.s.belt !== u.belt).map(u => ({ id: u.s.id, belt: u.belt, stripes: 0, name: nm(u.s), from: u.s.belt }));
    const ups = st.opts.attBelts ? allUps : [];
    const recent = p.fresh.filter(x => daysAgo(x.lastDate) <= 90).length;
    const matchedN = p.people.filter(x => x.target !== "__new" && x.target !== "__skip").length;
    box.innerHTML = `<div class="tiles"><div class="tile"><span>Classes attended</span><b>${recs.length}</b><small>${dates.length ? fmtDate(dates[0]) + " to " + fmtDate(dates[dates.length - 1]) : ""}</small></div>
        <div class="tile"><span>Students</span><b>${matchedN}</b><small>matched in ${esc(APP)}${closeList.length ? `, ${closeList.length} by close spelling` : ""}</small></div>
        ${p.fresh.length ? `<div class="tile"><span>Not in ${esc(APP)} yet</span><b>${p.fresh.length}</b><small>${recent} trained in the last 3 months</small></div>` : ""}
        ${allUps.length ? `<div class="tile"><span>Belts to update</span><b>${allUps.length}</b><small>from their latest rank</small></div>` : ""}</div>
      <div class="card"><div class="checks">
        ${p.fresh.length ? `<label><input type="checkbox" data-opt="attAdd" ${st.opts.attAdd ? "checked" : ""}>Add the ${p.fresh.length} ${p.fresh.length === 1 ? "person" : "people"} who aren't in ${esc(APP)} yet, with their name${st.map.dob !== undefined ? ", birthday" : ""}${attBelts() ? " and belt" : ""} from this file</label>
          <p class="note" style="margin:0 0 6px 30px">Anyone who hasn't trained in the last 3 months is added as archived, so they don't count as active.</p>` : ""}
        ${allUps.length ? `<label><input type="checkbox" data-opt="attBelts" ${st.opts.attBelts ? "checked" : ""}>Update ${allUps.length} student${allUps.length === 1 ? "'s" : "s'"} belt to their rank in this file</label>
          ${allUps.length <= 8 ? `<p class="note" style="margin:0 0 6px 30px">${esc(allUps.map(u => `${u.name}: ${u.from || "no belt"} → ${u.belt}`).join(" · "))}</p>` : ""}` : ""}
        ${!p.fresh.length && !allUps.length ? `<p class="note" style="margin:0">Everyone in this file is matched to a student in ${esc(APP)}${attBelts() ? " and on the right belt" : ""}.</p>` : ""}
      </div></div>
      ${nameCards}
      ${p.badDates.length ? `<p class="note">${p.badDates.length} row${p.badDates.length > 1 ? "s" : ""} had no date we could read.</p>` : ""}
      ${newClasses.length ? `<p class="note">Past classes will be added as archived classes (they won't show on your timetable): ${esc(newClasses.slice(0, 10).join(", "))}${newClasses.length > 10 ? "…" : ""}</p>` : ""}
      <button class="btn" id="im-go" ${recs.length || ups.length ? "" : "disabled"}>${esc([recs.length ? `Import ${recs.length} attendance record${recs.length === 1 ? "" : "s"}` : "", st.opts.attAdd && p.fresh.length ? `add ${p.fresh.length} student${p.fresh.length === 1 ? "" : "s"}` : "", ups.length ? `update ${ups.length} belt${ups.length === 1 ? "" : "s"}` : ""].filter(Boolean).join(", ").replace(/^./, c => c.toUpperCase()).replace(/, ([^,]*)$/, " and $1"))}</button>`;
    box.querySelectorAll("[data-opt]").forEach(c => c.onchange = () => { st.opts[c.dataset.opt] = c.checked; if (c.dataset.opt === "attAdd") st.pick = {}; previewAttendance(box); });
    box.querySelectorAll("[data-pick]").forEach(c => c.onchange = () => { st.pick[c.dataset.pick] = c.value; previewAttendance(box); });
    const go = document.getElementById("im-go");
    if (go) go.onclick = guard(async () => {
      go.disabled = true; go.textContent = "Importing…";
      const batch = crypto.randomUUID(), today = todayIso(), sidOf = new Map(p.people.map(x => [x.pk, sidFor(x.pk)]).filter(x => x[1]));
      let added = 0;
      if (p.fresh.length) {
        for (let i = 0; i < p.fresh.length; i += 200) {
          const part = p.fresh.slice(i, i + 200);
          const made = await q(sb.from("students").insert(part.map(x => { const active = daysAgo(x.lastDate) <= 90;
            return { first_name: x.first || x.last || "Student", last_name: x.first ? x.last : "", dob: x.dob, joined: x.firstDate, belt: p.beltFor(x) || belts[0] || null, stripes: 0,
              active, archived_on: active ? null : x.lastDate || today, import_batch: batch }; })).select("id"));
          made.forEach((m, k) => sidOf.set(part[k].pk, m.id)); added += made.length;
        }
      }
      if (ups.length) await applyBeltUpdates(ups);
      const classId = new Map(p.classes.map(c => [c.name.toLowerCase(), c.id]));
      for (const n of newClasses) {
        const first = recs.find(r => r.cname === n)?.class_date || today;
        const c = await q(sb.from("classes").insert({ name: n.slice(0, 100), weekday: new Date(first + "T00:00:00").getDay(), start_time: "00:00", active: false, import_batch: batch }).select("id").single());
        classId.set(n.toLowerCase(), c.id);
      }
      const att = recs.filter(r => sidOf.has(r.pk)).map(r => ({ student_id: sidOf.get(r.pk), class_id: classId.get(r.cname.toLowerCase()), class_date: r.class_date, import_batch: batch }));
      for (let i = 0; i < att.length; i += 500)
        await q(sb.from("attendance").upsert(att.slice(i, i + 500), { onConflict: "student_id,class_id,class_date", ignoreDuplicates: true }));
      const summary = [`${att.length} attendance records`, added ? `${added} students` : "", ups.length ? `${ups.length} belts updated` : ""].filter(Boolean).join(", ");
      try { localStorage.setItem("kc-import-" + school.id, JSON.stringify({ batch, at: new Date().toISOString(), summary })); } catch { /* ignore */ }
      v.innerHTML = `<h2>Attendance imported 🎉</h2><p class="stat">${att.length} classes added to students' history${added ? `, ${added} students added` : ""}${ups.length ? `, ${ups.length} belts updated` : ""}. Grading readiness and milestones now include them.</p>
        <div class="actions"><a class="btn" href="#/belt-check">Check belts</a><a class="btn ghost" href="#/grading">See grading readiness</a><a class="btn ghost" href="#/settings">Back to Settings</a></div>`;
    });
  }

  draw();
  v.addEventListener("change", guard(async e => {
    const t = e.target;
    if (t.id === "im-what") { st.what = t.value; draw(); }
    if (t.id === "im-app") { st.app = t.value; draw(); }
    if (t.id === "im-file" && t.files[0]) { try { await loadFile(t.files[0]); } catch (err) { toast(err.message, true); t.value = ""; } }
    if (t.dataset.map) { const k = t.dataset.map; st.map[k] = t.multiple ? [...t.selectedOptions].map(o => +o.value) : t.value === "" ? undefined : +t.value; draw(); }
    if (t.id === "im-order") st.order = t.value;
    if (t.dataset.belt) { st.beltMap[t.dataset.belt] = t.value; draw(); }
    if (t.id === "im-allbelt") { st.allBelt = t.value; if (t.value) st.opts.updateBelts = true; }
    if (t.id === "im-allst") st.allStripes = Number(t.value) || 0;
  }));
  v.addEventListener("click", guard(async e => {
    const t = e.target;
    if (t.id === "im-use-tpl") {
      const a = document.getElementById("im-art-sel"), y = document.getElementById("im-sys-sel");
      if (!a.value || !y.value) { toast("Choose your martial art and style first", true); return; }
      await useNewRanks(await saveStyleRanks(school.id, ctx.school.ranks, a.value, y.value));
    }
    if (t.id === "im-use-file") {
      const raw = [...new Set(st.rows.map(r => cleanRank(val(r, "belt"))).filter(Boolean))];
      await useNewRanks(await saveRankList(school.id, ctx.school.ranks, ranksFromNames(raw)));
    }
    if (t.id === "im-paste-go") { try { useRows(parseCsv(document.getElementById("im-paste").value)); } catch (err) { toast(err.message, true); } }
    if (t.id === "im-back") { st.step--; draw(); }
    if (t.id === "im-next") {
      if (st.step === 1) {
        const f = fields(), need = st.what === "members" ? ["first_name", "full_name"] : ["date"];
        if (!need.some(k => st.map[k] !== undefined && st.map[k] !== "")) { toast(st.what === "members" ? "Choose which column has the student's name" : "Choose which column has the date", true); return; }
        if (st.what === "attendance" && !["full_name", "first_name", "email"].some(k => st.map[k] !== undefined)) { toast("Choose a column with the student's name or email", true); return; }
        void f; st.step = st.what === "members" ? 2 : 2;
      } else st.step++;
      draw();
    }
    if (t.id === "im-undo") {
      if (!confirm(`Undo the import from ${fmtDate(last.at)} (${last.summary})? Everything it added is deleted, including anything you've recorded for those students since.`)) return;
      const b = last.batch;
      await q(sb.from("attendance").delete().eq("import_batch", b));
      await q(sb.from("leads").delete().eq("import_batch", b));
      await q(sb.from("students").delete().eq("import_batch", b));
      await q(sb.from("families").delete().eq("import_batch", b));
      await q(sb.from("classes").delete().eq("import_batch", b));
      try { localStorage.removeItem("kc-import-" + school.id); } catch { /* ignore */ }
      toast("Import undone"); route();
    }
  }));
}
// An email asking for free setup, with what to send.
function freeSetupMail() {
  const s = ctx?.school?.name || "";
  return mailHref(SUPPORT, `Free setup${s ? " for " + s : ""}`, ["Hi,", "", `I'd like free setup for ${s || "my dojo"} on ${APP}.`, "",
    "We're moving from: (which app?)", "Roughly how many students: ", "", "I'll send our member export (and attendance history if we have it).", "",
    "Thanks,"].join("\r\n"));
}

/* ---------- syllabus: what students need to know for each belt ---------- */
async function viewSyllabus(beltArg) {
  const v = loading(), belts = allBelts();
  const [items, skills, students, libFiles] = await Promise.all([
    q(sb.from("syllabus_items").select("*").order("sort").order("created_at")),
    fetchAll(() => sb.from("student_skills").select("student_id,item_id").order("student_id").order("item_id")),
    fetchAll(() => sb.from("students").select("id,first_name,last_name,belt,stripes,dob,rank_system").eq("active", true).order("first_name").order("id")),
    q(sb.from("files").select("*").eq("kind", "library").not("belt", "is", null))
  ]);
  let belt = decodeURIComponent(beltArg || "");
  if (!belts.includes(belt)) belt = belts[1] || belts[0] || "";
  const mine = items.filter(i => i.belt === belt);
  const working = students.filter(s => nextRank(s) === belt);
  const passed = id => skills.filter(k => k.item_id === id && working.some(s => s.id === k.student_id)).length;
  const groups = [...new Set(mine.map(i => i.category))];
  const count = b => items.filter(i => i.belt === b).length;

  v.innerHTML = `${trainNav("syllabus")}
    ${head("h2", "Syllabus", "syllabus", "What a student must know before grading to each belt. Tick items off as they pass them.")}
    <label>Belt<select id="sy-belt">${belts.map(b => opt(b, `To ${b}${count(b) ? ` (${count(b)} item${count(b) > 1 ? "s" : ""})` : ""}`, belt)).join("")}</select></label>
    <p class="stat"><b>${working.length}</b> student${working.length === 1 ? " is" : "s are"} working towards ${esc(belt)}.</p>
    ${mine.length ? groups.map(g => `<div class="card"><h3 style="margin-top:0">${esc(g || "General")}</h3>
        ${mine.filter(i => i.category === g).map(i => `<button type="button" class="row sy-item" data-item="${i.id}"><span><strong>${esc(i.name)}</strong>
          <span class="sub">${working.length ? `${passed(i.id)} of ${working.length} passed` : "Nobody working towards this belt yet"}</span></span><span aria-hidden="true">›</span></button>`).join("")}</div>`).join("")
      : `<div class="empty"><h2>No items for ${esc(belt)} yet</h2><p>Add the forms, techniques and terms students need for this grading.</p></div>`}
    <div class="card"><h3 style="margin-top:0">Files and videos for ${esc(belt)}</h3>
      ${libFiles.filter(f => f.belt === belt).map(f => fileRow(f)).join("") || `<p class="muted">None yet. Parents see these next to the syllabus.</p>`}
      <a class="btn ghost small" href="#/library/${encodeURIComponent(belt)}" style="margin-top:10px">Add in the Library</a></div>
    <details class="card" ${mine.length ? "" : "open"}><summary><strong>+ Add items</strong></summary>
      <form id="sy-add" style="margin-top:12px"><label>One per line. Start with a category and a colon to group them.
        <textarea name="lines" rows="6" placeholder="Forms: First form&#10;Techniques: Front kick, rear cross&#10;Sparring: Light contact, 2 x 1 minute&#10;Terminology: Count to ten in Japanese"></textarea></label>
        <button class="btn small" type="submit">Add to ${esc(belt)}</button></form></details>`;

  document.getElementById("sy-belt").onchange = e => { location.hash = "#/syllabus/" + encodeURIComponent(e.target.value); };
  document.getElementById("sy-add").onsubmit = guard(async e => {
    e.preventDefault();
    let sort = Math.max(0, ...mine.map(i => i.sort));
    const rows = e.target.lines.value.split("\n").map(l => l.trim()).filter(Boolean).map(l => {
      const m = l.match(/^([^:]{1,40}):\s*(.+)$/);
      return { belt, category: m ? m[1].trim() : "", name: (m ? m[2] : l).slice(0, 200), sort: ++sort };
    });
    if (!rows.length) { toast("Type at least one item", true); return; }
    await q(sb.from("syllabus_items").insert(rows));
    toast(`${rows.length} item${rows.length > 1 ? "s" : ""} added`); route();
  });
  v.onclick = guard(async e => {
    const of = e.target.closest("[data-open]"); if (of) return openFile(libFiles.find(f => f.id === of.dataset.open));
    const b = e.target.closest("[data-item]"); if (!b) return;
    const it = mine.find(i => i.id === b.dataset.item), siblings = mine.filter(i => i.category === it.category);
    const has = new Set(skills.filter(k => k.item_id === it.id).map(k => k.student_id));
    const f = sheet(it.name, `<div class="grid2"><label>Category<input name="category" maxlength="40" value="${esc(it.category)}"></label><label>Item<input name="name" required maxlength="200" value="${esc(it.name)}"></label></div>
      <p class="flabel">Who has passed this (students working towards ${esc(belt)})</p>
      ${working.length ? `<p class="stat"><button type="button" class="linkbtn" id="sy-all">Tick everyone</button></p><div class="checks">${working.map(s => `<label><input type="checkbox" name="sid" value="${s.id}" ${has.has(s.id) ? "checked" : ""}>${esc(fullName(s))} <span class="muted">${esc(beltText(s))}</span></label>`).join("")}</div>` : `<p class="muted">Nobody is on the belt before ${esc(belt)} right now.</p>`}
      <div class="actions" style="margin-top:12px"><button type="button" class="btn ghost small" data-mv="-1" ${siblings[0] === it ? "disabled" : ""}>Move up</button><button type="button" class="btn ghost small" data-mv="1" ${siblings[siblings.length - 1] === it ? "disabled" : ""}>Move down</button><button type="button" class="btn danger small" id="sy-del">Delete item</button></div>`, async f => {
      await q(sb.from("syllabus_items").update({ category: f.category.value.trim(), name: f.name.value.trim() }).eq("id", it.id));
      const now = new Set([...f.querySelectorAll("[name=sid]:checked")].map(x => x.value));
      const add = [...now].filter(x => !has.has(x)), del = [...has].filter(x => !now.has(x) && working.some(s => s.id === x));
      if (add.length) await q(sb.from("student_skills").upsert(add.map(sid => ({ student_id: sid, item_id: it.id })), { onConflict: "student_id,item_id", ignoreDuplicates: true }));
      if (del.length) await q(sb.from("student_skills").delete().eq("item_id", it.id).in("student_id", del));
      toast("Saved"); route();
    }, "Save");
    const all = f.querySelector("#sy-all");
    if (all) all.onclick = () => f.querySelectorAll("[name=sid]").forEach(c => { c.checked = true; });
    f.querySelector("#sy-del").onclick = guard(async () => {
      if (!confirm(`Delete "${it.name}"? Students' ticks for it are removed too.`)) return;
      await q(sb.from("syllabus_items").delete().eq("id", it.id)); toast("Item deleted"); route();
    });
    f.querySelectorAll("[data-mv]").forEach(m => m.onclick = guard(async () => {
      const i = siblings.indexOf(it), other = siblings[i + Number(m.dataset.mv)]; if (!other) return;
      await q(sb.from("syllabus_items").update({ sort: other.sort }).eq("id", it.id));
      await q(sb.from("syllabus_items").update({ sort: it.sort === other.sort ? it.sort + Number(m.dataset.mv) : it.sort }).eq("id", other.id));
      route();
    }));
  });
}

/* ---------- grading days ---------- */
async function viewGradingDays() {
  const v = loading();
  const [events, entries] = await Promise.all([
    q(sb.from("grading_events").select("*").order("held_on", { ascending: false })),
    fetchAll(() => sb.from("grading_entries").select("event_id,result").order("event_id"))
  ]);
  const today = todayIso();
  const upcoming = events.filter(e => e.held_on >= today || e.status === "planned").reverse(), past = events.filter(e => !upcoming.includes(e));
  const row = e => { const en = entries.filter(x => x.event_id === e.id), pass = en.filter(x => x.result === "pass").length;
    return `<a class="row" href="#/grading-day/${e.id}"><span><strong>${esc(e.name)}</strong> ${e.status === "done" ? '<span class="tag ok">Results saved</span>' : ""}
      <span class="sub">${fmtDate(e.held_on)}${e.starts_at ? " · " + fmtTime(e.starts_at) : ""}${e.location ? " · " + esc(e.location) : ""}</span>
      <span class="sub">${en.length} student${en.length === 1 ? "" : "s"}${e.status === "done" ? `, ${pass} passed` : ""}</span></span><span aria-hidden="true">›</span></a>`; };
  v.innerHTML = `${trainNav("gradings")}
    ${head("h2", "Grading days", "gradingdays", "Invite students, take fees, record results and print certificates for a grading.")}
    <button class="btn" id="gd-new" style="margin-bottom:14px">New grading day</button>
    ${upcoming.length ? `<h3>Coming up</h3><div class="list">${upcoming.map(row).join("")}</div>` : ""}
    ${past.length ? `<h3>Past</h3><div class="list">${past.map(row).join("")}</div>` : ""}
    ${events.length ? "" : `<div class="empty"><h2>No grading days yet</h2><p>Create one to invite students who are ready.</p></div>`}`;
  document.getElementById("gd-new").onclick = () => gradingEventSheet();
}
function gradingEventSheet(ev = null) {
  return sheet(ev ? "Edit grading day" : "New grading day", `
    <label>Name<input name="name" required maxlength="80" value="${esc(ev?.name || "Grading")}"></label>
    <div class="grid2"><label>Date<input type="date" name="held_on" required value="${esc(ev?.held_on || addDays(todayIso(), 21))}"></label><label>Start time<input type="time" name="starts_at" value="${esc((ev?.starts_at || "").slice(0, 5))}"></label></div>
    <label>Where<input name="location" maxlength="120" value="${esc(ev?.location)}" placeholder="e.g. Main dojo"></label>
    ${isOwner() ? `<label>Grading fee per student (optional)<input type="number" name="fee" min="0" step="0.01" value="${ev ? ev.fee ?? "" : ctx.school.grading_fee ?? ""}"></label>` : ""}
    <label>Signed by (printed on certificates)<input name="signer" maxlength="80" value="${esc(ev?.signer || "")}" placeholder="e.g. ${egInstructor()}"></label>
    <label>Notes for students (optional)<textarea name="notes" rows="3" maxlength="1000" placeholder="e.g. Arrive 15 minutes early in a clean gi.">${esc(ev?.notes)}</textarea></label>`, async f => {
    const rec = { name: f.name.value.trim(), held_on: f.held_on.value, starts_at: nullIfEmpty(f.starts_at.value), location: nullIfEmpty(f.location.value),
      signer: nullIfEmpty(f.signer.value), notes: nullIfEmpty(f.notes.value), ...(f.fee ? { fee: f.fee.value === "" ? null : Number(f.fee.value) } : {}) };
    if (ev) { await q(sb.from("grading_events").update(rec).eq("id", ev.id)); toast("Saved"); route(); }
    else { const row = await q(sb.from("grading_events").insert(rec).select("id").single()); location.hash = "#/grading-day/" + row.id; }
  }, ev ? "Save" : "Create");
}
async function viewGradingDay(id) {
  const v = loading(), belts = allBelts(), school = ctx.school.name;
  const [ev, entries] = await Promise.all([
    q(sb.from("grading_events").select("*").eq("id", id).maybeSingle()),
    q(sb.from("grading_entries").select("*, students(id,first_name,last_name,belt,stripes,family_id,dob,rank_system)").eq("event_id", id).order("created_at"))
  ]);
  if (!ev) { v.innerHTML = `<div class="empty"><h2>Grading day not found</h2><a class="btn" href="#/gradings">Back</a></div>`; return; }
  entries.sort((a, b) => fullName(a.students).localeCompare(fullName(b.students)));
  const n = k => entries.filter(e => e.result === k).length;
  const toPay = entries.filter(e => !e.invoice_id && e.result !== "absent"), toSave = entries.filter(e => e.result === "pass" && !e.grading_id);
  const RES = [["invited", "Grading"], ["pass", "Pass"], ["fail", "Not yet"], ["absent", "Absent"]];
  v.innerHTML = `<a class="link" href="#/gradings" style="margin-top:0">‹ Grading days</a>
    <h2 style="margin-bottom:2px">${esc(ev.name)}</h2>
    <p class="stat">${fmtDate(ev.held_on)}${ev.starts_at ? " · " + fmtTime(ev.starts_at) : ""}${ev.location ? " · " + esc(ev.location) : ""}${ev.fee ? " · fee " + money(ev.fee) : ""} <button type="button" class="linkbtn" id="gd-edit">Edit</button></p>
    <div class="card">${head("h3", `1. Who's grading <span class="pill">${entries.length}</span>`, "gradingdays", "Ready students are ticked for you when you add people.")}
      ${entries.map(e => `<div class="gd-row" data-entry="${e.id}"><div class="inv-top"><a href="#/student/${e.student_id}"><strong>${esc(fullName(e.students))}</strong></a>
          ${e.grading_id ? '<span class="tag ok">Belt updated</span>' : `<button type="button" class="btn ghost small" data-rm="${e.id}" aria-label="Remove ${esc(e.students.first_name)}">Remove</button>`}</div>
        <div class="grid2 gd-belt"><label>From<input value="${esc((e.from_belt || "No belt") + (e.from_stripes ? ` (${e.from_stripes})` : ""))}" disabled></label>
          <label>To<select data-to="${e.id}" ${e.grading_id ? "disabled" : ""}>${[...new Set([e.to_belt, ...(e.students ? beltsFor(e.students) : belts)].filter(Boolean))].map(b => opt(b, rankLabel(b, e.students), e.to_belt)).join("")}</select></label></div>
        <div class="seg small-seg" role="group" aria-label="Result for ${esc(e.students.first_name)}">${RES.map(([k, l]) => `<button type="button" data-res="${k}" class="${e.result === k ? "on" : ""}" ${e.grading_id && k !== "pass" ? "disabled" : ""}>${l}</button>`).join("")}</div>
        <p class="sub">${e.invited_at ? "Invited " + fmtDate(e.invited_at) : "Not invited yet"}${e.invoice_id ? " · fee invoiced" : ""}</p></div>`).join("") || `<p class="muted">Nobody added yet.</p>`}
      <button type="button" class="btn small" id="gd-add" style="margin-top:12px">Add students</button></div>
    ${entries.length ? `<div class="card"><h3 style="margin-top:0">2. Invite${isOwner() && ev.fee ? " and invoice" : ""}</h3>
      ${desc("Email everyone the date and details. Parents can reply to you.")}
      <div class="actions"><button type="button" class="btn ghost small" id="gd-invite">Email invitations (${entries.length})</button>
      ${isOwner() && ev.fee ? `<button type="button" class="btn ghost small" id="gd-bill" ${toPay.length ? "" : "disabled"}>${toPay.length ? `Invoice fee to ${toPay.length}` : "Fees invoiced"}</button>` : ""}</div></div>
    <div class="card"><h3 style="margin-top:0">3. Results</h3>
      ${desc(`Mark each student above, then save. Passing students move to their new belt. <b>${n("pass")}</b> pass, <b>${n("fail")}</b> not yet, <b>${n("absent")}</b> absent, <b>${n("invited")}</b> still to mark.`)}
      <button type="button" class="btn small" id="gd-save" ${toSave.length ? "" : "disabled"}>${toSave.length ? `Save results and update ${toSave.length} belt${toSave.length > 1 ? "s" : ""}` : "Results saved"}</button></div>
    <div class="card">${head("h3", "4. Certificates", "certificates", "One landscape A4 page for each student who passed.")}
      <a class="btn ghost small ${n("pass") ? "" : "disabled"}" href="#/certificate/event/${ev.id}" ${n("pass") ? "" : 'aria-disabled="true" tabindex="-1"'}>Print certificates (${n("pass")})</a>
      ${n("pass") ? `<button type="button" class="btn ghost small" id="gd-post">📣 Post results</button>` : ""}</div>` : ""}
    <h3>Manage</h3><button class="btn danger" id="gd-del">Delete grading day</button>`;

  document.getElementById("gd-edit").onclick = () => gradingEventSheet(ev);
  v.addEventListener("change", guard(async e => {
    const t = e.target.closest("[data-to]"); if (!t) return;
    await q(sb.from("grading_entries").update({ to_belt: t.value, to_stripes: 0 }).eq("id", t.dataset.to)); toast("Saved");
  }));
  v.addEventListener("click", guard(async e => {
    const r = e.target.closest("[data-res]");
    if (r) { const id2 = r.closest("[data-entry]").dataset.entry; await q(sb.from("grading_entries").update({ result: r.dataset.res }).eq("id", id2)); return route(); }
    const rm = e.target.closest("[data-rm]");
    if (rm) { await q(sb.from("grading_entries").delete().eq("id", rm.dataset.rm)); return route(); }
  }));
  document.getElementById("gd-add").onclick = guard(async () => {
    const [students, stats] = await Promise.all([
      fetchAll(() => sb.from("students").select("id,first_name,last_name,belt,stripes,joined,dob,rank_system").eq("active", true).order("first_name").order("id")),
      loadStats()]);
    const syl = await loadSyllabusProgress(students);
    const inIt = new Set(entries.map(e => e.student_id));
    const opts = students.filter(s => !inIt.has(s.id)).map(s => ({ s, g: gradingProgress(s, stats.get(s.id), ctx.school, syl.get(s.id)) }))
      .sort((a, b) => (b.g.ready - a.g.ready) || fullName(a.s).localeCompare(fullName(b.s)));
    const f = sheet("Add students", opts.length ? `<p class="stat"><button type="button" class="linkbtn" id="gd-allr">Tick everyone</button></p>
      <div class="checks">${opts.map(({ s, g }) => `<label><input type="checkbox" name="sid" value="${s.id}" ${g.ready ? "checked" : ""}>${esc(fullName(s))}
        <span class="muted">${esc(beltText(s))}${nextRank(s) ? " → " + esc(nextRank(s)) : ""}</span>${g.ready ? ' <span class="tag ok">Ready</span>' : ""}</label>`).join("")}</div>`
      : `<p class="muted">Everyone is already added.</p>`, async f => {
      const ids = [...f.querySelectorAll("[name=sid]:checked")].map(x => x.value);
      if (!ids.length) { toast("Tick at least one student", true); return false; }
      await q(sb.from("grading_entries").insert(ids.map(sid => { const s = students.find(x => x.id === sid);
        return { event_id: ev.id, student_id: sid, from_belt: s.belt, from_stripes: s.stripes || 0, to_belt: nextRank(s) || s.belt || beltsFor(s)[0], to_stripes: 0 }; })));
      toast(`${ids.length} added`); route();
    }, "Add");
    const all = f.querySelector("#gd-allr"); if (all) all.onclick = () => f.querySelectorAll("[name=sid]").forEach(c => { c.checked = true; });
  });
  const inv = document.getElementById("gd-invite");
  if (inv) inv.onclick = () => messageSheet({ title: "Email grading invitations", kind: "progress", ids: entries.map(e => e.student_id), subject: `${ev.name} – ${fmtDate(ev.held_on)}`,
    text: `Hi {first},\n\nWe'd like to invite {student} to our ${ev.name.toLowerCase()} on ${fmtDate(ev.held_on)}${ev.starts_at ? " at " + fmtTime(ev.starts_at) : ""}${ev.location ? ", at " + ev.location : ""}.${ev.fee ? ` The grading fee is ${money(ev.fee)}.` : ""}${ev.notes ? "\n\n" + ev.notes : ""}\n\nPlease reply to let us know you'll be there.\n\n${school}`,
    onSent: async () => { await q(sb.from("grading_entries").update({ invited_at: new Date().toISOString() }).eq("event_id", ev.id)); route(); } });
  const bill = document.getElementById("gd-bill");
  if (bill) bill.onclick = guard(async () => {
    if (!confirm(`Invoice the ${money(ev.fee)} grading fee to ${toPay.length} student${toPay.length > 1 ? "s" : ""} (their family if they have one)?`)) return;
    const due = ev.held_on > todayIso() ? ev.held_on : addDays(todayIso(), 14);
    const made = await q(sb.from("invoices").insert(toPay.map(e => ({ student_id: e.students.family_id ? null : e.student_id, family_id: e.students.family_id || null,
      description: `${ev.name} fee – ${e.students.first_name}, ${e.to_belt} (${fmtDate(ev.held_on)})`, amount: ev.fee, due_on: due }))).select("id"));
    await Promise.all(toPay.map((e, k) => made[k] && q(sb.from("grading_entries").update({ invoice_id: made[k].id }).eq("id", e.id))));
    if (confirm(`${made.length} invoice${made.length > 1 ? "s" : ""} created. Email them now?`)) reportSend(await emailInvoices(made.map(x => x.id)));
    route();
  });
  const save = document.getElementById("gd-save");
  if (save) save.onclick = guard(async () => {
    const left = n("invited");
    if (!confirm(`Update ${toSave.length} student${toSave.length > 1 ? "s" : ""} to their new belt?${left ? ` ${left} still to mark will stay as they are.` : ""}`)) return;
    const made = await q(sb.from("gradings").insert(toSave.map(e => ({ student_id: e.student_id, belt: e.to_belt, stripes: e.to_stripes || 0, graded_on: ev.held_on,
      notes: ev.name, prev_belt: e.students.belt, prev_stripes: e.students.stripes || 0 }))).select("id"));
    await Promise.all(toSave.map((e, k) => Promise.all([
      q(sb.from("students").update({ belt: e.to_belt, stripes: e.to_stripes || 0 }).eq("id", e.student_id)),
      made[k] && q(sb.from("grading_entries").update({ grading_id: made[k].id }).eq("id", e.id))])));
    if (!left) await q(sb.from("grading_events").update({ status: "done" }).eq("id", ev.id));
    toast(`Results saved. ${toSave.length} belt${toSave.length > 1 ? "s" : ""} updated 🥋`);
    if (confirm(`Email the families of the ${toSave.length} student${toSave.length > 1 ? "s" : ""} who passed with the good news?`)) {
      const results = await Promise.all(toSave.map(e => sendMessage([e.student_id], `${e.students.first_name} passed the ${ev.name.toLowerCase()}! 🥋`,
        `Hi {first},\n\nCongratulations! {student} passed the ${ev.name.toLowerCase()} on ${fmtDate(ev.held_on)} and is now ${e.to_belt}. 🥋\n\nThat's a big achievement. Well done!\n\n${school}`, false, "progress")));
      const sent = results.reduce((t, r) => t + (r.sent || 0), 0), err = results.find(r => r.error);
      if (err) toast(err.error, true); else toast(`Sent ${sent} email${sent === 1 ? "" : "s"}`);
    }
    route();
  });
  const gdp = document.getElementById("gd-post");
  if (gdp) gdp.onclick = () => { const passed = entries.filter(e => e.result === "pass");
    socialSheet({ title: "Post grading results", consent: true, file: ev.name,
      text: `🎉 Congratulations to everyone who graded at ${ctx.school.name} on ${new Date(ev.held_on + "T00:00:00").toLocaleDateString("en-AU", { day: "numeric", month: "long" })}!\n\n${passed.map(e => `🥋 ${e.students.first_name}: ${rankLabel(e.to_belt, e.students)}`).join("\n")}\n\nSo proud of your hard work. Osu!`,
      image: () => textCardImage("Grading results", [`${passed.length} student${passed.length === 1 ? "" : "s"} passed`, new Date(ev.held_on + "T00:00:00").toLocaleDateString("en-AU", { day: "numeric", month: "long", year: "numeric" })]) }); };
  document.getElementById("gd-del").onclick = guard(async () => {
    if (!confirm("Delete this grading day? Belts already updated and invoices already made stay as they are.")) return;
    await q(sb.from("grading_events").delete().eq("id", ev.id)); toast("Deleted"); location.hash = "#/gradings";
  });
}

/* ---------- certificates: the standard design or the dojo's own, filled in and drawn as pictures ---------- */
const CERT_FIELDS = [["name", "Student's name"], ["rank", "Grade"], ["label", "Belt name"], ["date", "Date"], ["school", "Dojo name"], ["belt", "Belt picture"], ["sign", "Signature"]];
const CERT_DEFAULT = {
  mode: "standard", title: "Certificate of Grading", accent: "#b08d3c", color: "#1d1d1f", font: "serif", showBelt: true,
  fields: { name: { x: 50, y: 45, size: 6, show: true }, rank: { x: 50, y: 57, size: 4, show: true }, label: { x: 50, y: 63, size: 2.6, show: true },
    date: { x: 50, y: 71, size: 2.6, show: true }, school: { x: 50, y: 14, size: 3.2, show: false }, belt: { x: 50, y: 79, size: 18, show: false }, sign: { x: 30, y: 86, size: 2.2, show: true } },
  sign: { mode: "line", name: "", rank: "", image: "" }
};
// Extra text boxes the dojo adds. {name}, {grade} etc. are filled in for each student.
const CERT_MAX_TEXTS = 20;
const CERT_TEXT = { text: "", x: 50, y: 30, size: 3, color: "", bold: false, italic: false, align: "center", font: "" };
const CERT_TAGS = [["name", "student's full name"], ["first", "first name"], ["grade", "grade"], ["belt", "belt name"], ["date", "date"], ["year", "year"], ["dojo", "dojo name"], ["instructor", "instructor"]];
const certFill = (t, c, sign) => String(t || "").replace(/\{(\w+)\}/g, (m, k) => ({ name: c.name, first: String(c.name || "").split(" ")[0], grade: c.rank?.n || "", belt: c.rank?.l || c.rank?.n || "",
  date: c.date ? certDate(c.date) : "", year: String(c.date || todayIso()).slice(0, 4), dojo: c.school || "", instructor: sign?.name || "" })[k] ?? m);
const certFonts = { serif: "Georgia, 'Times New Roman', serif", sans: "'Helvetica Neue', Arial, sans-serif", script: "'Brush Script MT', 'Segoe Script', 'Snell Roundhand', cursive" };
function certLayout(raw) {
  const l = raw || {};
  return { ...CERT_DEFAULT, ...l, fields: Object.fromEntries(CERT_FIELDS.map(([k]) => [k, { ...CERT_DEFAULT.fields[k], ...(l.fields || {})[k] }])), sign: { ...CERT_DEFAULT.sign, ...(l.sign || {}) },
    texts: (Array.isArray(l.texts) ? l.texts : []).slice(0, CERT_MAX_TEXTS).map(t => ({ ...CERT_TEXT, ...t })),
    images: (Array.isArray(l.images) ? l.images : []).filter(i => i && i.src).slice(0, CERT_MAX_PICS)
      .map(i => ({ src: String(i.src), x: Number(i.x) || 50, y: Number(i.y) || 20, w: Math.max(3, Math.min(70, Number(i.w) || 14)) })) };
}
// Pictures on a certificate (logo, hanko seal, badge): loaded once, then drawn by drawCert.
const CERT_MAX_PICS = 6, certPics = new Map();
async function certPicsReady(lay) { for (const p of lay?.images || []) if (!certPics.has(p.src)) certPics.set(p.src, await loadImg(p.src)); }
const loadImg = src => new Promise(res => { if (!src) return res(null); const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
const certDate = d => new Date(d + "T00:00:00").toLocaleDateString("en-AU", { day: "numeric", month: "long", year: "numeric" });
// Draw one certificate. c = { name, rank (rank object), stripes, date, school }, sign = { mode, name, rank, img }.
function drawCert(cv, lay, tplImg, c, sign) {
  const custom = lay.mode === "custom" && tplImg;
  const W = custom ? Math.round(tplImg.width * Math.min(1, 2400 / Math.max(tplImg.width, tplImg.height))) : 2000;
  const H = custom ? Math.round(tplImg.height * W / tplImg.width) : 1414;
  cv.width = W; cv.height = H;
  const g = cv.getContext("2d"), F = certFonts[lay.font] || certFonts.serif, ink = lay.color || "#1d1d1f", acc = lay.accent || "#b08d3c";
  const text = (t, x, y, px, { weight = "", italic = false, color = ink, font = F, max = W * 0.86, align = "center" } = {}) => {
    if (!t) return;
    let size = px; g.fillStyle = color; g.textAlign = align; g.textBaseline = "alphabetic";
    do { g.font = `${italic ? "italic " : ""}${weight} ${size}px ${font}`; size -= 2; } while (g.measureText(t).width > max && size > 10);
    g.fillText(t, x, y);
  };
  const beltDraw = (cx, cy, w) => {
    const r = c.rank; if (!r) return;
    const h = w * 0.2, x = cx - w / 2, y = cy - h / 2;
    g.save(); g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, h * 0.15) : g.rect(x, y, w, h); g.clip();
    g.fillStyle = r.c1; g.fillRect(x, y, w, h);
    if (r.c2) { g.fillStyle = r.c2; r.p === "centre" ? g.fillRect(x, y + h / 3, w, h / 3) : g.fillRect(x, y + h / 2, w, h / 2); }
    const sn = Math.min(r.sn || 0, 10), en = Math.min(c.stripes || 0, 10), gap = Math.min(w * 0.057, w * 0.84 / Math.max(1, sn + en)), bw = Math.min(w * 0.03, gap * 0.55);
    let bx = x + w - w * 0.08;
    for (let i = 0; i < sn; i++, bx -= gap) { g.fillStyle = r.sc; g.fillRect(bx, y, bw, h); }
    const t = earnedColour(r);
    for (let i = 0; i < en; i++, bx -= gap) { g.fillStyle = t; g.fillRect(bx, y, bw, h); }
    g.restore(); g.strokeStyle = "rgba(0,0,0,.35)"; g.lineWidth = Math.max(2, w * 0.006); g.strokeRect(x, y, w, h);
  };
  const signDraw = (cx, y, px) => {
    if (sign.mode === "none") return;
    const lw = W * 0.22;
    if (sign.mode === "drawn" && sign.img) { const sh = px * 3.2, sw = Math.min(lw, sign.img.width * sh / sign.img.height); g.drawImage(sign.img, cx - sw / 2, y - sh - px * 0.15, sw, sh); }
    if (sign.mode === "typed" && sign.name) text(sign.name, cx, y - px * 0.4, px * 1.9, { font: certFonts.script, max: lw });
    g.strokeStyle = ink; g.lineWidth = Math.max(2, px * 0.06); g.beginPath(); g.moveTo(cx - lw / 2, y); g.lineTo(cx + lw / 2, y); g.stroke();
    text(sign.name || "Instructor", cx, y + px * 1.35, px, { weight: "600", max: lw });
    if (sign.rank) text(sign.rank, cx, y + px * 2.45, px * 0.8, { color: "#555", max: lw });
  };
  const drawPics = () => (lay.images || []).forEach(p => { const im = certPics.get(p.src); if (!im) return;
    const w = p.w / 100 * W, h = im.height * w / im.width; g.drawImage(im, p.x / 100 * W - w / 2, p.y / 100 * H - h / 2, w, h); });
  const rankLine = (c.rank?.n || "") + (c.stripes ? ` (${c.stripes} stripe${c.stripes > 1 ? "s" : ""})` : "");
  // The dojo's own text boxes, on top of either design. Each line of a box is drawn separately.
  const extraTexts = () => (lay.texts || []).forEach(b => {
    const lines = certFill(b.text, c, sign).split("\n"), px = b.size / 100 * H, x = b.x / 100 * W;
    const max = b.align === "center" ? Math.min(x, W - x) * 2 * 0.98 : (b.align === "left" ? W - x : x) * 0.98;
    lines.forEach((ln, i) => text(ln, x, b.y / 100 * H + i * px * 1.25, px, { weight: b.bold ? "700" : "", italic: b.italic, color: b.color || ink,
      font: certFonts[b.font] || F, max, align: b.align === "left" ? "left" : b.align === "right" ? "right" : "center" }));
  });
  if (custom) {
    g.drawImage(tplImg, 0, 0, W, H);
    const fl = lay.fields, at = k => [fl[k].x / 100 * W, fl[k].y / 100 * H, fl[k].size / 100 * H];
    if (fl.school.show) { const [x, y, s] = at("school"); text(c.school, x, y, s, { weight: "600" }); }
    if (fl.name.show) { const [x, y, s] = at("name"); text(c.name, x, y, s, { weight: "700" }); }
    if (fl.rank.show) { const [x, y, s] = at("rank"); text(rankLine, x, y, s, { weight: "700" }); }
    if (fl.label.show && c.rank?.l) { const [x, y, s] = at("label"); text(c.rank.l, x, y, s, { italic: true }); }
    if (fl.date.show) { const [x, y, s] = at("date"); text(certDate(c.date), x, y, s); }
    if (fl.belt.show) { beltDraw(fl.belt.x / 100 * W, fl.belt.y / 100 * H, fl.belt.size / 100 * W); }
    if (fl.sign.show) { const [x, y, s] = at("sign"); signDraw(x, y, s); }
    drawPics(); extraTexts();
    return;
  }
  // The standard design.
  g.fillStyle = "#fffdf7"; g.fillRect(0, 0, W, H);
  g.strokeStyle = acc; g.lineWidth = 16; g.strokeRect(44, 44, W - 88, H - 88);
  g.lineWidth = 3; g.strokeRect(76, 76, W - 152, H - 152);
  [[76, 76], [W - 76, 76], [76, H - 76], [W - 76, H - 76]].forEach(([x, y]) => { g.fillStyle = acc; g.beginPath(); g.arc(x, y, 14, 0, Math.PI * 2); g.fill(); });
  text((c.school || "").toUpperCase(), W / 2, 215, 50, { weight: "600", color: acc });
  text(lay.title || "Certificate of Grading", W / 2, 360, 118, { weight: "700", italic: true });
  text("This certifies that", W / 2, 470, 40, { color: "#555" });
  text(c.name, W / 2, 600, 108, { weight: "700" });
  g.strokeStyle = acc; g.lineWidth = 3; g.beginPath(); g.moveTo(W * 0.27, 640); g.lineTo(W * 0.73, 640); g.stroke();
  text("has been awarded the grade of", W / 2, 715, 40, { color: "#555" });
  text(rankLine, W / 2, 810, 74, { weight: "700" });
  if (c.rank?.l) text(c.rank.l, W / 2, 872, 44, { italic: true, color: "#444" });
  if (lay.showBelt !== false) beltDraw(W / 2, c.rank?.l ? 955 : 925, 420);
  const sy = 1210;
  if (sign.mode !== "none") signDraw(W * 0.3, sy, 34);
  text(certDate(c.date), W * 0.7, sy - 16, 38);
  g.strokeStyle = ink; g.lineWidth = 2; g.beginPath(); g.moveTo(W * 0.7 - W * 0.11, sy); g.lineTo(W * 0.7 + W * 0.11, sy); g.stroke();
  text("Date", W * 0.7, sy + 46, 34, { weight: "600" });
  g.fillStyle = acc; g.beginPath(); g.arc(W / 2, sy - 10, 78, 0, Math.PI * 2); g.fill();
  g.strokeStyle = "#fffdf7"; g.lineWidth = 4; g.beginPath(); g.arc(W / 2, sy - 10, 64, 0, Math.PI * 2); g.stroke();
  text((c.school || "").split(/\s+/).filter(Boolean).slice(0, 3).map(w => w[0]).join("").toUpperCase(), W / 2, sy + 10, 52, { weight: "700", color: "#fffdf7" });
  drawPics(); extraTexts();
}
const certFile = c => `Certificate ${c.name} ${c.rank?.n || ""}`.replace(/[^\p{L}\p{N} ._-]/gu, "").replace(/\s+/g, " ").trim() + ".png";

// Certificates for students chosen elsewhere (People › Select, Grading readiness › Select).
function certsFor(ids) {
  try { sessionStorage.setItem("cert-ids", JSON.stringify(ids)); } catch { /* ignore */ }
  location.hash = "#/certificate/pick/multi";
}
// Choose one or more students: search, tick, done.
function studentPicker(list, ids, done) {
  const picked = new Set(ids);
  const wrap = panel("Choose students", `<input type="search" data-q placeholder="Search by name or grade" aria-label="Search" style="margin-top:0">
    <div class="actions" style="margin:8px 0"><button type="button" class="btn ghost small" data-all>Select all shown</button><button type="button" class="btn ghost small" data-none>Clear</button></div>
    <div class="list pick-list" data-l></div>
    <div class="actions" style="margin-top:12px"><button type="button" class="btn" data-done></button><button type="button" class="btn ghost" data-close>Cancel</button></div>`);
  const L = wrap.querySelector("[data-l]"), Q = wrap.querySelector("[data-q]"), D = wrap.querySelector("[data-done]");
  const shown = () => { const t = Q.value.trim().toLowerCase(); return list.filter(s => !t || (fullName(s) + " " + rankLabel(s.belt, s)).toLowerCase().includes(t)); };
  const draw = () => {
    L.innerHTML = shown().map(s => `<label class="row pick-row"><input type="checkbox" value="${s.id}" ${picked.has(s.id) ? "checked" : ""}><span>${esc(fullName(s))}<span class="sub">${esc(rankLabel(s.belt, s))}</span></span></label>`).join("") || `<p class="muted">Nobody matches.</p>`;
    D.textContent = picked.size ? `Make ${picked.size} certificate${picked.size === 1 ? "" : "s"}` : "Choose at least one";
    D.disabled = !picked.size;
  };
  Q.oninput = draw;
  L.onchange = e => { const c = e.target; if (c.checked) picked.add(c.value); else picked.delete(c.value); draw(); };
  wrap.querySelector("[data-all]").onclick = () => { shown().forEach(s => picked.add(s.id)); draw(); };
  wrap.querySelector("[data-none]").onclick = () => { picked.clear(); draw(); };
  D.onclick = () => { wrap.remove(); done(list.filter(s => picked.has(s.id)).map(s => s.id)); };
  draw(); Q.focus();
}
// The first page of a PDF, drawn onto a canvas (pdf.js loads only when someone picks a PDF).
const PDFJS = cfg.PDFJS_URL || "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.2.108/legacy/build/pdf.min.mjs";
async function pdfFirstPage(file) {
  const lib = await import(PDFJS);
  lib.GlobalWorkerOptions.workerSrc = PDFJS.replace(/pdf\.min\.mjs$/, "pdf.worker.min.mjs");
  const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const page = await doc.getPage(1), v1 = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: 2400 / Math.max(v1.width, v1.height) });
  const c = document.createElement("canvas"); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
  const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  await page.render({ canvas: c, canvasContext: g, viewport: vp }).promise;
  const pages = doc.numPages; try { await doc.cleanup?.(); } catch { /* ignore */ }
  return { canvas: c, pages };
}
// Pictures to one PDF: an A4 page for each (landscape or portrait to match). No library needed.
function canvasesToPdf(canvases) {
  const parts = [], offs = []; let len = 0;
  const put = x => { const b = typeof x === "string" ? new TextEncoder().encode(x) : x; parts.push(b); len += b.length; };
  const begin = n => { offs[n] = len; put(`${n} 0 obj\n`); };
  put("%PDF-1.4\n%âãÏÓ\n");
  const n = canvases.length, pageIds = canvases.map((_, i) => 3 + i * 3);
  begin(1); put("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  begin(2); put(`<< /Type /Pages /Kids [${pageIds.map(i => i + " 0 R").join(" ")}] /Count ${n} >>\nendobj\n`);
  canvases.forEach((cv, i) => {
    const land = cv.width >= cv.height, W = land ? 841.89 : 595.28, H = land ? 595.28 : 841.89, p = pageIds[i];
    const bin = atob(cv.toDataURL("image/jpeg", 0.88).split(",")[1]), jpg = new Uint8Array(bin.length);
    for (let k = 0; k < bin.length; k++) jpg[k] = bin.charCodeAt(k);
    const draw = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`;
    begin(p); put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 ${p + 2} 0 R >> >> /Contents ${p + 1} 0 R >>\nendobj\n`);
    begin(p + 1); put(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream\nendobj\n`);
    begin(p + 2); put(`<< /Type /XObject /Subtype /Image /Width ${cv.width} /Height ${cv.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`);
    put(jpg); put("\nendstream\nendobj\n");
  });
  const total = 2 + n * 3, xref = len;
  put(`xref\n0 ${total + 1}\n0000000000 65535 f \n` + Array.from({ length: total }, (_, k) => String(offs[k + 1]).padStart(10, "0") + " 00000 n \n").join(""));
  put(`trailer\n<< /Size ${total + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: "application/pdf" });
}
// #/certificate/event/<id>, /grading/<id>, /student/<id>, /pick
async function viewCertificate(kind, id) {
  root.innerHTML = `<div class="public"><p class="muted">Loading…</p></div>`;
  const school = ctx.school.name, tip = rankSet().tip;
  const [tpl, list] = await Promise.all([loadCertTemplate(),
    ["student", "pick"].includes(kind) ? fetchAll(() => sb.from("students").select("id,first_name,last_name,belt,stripes,dob,rank_system").eq("active", true).order("first_name").order("id")) : null]);
  const lay = tpl.layout, designs = tpl.list || [];
  let design = tpl.id || "";
  const DZ = new Map(), over = {};   // loaded designs; per-certificate choices (by name)
  const getD = async id => {
    const k = id || "";
    if (!DZ.has(k)) { const t = !k || k === tpl.id ? tpl : await loadCertTemplate(k);
      await certPicsReady(t.layout);
      DZ.set(k, { lay: t.layout, img: t.layout.mode === "custom" ? await loadImg(t.image) : null, sig: await loadImg(t.layout.sign.image) }); }
    return DZ.get(k);
  };
  let certs = [], back = "#/gradings", sign = { mode: lay.sign.mode, name: lay.sign.name, rank: lay.sign.rank };
  const mk = (s, belt, stripes, date) => ({ name: fullName(s), rank: rankOf(belt, s), stripes, date, school, tip });
  if (kind === "event") {
    const [ev, entries] = await Promise.all([
      q(sb.from("grading_events").select("*").eq("id", id).maybeSingle()),
      q(sb.from("grading_entries").select("*, students(first_name,last_name,dob,rank_system)").eq("event_id", id).eq("result", "pass"))]);
    if (ev) { if (ev.signer) sign.name = ev.signer; back = "#/grading-day/" + id;
      certs = entries.map(e => mk(e.students, e.to_belt, e.to_stripes, ev.held_on)).sort((a, b) => a.name.localeCompare(b.name)); }
  } else if (kind === "grading") {
    const g = await q(sb.from("gradings").select("*, students(id,first_name,last_name,dob,rank_system)").eq("id", id).maybeSingle());
    if (g) { back = "#/student/" + g.students.id; certs = [mk(g.students, g.belt, g.stripes, g.graded_on)]; }
  }
  const pickMode = kind === "student" || kind === "pick";
  if (kind === "student") back = "#/student/" + id;
  if (kind === "pick") back = id === "multi" ? "#/students" : "#/grading";
  let many = null; if (kind === "pick" && id === "multi") { try { many = JSON.parse(sessionStorage.getItem("cert-ids") || "null"); } catch { many = null; } }
  const ids0 = (many || []).filter(x => list.some(s => s.id === x));
  let pick = { ids: kind === "student" ? [id] : ids0.length ? ids0 : (list?.[0] ? [list[0].id] : []), belt: "", stripes: 0, date: todayIso(), which: "current" };
  const chosen = () => pick.ids.map(x => list.find(s => s.id === x)).filter(Boolean);
  const pickStudent = () => chosen()[0];
  const syncPick = () => { const ss = chosen(); if (!ss.length) { certs = []; return; }
    if (ss.length === 1) { const s = ss[0]; if (!pick.belt || !beltsFor(s).includes(pick.belt)) { pick.belt = s.belt || beltsFor(s)[0] || ""; pick.stripes = s.stripes || 0; }
      certs = [mk(s, pick.belt, pick.stripes, pick.date)]; return; }
    certs = ss.map(s => pick.which === "next" ? mk(s, nextRank(s) || s.belt || beltsFor(s)[0], 0, pick.date) : mk(s, s.belt || beltsFor(s)[0], s.stripes || 0, pick.date))
      .sort((a, b) => a.name.localeCompare(b.name)); };
  if (pickMode) syncPick();
  await getD(design);
  root.innerHTML = `<div class="cert-bar no-print"><a class="btn ghost small" href="${back}">‹ Back</a>
      ${pickMode ? `<div class="cert-pick"><label>Students<button type="button" class="btn ghost small cp-who" id="cp-who"></button></label>
        <label>Grade<select id="cp-b"></select></label><label id="cp-st-l">Stripes<select id="cp-st"></select></label><label>Date<input type="date" id="cp-d" value="${pick.date}"></label></div>` : ""}
      <div class="cert-pick"><label>Signed by<input id="c-signer" value="${esc(sign.name)}" maxlength="80" placeholder="e.g. ${egInstructor()}"></label>
        <label>Their rank<input id="c-rank" value="${esc(sign.rank)}" maxlength="60" placeholder="e.g. 3rd Dan, Chief Instructor"></label>
        <label>Signature<select id="c-mode">${opt("line", "Line to sign by hand", sign.mode)}${lay.sign.image ? opt("drawn", "Saved signature", sign.mode) : ""}${opt("typed", "Typed name", sign.mode)}${opt("none", "No signature", sign.mode)}</select></label></div>
      ${designs.length > 1 ? `<div class="cert-pick"><label>Design<select id="c-design">${designs.map(d => opt(d.id, d.name, design)).join("")}</select></label></div>` : ""}
      <div class="actions"><button class="btn small" id="c-dl">Download PDF</button><button class="btn ghost small" id="c-png">Pictures</button><button class="btn ghost small" id="c-print">Print</button>${isOwner() ? `<a class="btn ghost small" href="#/cert-design">Edit designs</a>` : ""}${helpBtn("certdesign")}</div></div>
    <div id="certs" class="certs"></div>`;
  const box = document.getElementById("certs"), canvases = [];
  let drawing = 0;
  async function draw() {
    const run = ++drawing;
    canvases.length = 0;
    if (!certs.length) { box.innerHTML = `<p class="muted" style="padding:20px">${kind === "event" ? "Nobody has passed yet, so there are no certificates to print." : "Nothing to show."}</p>`; return; }
    box.innerHTML = certs.map((c, i) => `<figure class="cert-fig"><img class="cert-img" data-i="${i}" alt="Certificate for ${esc(c.name)}"><figcaption class="no-print">${designs.length > 1 && certs.length > 1
      ? `<select class="cd-one" data-cd="${i}" aria-label="Design for ${esc(c.name)}">${opt("", "Same design as above", over[c.name] || "")}${designs.map(d => opt(d.id, d.name, over[c.name] || "")).join("")}</select>` : ""}<button type="button" class="btn ghost small" data-dl="${i}">Download ${esc(c.name)}</button><button type="button" class="btn ghost small" data-post="${i}">📣 Post</button></figcaption></figure>`).join("");
    for (let i = 0; i < certs.length; i++) {
      const c = certs[i], D = await getD(over[c.name] || design); if (run !== drawing) return;
      const cv = document.createElement("canvas"); drawCert(cv, D.lay, D.img, c, { ...sign, img: D.sig }); canvases[i] = cv;
      box.querySelector(`img[data-i="${i}"]`).src = cv.toDataURL("image/png");
    }
    const portrait = canvases[0] && canvases[0].height > canvases[0].width;
    let st = document.getElementById("cert-page-style");
    if (!st) { st = document.createElement("style"); st.id = "cert-page-style"; document.head.appendChild(st); }
    st.textContent = `@page { size: A4 ${portrait ? "portrait" : "landscape"}; margin: 0 }`;
    document.getElementById("c-dl").textContent = certs.length > 1 ? `Download PDF (all ${certs.length})` : "Download PDF";
    document.getElementById("c-png").textContent = certs.length > 1 ? "Pictures (one each)" : "Picture";
  }
  const dl = i => { const a = document.createElement("a"); a.href = canvases[i].toDataURL("image/png"); a.download = certFile(certs[i]); document.body.appendChild(a); a.click(); a.remove(); };
  document.getElementById("c-png").onclick = async () => { for (let i = 0; i < certs.length; i++) { dl(i); await new Promise(r => setTimeout(r, 350)); } };
  document.getElementById("c-dl").onclick = guard(async () => {
    if (!certs.length) return;
    const blob = canvasesToPdf(canvases), a = document.createElement("a"), url = URL.createObjectURL(blob);
    a.href = url; a.download = certs.length === 1 ? certFile(certs[0]).replace(/\.png$/, ".pdf") : `Certificates ${certs.length} students ${(certs[0].date || todayIso())}.pdf`.replace(/[^\w .-]+/g, "");
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
  });
  box.onclick = e => { const b = e.target.closest("[data-dl]"); if (b) dl(Number(b.dataset.dl));
    const p = e.target.closest("[data-post]"); if (p) { const i = Number(p.dataset.post), c = certs[i];
      socialSheet({ title: "Post this certificate", consent: true, file: certFile(c).replace(/\.png$/, ""),
        text: `🎉 Congratulations ${c.name.split(" ")[0]} on achieving ${c.rank?.n || "a new grade"}${c.rank?.l && c.rank.l !== c.rank.n ? ` (${c.rank.l})` : ""} at ${c.school}! Your hard work is paying off! 🥋`,
        image: () => new Promise(r => canvases[i].toBlob(r, "image/png")) }); } };
  document.getElementById("c-print").onclick = () => window.print();
  const upd = () => { sign = { mode: document.getElementById("c-mode").value, name: document.getElementById("c-signer").value, rank: document.getElementById("c-rank").value }; draw(); };
  ["c-signer", "c-rank"].forEach(k => { document.getElementById(k).oninput = upd; });
  document.getElementById("c-mode").onchange = upd;
  document.getElementById("c-design")?.addEventListener("change", e => { design = e.target.value; draw(); });
  box.addEventListener("change", e => { const s = e.target.closest("[data-cd]"); if (!s) return; const c = certs[Number(s.dataset.cd)]; if (s.value) over[c.name] = s.value; else delete over[c.name]; draw(); });
  if (pickMode) {
    const fillPick = () => { const ss = chosen(), s = ss[0];
      document.getElementById("cp-who").textContent = !ss.length ? "Choose students" : ss.length === 1 ? fullName(s) + " ▾" : `${ss.length} students ▾`;
      document.getElementById("cp-st-l").hidden = ss.length !== 1;
      if (!s) { document.getElementById("cp-b").innerHTML = ""; return; }
      document.getElementById("cp-b").innerHTML = ss.length > 1 ? opt("current", "Each student's current grade", pick.which) + opt("next", "Each student's next grade", pick.which)
        : (beltsFor(s).includes(pick.belt) ? beltsFor(s) : [pick.belt, ...beltsFor(s)]).filter(Boolean).map(b => opt(b, rankLabel(b, s), pick.belt)).join("");
      document.getElementById("cp-st").innerHTML = stripeOpts(pick.stripes); };
    document.getElementById("cp-who").onclick = () => studentPicker(list, pick.ids, ids => { pick.ids = ids; pick.belt = ""; syncPick(); fillPick(); draw(); });
    document.getElementById("cp-b").onchange = e => { if (chosen().length > 1) pick.which = e.target.value; else pick.belt = e.target.value; syncPick(); draw(); };
    document.getElementById("cp-st").onchange = e => { pick.stripes = Number(e.target.value); syncPick(); draw(); };
    document.getElementById("cp-d").onchange = e => { if (e.target.value) { pick.date = e.target.value; syncPick(); draw(); } };
    fillPick();
  }
  draw();
}

// Settings › Certificates › Design your certificate
async function viewCertDesign() {
  const v = loading();
  if (!isOwner()) { v.innerHTML = `<div class="empty"><h2>Only the owner can change certificate designs</h2></div>`; return; }
  const want = location.hash.split("/")[2] || "";
  const tpl = want === "new" ? { ...(await loadCertTemplate()), id: null, name: "New design", layout: certLayout(null), image: "" } : await loadCertTemplate(want || undefined);
  const designs = tpl.list || [];
  let curId = tpl.id, dName = tpl.name, isDef = want === "new" ? !designs.length : !!designs.find(d => d.id === curId)?.is_default || !designs.length;
  let lay = tpl.layout, image = tpl.image, img = await loadImg(image), sigImg = await loadImg(lay.sign.image), dirty = want === "new", sel = "name";
  await certPicsReady(lay);
  const R = rankSet(), sampleRank = R.adults[Math.min(1, R.adults.length - 1)] || normRank({ n: "10th Kyu", l: "Orange" });
  const sample = () => ({ name: "John Smith", rank: sampleRank, stripes: 0, date: todayIso(), school: ctx.school.name, tip: R.tip });
  v.innerHTML = `<a class="link" href="#/settings/certs" style="margin-top:0">‹ Settings</a>
    ${head("h2", "Certificate designs", "certdesign", "Save as many designs as you like. Every certificate fills in the student's name, grade and date for you.")}
    ${tpl.list ? `<div class="card cd-bar"><div class="grid2"><label>Design<select id="cd-pick">${designs.map(d => opt(d.id, d.name + (d.is_default ? " (default)" : ""), curId || "")).join("")}${curId ? "" : opt("", dName + " (not saved yet)", "")}</select></label>
        <label>Name of this design<input id="cd-name" maxlength="80" value="${esc(dName)}"></label></div>
      <label class="inline-check"><input type="checkbox" id="cd-def" ${isDef ? "checked" : ""}>Use this design unless I choose another</label>
      <div class="actions"><button type="button" class="btn ghost small" id="cd-new">+ New design</button>${curId ? `<button type="button" class="btn ghost small" id="cd-dup">Duplicate</button><button type="button" class="btn danger small" id="cd-del">Delete</button>` : ""}</div></div>` : ""}
    <div class="seg" id="cd-mode" role="group" aria-label="Design">${[["standard", "Standard design"], ["custom", "My own design"]].map(([k, l]) => `<button type="button" data-mode="${k}">${l}</button>`).join("")}</div>
    <div class="cd-preview" id="cd-prev"><canvas id="cd-c" aria-label="Certificate preview"></canvas><div class="cd-handles" id="cd-h"></div></div>
    <div class="actions cd-quick"><button type="button" class="btn small" id="cd-addtext2">+ Add text box</button></div>
    <div class="card" id="cd-std">
      <label>Title<input id="cd-title" maxlength="60" value="${esc(lay.title)}"></label>
      <div class="grid2"><label>Border and seal colour<input type="color" id="cd-acc" value="${esc(lay.accent)}"></label><label class="inline-check" style="align-self:end"><input type="checkbox" id="cd-belt" ${lay.showBelt !== false ? "checked" : ""}>Show the belt picture</label></div></div>
    <div class="card" id="cd-cus">
      <label>Your certificate (PDF, JPG or PNG, with blank spaces for the name and grade)<input type="file" id="cd-file" accept="application/pdf,.pdf,image/png,image/jpeg"></label>
      <p class="note">Tip: design it in Canva or Word, leave the spaces blank, and save it as a PDF or picture. For a PDF, the first page is used. Then drag each field below to where it should print.</p>
      <div class="grid2"><label>Font<select id="cd-font">${opt("serif", "Classic (serif)", lay.font)}${opt("sans", "Modern (sans-serif)", lay.font)}${opt("script", "Handwritten", lay.font)}</select></label>
        <label>Text colour<input type="color" id="cd-ink" value="${esc(lay.color)}"></label></div>
      <p class="flabel">Fields: tick to show, tap a name to select it, then drag it on the picture</p>
      <div class="cd-fields" id="cd-fields"></div></div>
    <div class="card">${head("h3", "Text boxes", "certdesign", "Add your own wording anywhere on the certificate, then drag it into place on the preview.")}
      <div id="cd-texts"></div>
      <div class="actions"><button type="button" class="btn small" id="cd-addtext">+ Add text box</button></div>
      <p class="note">These fill in for each student: ${CERT_TAGS.map(([k, l]) => `<code>{${k}}</code> ${esc(l)}`).join(", ")}. E.g. "Awarded to {first} for outstanding spirit, {year}".</p></div>
    <div class="card">${head("h3", "Logo, seal and pictures", "certdesign", "Add your dojo logo, a hanko seal or a badge to either design, then drag it into place on the preview.")}
      <div id="cd-pics"></div>
      <label class="btn ghost small cd-pic-add" id="cd-pic-l">+ Add a picture<input type="file" id="cd-pic-file" accept="image/png,image/jpeg,image/webp" hidden></label>
      <p class="note">A PNG with a see-through background looks best for logos and seals.</p></div>
    <div class="card">${head("h3", "Signature", "certdesign", "")}
      <div class="checks" id="cd-sign">${[["line", "A line to sign by hand"], ["drawn", "Sign on screen (saved for every certificate)"], ["typed", "Typed name"], ["none", "No signature"]].map(([k, l]) => `<label><input type="radio" name="cd-sm" value="${k}" ${lay.sign.mode === k ? "checked" : ""}>${l}</label>`).join("")}</div>
      <div class="grid2"><label>Instructor's name<input id="cd-sname" maxlength="80" value="${esc(lay.sign.name)}" placeholder="e.g. ${egInstructor()}"></label>
        <label>Instructor's rank or title<input id="cd-srank" maxlength="60" value="${esc(lay.sign.rank)}" placeholder="e.g. 3rd Dan, Chief Instructor"></label></div>
      <div id="cd-pad-wrap"><p class="note">Sign in the box with your finger or mouse.</p><canvas id="cd-pad" class="sig-pad" width="600" height="200" aria-label="Signature pad"></canvas>
        <div class="actions"><button type="button" class="btn ghost small" id="cd-pad-clear">Clear</button></div></div></div>
    <div class="actions"><button class="btn" id="cd-save">Save design</button><a class="btn ghost" href="#/certificate/pick">Create certificates</a></div>`;
  const cv = document.getElementById("cd-c"), hbox = document.getElementById("cd-h");
  const touch = () => { dirty = true; };
  leaveGuard = { hash: location.hash, items: () => (dirty && document.body.contains(cv) ? [{ name: "the certificate design", save: () => saveIt(), discard: () => { dirty = false; } }] : []) };
  function render() {
    document.querySelectorAll("#cd-mode button").forEach(b => b.classList.toggle("on", b.dataset.mode === lay.mode));
    document.getElementById("cd-std").hidden = lay.mode !== "standard";
    document.getElementById("cd-cus").hidden = lay.mode !== "custom";
    document.getElementById("cd-pad-wrap").hidden = lay.sign.mode !== "drawn";
    drawCert(cv, lay, img, sample(), { ...lay.sign, img: sigImg });
    const showH = lay.mode === "custom" && img;
    hbox.innerHTML = (showH ? CERT_FIELDS.filter(([k]) => lay.fields[k].show).map(([k, l]) => `<button type="button" class="cd-h ${sel === k ? "on" : ""}" data-h="${k}" style="left:${lay.fields[k].x}%;top:${lay.fields[k].y}%">${l}</button>`).join("") : "")
      + (lay.mode === "standard" || img ? lay.images.map((p, i) => `<button type="button" class="cd-h cd-hi ${sel === "i" + i ? "on" : ""}" data-h="i${i}" style="left:${p.x}%;top:${p.y}%">Picture ${i + 1}</button>`).join("") : "")
      + (lay.mode === "standard" || img ? lay.texts.map((t, i) => `<button type="button" class="cd-h cd-ht al-${t.align || "center"} ${sel === "t" + i ? "on" : ""}" data-h="t${i}" style="left:${t.x}%;top:${t.y}%">${esc(textLabel(t, i))}</button>`).join("") : "");
    if (lay.mode === "custom" && !img) hbox.innerHTML = `<p class="cd-empty">Choose your certificate picture below</p>`;
    drawTextList(); drawPicList();
    document.getElementById("cd-fields").innerHTML = CERT_FIELDS.map(([k, l]) => `<div class="cd-field ${sel === k ? "on" : ""}"><label class="inline-check"><input type="checkbox" data-show="${k}" ${lay.fields[k].show ? "checked" : ""}></label>
      <button type="button" class="linkbtn" data-sel="${k}">${l}</button><label class="cd-size">Size<input type="range" data-size="${k}" min="${k === "belt" ? 6 : 1}" max="${k === "belt" ? 60 : 14}" step="0.2" value="${lay.fields[k].size}"></label></div>`).join("");
  }
  // Pictures: the list under the preview.
  function drawPicList() {
    document.getElementById("cd-pics").innerHTML = lay.images.map((p, i) => `<div class="cd-pic ${sel === "i" + i ? "on" : ""}" data-pi="${i}">
      <img src="${esc(p.src)}" alt="Picture ${i + 1}"><label class="cd-size">Size<input type="range" data-pk="w" min="3" max="70" step="0.5" value="${p.w}"></label>
      <button type="button" class="linkbtn" data-psel>Select</button><button type="button" class="linkbtn danger" data-pdel>Remove</button></div>`).join("") || `<p class="muted">No pictures yet.</p>`;
    document.getElementById("cd-pic-l").hidden = lay.images.length >= CERT_MAX_PICS;
  }
  // Text boxes: the list under the preview.
  function textLabel(t, i) { const s = String(t.text || "").split("\n")[0].trim(); return s ? (s.length > 22 ? s.slice(0, 21) + "…" : s) : `Text ${i + 1}`; }
  function drawTextList() {
    const box = document.getElementById("cd-texts");
    box.innerHTML = lay.texts.map((t, i) => `<div class="cd-text ${sel === "t" + i ? "on" : ""}" data-ti="${i}">
      <textarea rows="2" maxlength="300" data-tk="text" aria-label="Text ${i + 1}" placeholder="Type your text, e.g. For outstanding spirit">${esc(t.text)}</textarea>
      <div class="cd-text-row"><label class="cd-size">Size<input type="range" data-tk="size" min="1" max="14" step="0.2" value="${t.size}"></label>
        <label class="cd-col">Colour<input type="color" data-tk="color" value="${esc(t.color || lay.color || "#1d1d1f")}"></label>
        <label class="inline-check"><input type="checkbox" data-tk="bold" ${t.bold ? "checked" : ""}>Bold</label><label class="inline-check"><input type="checkbox" data-tk="italic" ${t.italic ? "checked" : ""}>Italic</label></div>
      <div class="cd-text-row"><select data-tk="align" aria-label="Line up">${opt("left", "Line up left", t.align)}${opt("center", "Centred", t.align)}${opt("right", "Line up right", t.align)}</select>
        <select data-tk="font" aria-label="Font">${opt("", "Same font as the design", t.font)}${opt("serif", "Classic (serif)", t.font)}${opt("sans", "Modern (sans-serif)", t.font)}${opt("script", "Handwritten", t.font)}</select>
        <button type="button" class="linkbtn" data-tsel>Select</button><button type="button" class="linkbtn danger" data-tdel>Remove</button></div></div>`).join("")
      || `<p class="muted">No text boxes yet.</p>`;
    document.getElementById("cd-addtext").disabled = lay.texts.length >= CERT_MAX_TEXTS;
  }
  const redraw = () => drawCert(cv, lay, img, sample(), { ...lay.sign, img: sigImg });
  const tbox = document.getElementById("cd-texts");
  tbox.addEventListener("input", e => {
    const row = e.target.closest("[data-ti]"), k = e.target.dataset.tk; if (!row || !k) return;
    const i = Number(row.dataset.ti), t = lay.texts[i];
    t[k] = k === "size" ? Number(e.target.value) : e.target.type === "checkbox" ? e.target.checked : e.target.value;
    if (sel !== "t" + i) { sel = "t" + i; document.querySelectorAll("#cd-texts .cd-text").forEach(x => x.classList.toggle("on", x === row)); hbox.querySelectorAll(".cd-h").forEach(h => h.classList.toggle("on", h.dataset.h === sel)); }
    const h = hbox.querySelector(`[data-h="t${i}"]`); if (h) { h.textContent = textLabel(t, i); h.classList.remove("al-left", "al-center", "al-right"); h.classList.add("al-" + (t.align || "center")); }
    touch(); redraw();
  });
  tbox.addEventListener("change", e => { if (e.target.matches("select[data-tk], input[type=checkbox][data-tk]")) e.target.dispatchEvent(new Event("input", { bubbles: true })); });
  tbox.addEventListener("click", e => {
    const row = e.target.closest("[data-ti]"); if (!row) return; const i = Number(row.dataset.ti);
    if (e.target.closest("[data-tdel]")) { lay.texts.splice(i, 1); sel = "name"; touch(); return render(); }
    if (e.target.closest("[data-tsel]")) { sel = "t" + i; render(); document.getElementById("cd-prev").scrollIntoView({ behavior: "smooth", block: "center" }); }
  });
  document.getElementById("cd-addtext").onclick = () => {
    if (lay.mode === "custom" && !img) return toast("Choose your certificate file first, then add text boxes", true);
    const y = Math.min(90, 20 + lay.texts.length * 6);
    lay.texts.push({ ...CERT_TEXT, text: "", y, color: "" }); sel = "t" + (lay.texts.length - 1); touch(); render();
    const ta = tbox.querySelector(`[data-ti="${lay.texts.length - 1}"] textarea`); ta?.focus();
  };
  // Drag a field on the preview.
  let drag = null;
  hbox.addEventListener("pointerdown", e => { const h = e.target.closest("[data-h]"); if (!h) return; sel = h.dataset.h; drag = h; h.setPointerCapture(e.pointerId); e.preventDefault(); });
  hbox.addEventListener("pointermove", e => {
    if (!drag) return;
    const r = cv.getBoundingClientRect(), k = drag.dataset.h, f = /^t\d+$/.test(k) ? lay.texts[Number(k.slice(1))] : /^i\d+$/.test(k) ? lay.images[Number(k.slice(1))] : lay.fields[k];
    f.x = Math.max(0, Math.min(100, (e.clientX - r.left) / r.width * 100)); f.y = Math.max(0, Math.min(100, (e.clientY - r.top) / r.height * 100));
    drag.style.left = f.x + "%"; drag.style.top = f.y + "%"; touch();
    cancelAnimationFrame(drag._raf); drag._raf = requestAnimationFrame(() => drawCert(cv, lay, img, sample(), { ...lay.sign, img: sigImg }));
  });
  const endDrag = () => { if (drag) { drag = null; render(); } };
  hbox.addEventListener("pointerup", endDrag); hbox.addEventListener("pointercancel", endDrag);
  document.getElementById("cd-mode").onclick = e => { const b = e.target.closest("[data-mode]"); if (b) { lay.mode = b.dataset.mode; touch(); render(); } };
  document.getElementById("cd-title").oninput = e => { lay.title = e.target.value; touch(); render(); };
  document.getElementById("cd-acc").oninput = e => { lay.accent = e.target.value; touch(); render(); };
  document.getElementById("cd-belt").onchange = e => { lay.showBelt = e.target.checked; touch(); render(); };
  document.getElementById("cd-font").onchange = e => { lay.font = e.target.value; touch(); render(); };
  document.getElementById("cd-ink").oninput = e => { lay.color = e.target.value; touch(); render(); };
  document.getElementById("cd-fields").addEventListener("input", e => {
    const t = e.target;
    if (t.dataset.size) { lay.fields[t.dataset.size].size = Number(t.value); sel = t.dataset.size; touch(); drawCert(cv, lay, img, sample(), { ...lay.sign, img: sigImg }); }
  });
  document.getElementById("cd-fields").addEventListener("change", e => { const t = e.target; if (t.dataset.show) { lay.fields[t.dataset.show].show = t.checked; touch(); render(); } });
  document.getElementById("cd-fields").addEventListener("click", e => { const b = e.target.closest("[data-sel]"); if (b) { sel = b.dataset.sel; render(); } });
  document.getElementById("cd-file").onchange = guard(async e => {
    const file = e.target.files[0]; if (!file) return;
    let raw = null;
    if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
      const lbl = e.target.closest("label"), was = lbl.firstChild.textContent; lbl.firstChild.textContent = "Opening your PDF… ";
      try { const r = await pdfFirstPage(file); raw = r.canvas; if (r.pages > 1) toast(`Your PDF has ${r.pages} pages. The first page is used.`); }
      catch (err) { console.error(err); toast("That PDF couldn't be opened. Try saving it again, or as a JPG or PNG.", true); return; }
      finally { lbl.firstChild.textContent = was; }
    } else { const src = URL.createObjectURL(file); raw = await loadImg(src); URL.revokeObjectURL(src); }
    if (!raw) { toast("That file couldn't be opened. Use a PDF, JPG or PNG.", true); return; }
    const k = Math.min(1, 2000 / Math.max(raw.width, raw.height)), c = document.createElement("canvas");
    c.width = Math.round(raw.width * k); c.height = Math.round(raw.height * k);
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(raw, 0, 0, c.width, c.height);
    image = c.toDataURL("image/jpeg", 0.85); img = await loadImg(image); lay.mode = "custom"; touch(); render();
  });
  const pbox = document.getElementById("cd-pics");
  pbox.addEventListener("input", e => { const row = e.target.closest("[data-pi]"); if (!row || e.target.dataset.pk !== "w") return;
    const i = Number(row.dataset.pi); lay.images[i].w = Number(e.target.value); sel = "i" + i; touch(); redraw(); });
  pbox.addEventListener("click", e => { const row = e.target.closest("[data-pi]"); if (!row) return; const i = Number(row.dataset.pi);
    if (e.target.closest("[data-pdel]")) { lay.images.splice(i, 1); sel = "name"; touch(); return render(); }
    if (e.target.closest("[data-psel]")) { sel = "i" + i; render(); document.getElementById("cd-prev").scrollIntoView({ behavior: "smooth", block: "center" }); } });
  document.getElementById("cd-pic-file").onchange = guard(async e => {
    const file = e.target.files[0]; e.target.value = ""; if (!file) return;
    if (lay.mode === "custom" && !img) return toast("Choose your certificate file first, then add pictures", true);
    const src0 = URL.createObjectURL(file), raw = await loadImg(src0); URL.revokeObjectURL(src0);
    if (!raw) return toast("That picture couldn't be opened. Use a PNG or JPG.", true);
    const k = Math.min(1, 700 / Math.max(raw.width, raw.height)), c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(raw.width * k)); c.height = Math.max(1, Math.round(raw.height * k));
    c.getContext("2d").drawImage(raw, 0, 0, c.width, c.height);
    const src = file.type === "image/jpeg" ? c.toDataURL("image/jpeg", 0.88) : c.toDataURL("image/png");
    certPics.set(src, await loadImg(src));
    const n = lay.images.length;
    lay.images.push({ src, x: [84, 16, 84, 16, 50, 50][n] || 50, y: [80, 80, 20, 20, 88, 12][n] || 50, w: 13 });
    sel = "i" + n; touch(); render(); toast("Picture added. Drag it on the preview to move it.");
  });
  document.getElementById("cd-sign").onchange = e => { lay.sign.mode = e.target.value; touch(); render(); };
  document.getElementById("cd-sname").oninput = e => { lay.sign.name = e.target.value; touch(); render(); };
  document.getElementById("cd-srank").oninput = e => { lay.sign.rank = e.target.value; touch(); render(); };
  // Signature pad.
  const pad = document.getElementById("cd-pad"), pg = pad.getContext("2d");
  pg.lineWidth = 3.2; pg.lineCap = "round"; pg.lineJoin = "round"; pg.strokeStyle = "#111";
  if (sigImg) pg.drawImage(sigImg, 0, 0, pad.width, pad.height);
  let drawing = false, padUsed = !!sigImg;
  const pt = e => { const r = pad.getBoundingClientRect(); return [(e.clientX - r.left) * pad.width / r.width, (e.clientY - r.top) * pad.height / r.height]; };
  pad.onpointerdown = e => { drawing = true; pad.setPointerCapture(e.pointerId); const [x, y] = pt(e); pg.beginPath(); pg.moveTo(x, y); e.preventDefault(); };
  pad.onpointermove = e => { if (!drawing) return; const [x, y] = pt(e); pg.lineTo(x, y); pg.stroke(); padUsed = true; };
  pad.onpointerup = pad.onpointercancel = async () => { if (!drawing) return; drawing = false; lay.sign.image = pad.toDataURL("image/png"); sigImg = await loadImg(lay.sign.image); touch(); render(); };
  document.getElementById("cd-pad-clear").onclick = () => { pg.clearRect(0, 0, pad.width, pad.height); padUsed = false; lay.sign.image = ""; sigImg = null; touch(); render(); };
  async function saveIt() {
    if (lay.mode === "custom" && !image) throw new Error("Choose your certificate picture first, or use the standard design");
    if (lay.sign.mode === "drawn" && !padUsed) throw new Error("Sign in the box, or choose another signature option");
    const rec = { layout: lay, image: lay.mode === "custom" ? image : (image || null), updated_at: new Date().toISOString() };
    if (!tpl.list) {   // database not upgraded yet: the single design
      await q(sb.from("certificate_templates").upsert({ school_id: ctx.school.id, ...rec }, { onConflict: "school_id" }));
      dirty = false; return;
    }
    const nameIn = document.getElementById("cd-name"), defIn = document.getElementById("cd-def");
    rec.name = (nameIn.value.trim() || "My design").slice(0, 80);
    const makeDef = defIn.checked;
    if (makeDef) await q(sb.from("cert_designs").update({ is_default: false }).eq("is_default", true).neq("id", curId || "00000000-0000-0000-0000-000000000000"));
    rec.is_default = makeDef;
    if (curId) await q(sb.from("cert_designs").update(rec).eq("id", curId));
    else { const row = await q(sb.from("cert_designs").insert(rec).select("id").single()); curId = row.id; }
    certDesignsCache = null; dirty = false;
    if (!location.hash.endsWith("/" + curId)) { leaveGuard = null; history.replaceState(null, "", "#/cert-design/" + curId); }
  }
  document.getElementById("cd-save").onclick = guard(async () => { await saveIt(); toast("Certificate design saved"); if (tpl.list) viewCertDesign(); });
  document.getElementById("cd-addtext2").onclick = () => { document.getElementById("cd-addtext").click(); document.getElementById("cd-texts").scrollIntoView({ behavior: "smooth", block: "center" }); };
  document.getElementById("cd-pick")?.addEventListener("change", e => { location.hash = "#/cert-design/" + (e.target.value || "new"); });
  document.getElementById("cd-name")?.addEventListener("input", touch);
  document.getElementById("cd-def")?.addEventListener("change", touch);
  document.getElementById("cd-new")?.addEventListener("click", () => { location.hash = "#/cert-design/new"; });
  document.getElementById("cd-dup")?.addEventListener("click", () => {
    curId = null; const n = document.getElementById("cd-name"); n.value = (n.value + " (copy)").slice(0, 80); document.getElementById("cd-def").checked = false;
    touch(); toast("Copy made. Change it, then press Save design.");
    const p = document.getElementById("cd-pick"); p.insertAdjacentHTML("beforeend", opt("", n.value + " (not saved yet)", "")); p.value = "";
    document.getElementById("cd-dup").remove(); document.getElementById("cd-del").remove();
  });
  document.getElementById("cd-del")?.addEventListener("click", guard(async () => {
    if (!confirm(`Delete the design "${dName}"? Certificates you've already downloaded aren't affected.`)) return;
    await q(sb.from("cert_designs").delete().eq("id", curId)); certDesignsCache = null; dirty = false; leaveGuard = null;
    toast("Design deleted"); location.hash = "#/cert-design";
  }));
  render();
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

  v.innerHTML = `${subnav("leads")}${trialFunnelHtml(leads)}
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
/* ---------- classes: weekly, one-off, or a set number of weeks ---------- */
const dowOf = d => new Date(d + "T00:00:00").getDay();
// Does this class run on this date?
const runsOn = (c, d) => c.weekday === dowOf(d) && (!c.starts_on || d >= c.starts_on) && (!c.ends_on || d <= c.ends_on)
  && (!c.term_only || !inHols(c._hols || kcHols, d));
// Still on the timetable (not finished).
const classCurrent = (c, today = todayIso()) => !c.ends_on || c.ends_on >= today;
const classKind = c => !c.starts_on ? "weekly" : c.starts_on === c.ends_on ? "once" : c.repeats ? "times" : "range";
const classDates = c => classKind(c) === "weekly" ? "" : classKind(c) === "once" ? fmtDate(c.starts_on)
  : classKind(c) === "range" ? `Every ${DAYS[c.weekday]}, ${fmtDate(c.starts_on)} – ${fmtDate(c.ends_on)}`
  : `${c.repeats} weeks, ${fmtDate(c.starts_on)} – ${fmtDate(c.ends_on)}`;
const termTag = c => c.term_only ? "school terms only" : "";
const mondayOf = d => addDays(d, -((dowOf(d) + 6) % 7));
const shortDay = d => new Date(d + "T00:00:00").toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" });

// Who a class is for: kids, adults or certain ages, and certain grades. Check-in only lists those people.
// A student with no date of birth goes by their rank system (kids or adults), or is counted in.
function fitsClass(c, st, on = todayIso()) {
  const e = c?.eligibility; if (!e || !st) return true;
  const a = st.dob ? ageOn(st.dob, on) : null;
  const kid = a != null ? a < 18 : st.rank_system === "kids" ? true : st.rank_system === "adults" ? false : null;
  if (e.age === "kids" && kid === false) return false;
  if (e.age === "adults" && kid === true) return false;
  if (e.age === "ages" && a != null && ((e.min != null && a < e.min) || (e.max != null && a > e.max))) return false;
  if (e.belts?.length && !e.belts.includes(st.belt || "")) return false;
  return true;
}
function eligText(e) {
  if (!e) return "";
  const age = e.age === "kids" ? "Kids (under 18)" : e.age === "adults" ? "Adults (18+)"
    : e.age === "ages" ? (e.min != null && e.max != null ? `Ages ${e.min}–${e.max}` : e.min != null ? `Ages ${e.min}+` : e.max != null ? `Ages up to ${e.max}` : "") : "";
  const b = e.belts?.length ? (e.belts.length <= 3 ? e.belts.map(x => x || "No belt yet").join(", ") : `${e.belts.length} grades`) : "";
  return [age, b].filter(Boolean).join(" · ");
}
function eligFieldsHtml(c = {}) {
  const e = c.eligibility || {}, belts = allBelts(), picked = new Set(e.belts || []);
  return `<div class="elig"><input type="hidden" name="elig_prev" value="${esc(eligText(c.eligibility))}"><label>Who can come<select name="elig_age">${opt("", "Everyone", e.age || "")}${opt("kids", "Kids only (under 18)", e.age || "")}${opt("adults", "Adults only (18 and over)", e.age || "")}${opt("ages", "Certain ages", e.age || "")}</select></label>
    <div class="grid2 elig-ages"><label>From age<input type="number" name="elig_min" min="1" max="99" value="${esc(e.min ?? "")}" placeholder="e.g. 5"></label>
      <label>To age<input type="number" name="elig_max" min="1" max="99" value="${esc(e.max ?? "")}" placeholder="e.g. 12"></label></div>
    ${belts.length ? `<label class="inline-check"><input type="checkbox" name="elig_some" ${picked.size ? "checked" : ""}>Only certain grades</label>
    <div class="elig-belts day-pick" role="group" aria-label="Grades">${["", ...belts].map(b => `<label class="day-chip"><input type="checkbox" name="elig_belt" value="${esc(b)}" ${picked.has(b) ? "checked" : ""}><span>${esc(b || "No belt yet")}</span></label>`).join("")}</div>` : ""}
    <p class="note">Check-in only lists people this class is for. You can still show everyone if someone else turns up.</p></div>`;
}
function classFields(c = {}) {
  const kind = classKind(c);
  return `<label>Name<input name="name" required maxlength="80" value="${esc(c.name)}" placeholder="e.g. ${clubType().sample}"></label>
    <label>How often<select name="kind">${opt("weekly", "Every week", kind)}${opt("range", "Every week between two dates", kind)}${opt("once", "Once only (one-off)", kind)}${opt("times", "A set number of weeks", kind)}</select></label>
    <div class="cls-weekly"><span class="flabel">Days</span><div class="day-pick" role="group" aria-label="Days of the week">${[1, 2, 3, 4, 5, 6, 0].map(i => `<label class="day-chip"><input type="checkbox" name="days" value="${i}" ${(c._days || [c.weekday ?? 1]).includes(i) ? "checked" : ""}><span>${DAYS[i].slice(0, 3)}</span></label>`).join("")}</div>
      <p class="note cls-days-note">Tick every day this class runs, e.g. Mon, Wed and Fri. Each day shows on the timetable, and changes here apply to all of them.</p></div>
    <div class="grid2 cls-dated"><label><span class="cls-date-l">${kind === "times" ? "First class" : kind === "range" ? "From" : "Date"}</span><input type="date" name="starts_on" value="${esc(c.starts_on || "")}"></label>
      <label class="cls-times">Number of weeks<input type="number" name="repeats" min="2" max="52" value="${c.repeats >= 2 ? c.repeats : 4}"></label>
      <label class="cls-range">To<input type="date" name="ends_on" value="${esc(kind === "range" ? c.ends_on || "" : "")}"></label></div>
    <label class="inline-check cls-term"><input type="checkbox" name="term_only" ${c.term_only ? "checked" : ""}>School terms only (skip the school holidays)</label>
    <p class="note cls-term-note">Uses the ${esc(ctx?.school?.state || "NSW")} school holiday dates, so you don't have to cancel each week of the holidays. Your state is set in Settings › Fees and payments › Automatic billing.</p>
    <div class="grid2"><label>Start time<input type="time" name="start_time" required value="${esc((c.start_time || "17:00").slice(0, 5))}"></label>
      <label>Finish time<input type="time" name="end_time" value="${esc((c.end_time || "").slice(0, 5))}"></label></div>
    <div class="grid2"><label>Who it's for (optional)<input name="audience" maxlength="60" value="${esc(c.audience)}" placeholder="e.g. Kids 5–12"></label>
      ${kc14.ins.length ? `<label>Instructor<select name="instructor_id">${opt("", "Not set", "")}${kc14.ins.map(i => opt(i.id, i.name, c.instructor_id || (c.instructor ? "__other" : ""))).join("")}${opt("__other", "Someone else (type their name)", !c.instructor_id && c.instructor ? "__other" : "")}</select></label>`
        : `<label>Instructor (optional)<input name="instructor" maxlength="60" value="${esc(c.instructor)}" placeholder="e.g. ${egInstructor()}"></label>`}</div>
    ${kc14.ins.length ? `<label class="cls-ins-other">Instructor's name<input name="instructor" maxlength="60" value="${esc(c.instructor_id ? "" : c.instructor)}" placeholder="e.g. ${egInstructor()}"></label>`
      : isOwner() ? `<p class="note" style="margin-top:-4px">Add your instructors in <a href="#/settings/instructors">Settings › Instructors and pay</a> to pick them from a list.</p>` : ""}
    ${eligFieldsHtml(c)}
    <label>Note for the timetable (optional)<input name="notes" maxlength="200" value="${esc(c.notes)}" placeholder="e.g. Bring sparring gear"></label>
    ${kc14.locs.length ? `<label>Where<select name="location_id">${opt("", "Not set", "")}${kc14.locs.map(l => opt(l.id, l.name, c.location_id || (c.location_text ? "__other" : kc14.locs.length === 1 ? kc14.locs[0].id : ""))).join("")}${opt("__other", "Somewhere else (type the place)", c.location_text && !c.location_id ? "__other" : "")}</select></label>
      <label class="cls-where">Place or address<input name="location_text" maxlength="200" value="${esc(c.location_text || "")}" placeholder="e.g. Smith Park, 12 Main St"></label>`
      : `<label>Where (optional)<input name="location_text" maxlength="200" value="${esc(c.location_text || "")}" placeholder="e.g. Community hall, 12 Main St"></label>`}
    <div class="grid2"><label>Most students (optional)<input type="number" name="capacity" min="1" max="1000" value="${esc(c.capacity ?? "")}" placeholder="No limit"></label>
      <label class="inline-check" style="align-self:end"><input type="checkbox" name="booking" ${c.booking ? "checked" : ""}>Parents book a spot</label></div>
    <p class="note">With "Parents book a spot", parents see a Book button on the timetable. When the class is full they can join the waitlist, and move up by themselves if someone cancels.</p>
    <label class="inline-check"><input type="checkbox" name="counts_to_plan" ${c.counts_to_plan === false ? "" : "checked"}>Counts towards class plans and packs</label>
    <p class="note">Untick for sessions that shouldn't use up anyone's classes, like an open mat, a free holiday session or a grading.</p>`;
}
function bindClassFields(f) {
  const sync = () => { const k = f.kind.value;
    f.querySelector(".cls-weekly").hidden = k !== "weekly" && k !== "range"; f.querySelector(".cls-dated").hidden = k === "weekly";
    f.querySelector(".cls-times").hidden = k !== "times"; f.querySelector(".cls-range").hidden = k !== "range";
    f.querySelector(".cls-date-l").textContent = k === "times" ? "First class" : k === "range" ? "From" : "Date";
    f.starts_on.required = k !== "weekly"; f.starts_on.disabled = k === "weekly"; f.repeats.disabled = k !== "times";
    f.ends_on.required = k === "range"; f.ends_on.disabled = k !== "range";
    const term = k === "weekly" || k === "range"; f.querySelector(".cls-term").hidden = !term; f.querySelector(".cls-term-note").hidden = !term || !f.term_only.checked;
    if (f.instructor_id) { const o = f.instructor_id.value === "__other"; f.querySelector(".cls-ins-other").hidden = !o; f.instructor.disabled = !o; }
    if (f.location_id) f.querySelector(".cls-where").hidden = f.location_id.value !== "__other"; };
  f.location_id?.addEventListener("change", () => { sync(); if (f.location_id.value === "__other") f.location_text.focus(); });
  f.instructor_id?.addEventListener("change", () => { sync(); if (f.instructor_id.value === "__other") f.instructor.focus(); });
  f.term_only.addEventListener("change", sync);
  f.kind.addEventListener("change", sync); sync();
  const esync = () => { f.querySelector(".elig-ages").hidden = f.elig_age.value !== "ages";
    const bb = f.querySelector(".elig-belts"); if (bb) bb.hidden = !f.elig_some.checked; };
  f.elig_age.addEventListener("change", esync); f.elig_some?.addEventListener("change", esync); esync();
}
function classRec(f) {
  const k = f.kind.value;
  const r = { name: f.name.value.trim(), start_time: f.start_time.value, end_time: nullIfEmpty(f.end_time.value),
    audience: nullIfEmpty(f.audience.value), instructor: nullIfEmpty(f.instructor.disabled ? "" : f.instructor.value.trim()), notes: nullIfEmpty(f.notes.value),
    capacity: f.capacity.value ? Math.max(1, Math.min(1000, Number(f.capacity.value))) : null, booking: f.booking.checked,
    ...(f.counts_to_plan ? { counts_to_plan: f.counts_to_plan.checked } : {}) };
  { const age = f.elig_age.value, num = x => x === "" ? null : Math.max(1, Math.min(99, Math.round(Number(x))));
    const min = age === "ages" ? num(f.elig_min.value) : null, max = age === "ages" ? num(f.elig_max.value) : null;
    const belts = f.elig_some?.checked ? [...f.querySelectorAll('input[name="elig_belt"]:checked')].map(x => x.value) : [];
    if (age === "ages" && min == null && max == null) throw new Error("Enter the ages this class is for");
    if (min != null && max != null && max < min) throw new Error("The 'to' age must be the same or older than the 'from' age");
    if (f.elig_some?.checked && !belts.length) throw new Error("Tick the grades this class is for");
    r.eligibility = age || belts.length ? { ...(age ? { age } : {}), ...(min != null ? { min } : {}), ...(max != null ? { max } : {}), ...(belts.length ? { belts } : {}) } : null; }
    // The "Who it's for" label follows these settings unless it was typed by hand.
    if (!r.audience || r.audience === f.elig_prev.value) r.audience = eligText(r.eligibility) || null;
  const where = f.location_id ? f.location_id.value : "";
  r.location_id = where && where !== "__other" ? where : null;
  r.location_text = (!f.location_id || where === "__other") ? nullIfEmpty(f.location_text.value.trim()) : null;
  if (f.instructor_id) {
    const v = f.instructor_id.value;
    if (v === "__other") { r.instructor_id = null; if (!r.instructor) throw new Error("Type the instructor's name"); }
    else { r.instructor_id = v || null; r.instructor = v ? kc14.ins.find(i => i.id === v)?.name || null : null; }
  }
  if (r.end_time && r.end_time <= r.start_time) throw new Error("Finish time must be after the start time");
  r.term_only = (k === "weekly" || k === "range") && f.term_only.checked;
  const days = [...f.querySelectorAll('input[name="days"]:checked')].map(x => Number(x.value));
  if ((k === "weekly" || k === "range") && !days.length) throw new Error("Tick at least one day");
  r._days = k === "weekly" || k === "range" ? days : null;
  if (k === "weekly") Object.assign(r, { weekday: days[0], starts_on: null, ends_on: null, repeats: null });
  else if (k === "range") {
    const a = f.starts_on.value, b = f.ends_on.value;
    if (!a || !b) throw new Error("Choose the first and last dates");
    if (b < a) throw new Error("The last date must be after the first date");
    if (a === b) throw new Error("For a single date, choose Once only");
    for (const wd of days) {
      let first = a; while (dowOf(first) !== wd && first <= b) first = addDays(first, 1);
      if (first > b) throw new Error(`There's no ${DAYS[wd]} between those dates`);
    }
    Object.assign(r, { weekday: days[0], starts_on: a, ends_on: b, repeats: null });
  } else {
    if (!f.starts_on.value) throw new Error("Choose the date");
    const n = k === "once" ? 1 : Math.max(2, Math.min(52, Number(f.repeats.value) || 2));
    Object.assign(r, { weekday: dowOf(f.starts_on.value), starts_on: f.starts_on.value, ends_on: addDays(f.starts_on.value, 7 * (n - 1)), repeats: n });
  }
  return r;
}
// A class that runs on several days (Mon, Wed, Fri) is stored as one class per day, linked by series_id,
// so check-in, bookings and billing work exactly as before. Editing one edits them all.
async function classSiblings(c) {
  if (!c?.id) return [];
  if (!c.series_id) return [c];
  const rows = await q(sb.from("classes").select("*").eq("series_id", c.series_id).eq("active", true));
  return rows.length ? rows : [c];
}
async function classSheet(c, after) {
  const isNew = !c?.id;
  const sibs = isNew ? [] : await classSiblings(c);
  const shown = c ? { ...c, _days: sibs.length ? [...new Set(sibs.map(x => x.weekday))] : [c.weekday] } : { start_time: "17:00", end_time: "18:00" };
  const dayNames = sibs.length > 1 ? sibs.map(x => DAYS[x.weekday].slice(0, 3)).join(", ") : "";
  const f = sheet(isNew ? "Add a class" : `Edit ${c.name}`, `${classFields(shown)}
    ${isNew ? "" : `<div class="actions"><button type="button" class="btn ghost small" data-post>📣 Post to socials</button><button type="button" class="btn danger small" data-rm>Remove class${dayNames ? ` (${dayNames})` : ""}</button></div>`}`, async f => {
    const r = classRec(f), days = r._days; delete r._days;
    if (!days) {   // a dated class (once only, or a set number of weeks): one row
      if (isNew) await q(sb.from("classes").insert(r));
      else { await q(sb.from("classes").update({ ...r, series_id: null }).eq("id", c.id));
        const extra = sibs.filter(x => x.id !== c.id); if (extra.length) await q(sb.from("classes").update({ active: false }).in("id", extra.map(x => x.id))); }
      toast(isNew ? "Class added" : "Class saved"); return after?.();
    }
    const series = days.length > 1 ? (c?.series_id || crypto.randomUUID()) : (sibs.length > 1 ? c.series_id : null);
    const byDay = new Map(sibs.map(x => [x.weekday, x]));
    const gone = sibs.filter(x => !days.includes(x.weekday));
    if (gone.length && !confirm(`Take ${gone.map(x => DAYS[x.weekday]).join(" and ")} off the timetable? Past attendance is kept.`)) return false;
    for (const wd of days) {
      const row = { ...r, weekday: wd, series_id: series }, have = byDay.get(wd);
      if (have) await q(sb.from("classes").update(row).eq("id", have.id)); else await q(sb.from("classes").insert(row));
    }
    if (gone.length) await q(sb.from("classes").update({ active: false }).in("id", gone.map(x => x.id)));
    toast(isNew ? (days.length > 1 ? `Class added on ${days.length} days` : "Class added") : "Class saved"); after?.();
  }, isNew ? "Add class" : "Save class");
  bindClassFields(f);
  f.querySelector("[data-rm]")?.addEventListener("click", guard(async () => {
    if (!confirm(`Remove this class${dayNames ? ` on ${dayNames}` : ""} from the timetable? Past attendance is kept.`)) return;
    await q(sb.from("classes").update({ active: false }).in("id", (sibs.length ? sibs : [c]).map(x => x.id))); f.closest(".sheet-wrap").remove(); toast("Class removed"); after?.();
  }));
  f.querySelector("[data-post]")?.addEventListener("click", () => { f.closest(".sheet-wrap").remove(); postClass(c); });
}

/* ---------- timetable: a week at a time (timetableHtml is in the build 14 block) ---------- */
const weekNav = ws => `<div class="tt-nav"><button type="button" class="btn ghost small" data-wk="-7" aria-label="Previous week">‹</button>
  <span class="tt-range">${esc(shortDay(ws))} – ${esc(shortDay(addDays(ws, 6)))}</span><button type="button" class="btn ghost small" data-wk="7" aria-label="Next week">›</button>
  ${ws !== mondayOf(todayIso()) ? `<button type="button" class="linkbtn" data-wk="0">This week</button>` : ""}</div>`;
// The week as text, for a post.
function timetableText(classes, ws, school) {
  const days = [0, 1, 2, 3, 4, 5, 6].map(i => addDays(ws, i)).map(d => [d, classes.filter(c => runsOn(c, d)).sort((a, b) => a.start_time.localeCompare(b.start_time))]).filter(([, l]) => l.length);
  return `🥋 ${school} timetable: ${shortDay(ws)} – ${shortDay(addDays(ws, 6))}\n\n` + days.map(([d, l]) => `${new Date(d + "T00:00:00").toLocaleDateString("en-AU", { weekday: "long" })}\n` +
    l.map(c => `• ${fmtTime(c.start_time)}${c.end_time ? "–" + fmtTime(c.end_time) : ""} ${c.name}${c.audience ? ` (${c.audience})` : ""}${classKind(c) === "once" ? " – one-off!" : ""}`).join("\n")).join("\n\n");
}
// The week as a square picture, for Instagram and Facebook.
function timetableImage(classes, ws, school) {
  const W = 1080, cv = document.createElement("canvas"); cv.width = W; cv.height = W;
  const g = cv.getContext("2d"), F = "'Helvetica Neue', Arial, sans-serif";
  g.fillStyle = "#14161c"; g.fillRect(0, 0, W, W);
  g.fillStyle = "#e63946"; g.fillRect(0, 0, W, 14);
  g.fillStyle = "#ffffff"; g.font = `700 52px ${F}`; g.textAlign = "left"; g.fillText(school.slice(0, 32), 60, 100);
  g.fillStyle = "#9aa0a6"; g.font = `400 34px ${F}`; g.fillText(`Timetable · ${shortDay(ws)} – ${shortDay(addDays(ws, 6))}`, 60, 152);
  let y = 220; const rows = [0, 1, 2, 3, 4, 5, 6].map(i => addDays(ws, i)).map(d => [d, classes.filter(c => runsOn(c, d)).sort((a, b) => a.start_time.localeCompare(b.start_time))]).filter(([, l]) => l.length);
  const lines = rows.reduce((n, [, l]) => n + l.length + 1, 0), step = Math.min(56, (W - y - 60) / Math.max(1, lines));
  rows.forEach(([d, l]) => {
    g.fillStyle = "#e63946"; g.font = `700 ${Math.round(step * 0.62)}px ${F}`; g.fillText(new Date(d + "T00:00:00").toLocaleDateString("en-AU", { weekday: "long" }).toUpperCase(), 60, y); y += step;
    l.forEach(c => { g.fillStyle = "#ffffff"; g.font = `600 ${Math.round(step * 0.58)}px ${F}`; g.fillText(`${fmtTime(c.start_time)}${c.end_time ? "–" + fmtTime(c.end_time) : ""}`, 80, y);
      g.font = `400 ${Math.round(step * 0.58)}px ${F}`; g.fillText(`${c.name}${c.audience ? "  ·  " + c.audience : ""}${classKind(c) === "once" ? "  ·  one-off" : ""}`.slice(0, 48), 330, y); y += step; });
  });
  return new Promise(r => cv.toBlob(r, "image/png"));
}
// A simple square card (title and a few lines) for posts without a picture.
// A coloured circle with someone's initials (the colour stays the same for each person).
const AV_HUES = ["h-blue", "h-purple", "h-teal", "h-green", "h-amber", "h-red", "h-pink"];
function initialsAv(s) {
  const n = `${s.first_name || ""} ${s.last_name || ""}`.trim(), ini = n.split(/\s+/).map(w => w[0] || "").join("").slice(0, 2).toUpperCase() || "?";
  let h = 0; for (const ch of String(s.id || n)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `<span class="av ${AV_HUES[h % AV_HUES.length]}" aria-hidden="true">${esc(ini)}</span>`;
}
function textCardImage(title, lines = []) {
  const W = 1080, cv = document.createElement("canvas"); cv.width = W; cv.height = W;
  const g = cv.getContext("2d"), F = "'Helvetica Neue', Arial, sans-serif", school = ctx.school.name;
  g.fillStyle = "#14161c"; g.fillRect(0, 0, W, W); g.fillStyle = "#e63946"; g.fillRect(0, W - 18, W, 18);
  g.fillStyle = "#9aa0a6"; g.font = `600 36px ${F}`; g.textAlign = "center"; g.fillText(school.toUpperCase().slice(0, 40), W / 2, 120);
  const wrap = (t, px, max) => { g.font = `700 ${px}px ${F}`; const out = []; let cur = ""; String(t).split(/\s+/).forEach(w => { const tr = cur ? cur + " " + w : w; if (g.measureText(tr).width > max && cur) { out.push(cur); cur = w; } else cur = tr; }); if (cur) out.push(cur); return out; };
  const tl = wrap(title, 76, W - 160).slice(0, 4); let y = 380 - tl.length * 40;
  g.fillStyle = "#ffffff"; tl.forEach(l => { g.font = `700 76px ${F}`; g.fillText(l, W / 2, y); y += 92; });
  y += 30; g.fillStyle = "#c8ccd4";
  lines.slice(0, 6).forEach(l => { g.font = `400 40px ${F}`; wrap(l, 40, W - 200).slice(0, 2).forEach(x => { g.font = `400 40px ${F}`; g.fillText(x, W / 2, y); y += 54; }); });
  return new Promise(r => cv.toBlob(r, "image/png"));
}

// Training › Classes: a list, or the timetable. Staff can add and edit.
let ttWeek = null;
async function viewClasses() {
  const v = loading();
  const [all] = await Promise.all([q(sb.from("classes").select("*").eq("active", true)), loadClassExtras()]);
  let mode = "list", wk = { cancels: [], counts: [] }, loc = "";
  const shown = () => loc ? all.filter(c => c.location_id === loc) : all;
  const loadWk = async () => { wk = await loadWeekExtras(ttWeek, addDays(ttWeek, 6)); };
  try { mode = localStorage.getItem("cls-view") || "list"; } catch { /* ignore */ }
  ttWeek = ttWeek || mondayOf(todayIso());
  await loadWk();
  const draw = () => {
    const today = todayIso(), all = shown(), weekly = all.filter(c => classKind(c) === "weekly").sort((a, b) => a.weekday - b.weekday || a.start_time.localeCompare(b.start_time));
    const special = all.filter(c => classKind(c) !== "weekly").sort((a, b) => a.starts_on.localeCompare(b.starts_on) || a.start_time.localeCompare(b.start_time));
    const upcoming = special.filter(c => classCurrent(c, today)), finished = special.filter(c => !classCurrent(c, today));
    const row = c => `<button type="button" class="row cls" data-cls="${c.id}"><span class="cls-time">${fmtTime(c.start_time).replace(/(am|pm)$/, "<small>$1</small>")}</span><span class="cls-t"><strong>${esc(c.name)}</strong>${c.audience ? ` <span class="tag">${esc(c.audience)}</span>` : ""}
      <span class="sub">${classKind(c) === "weekly" ? (c.end_time ? `Until ${fmtTime(c.end_time)} · ${fmtHours(classLength(c))}` : `<span style="color:var(--warn)">Add a finish time</span>`)
        : `${esc(classDates(c))} ${fmtTime(c.start_time)}${c.end_time ? " – " + fmtTime(c.end_time) + ` (${fmtHours(classLength(c))})` : ` · <span style="color:var(--warn)">add a finish time</span>`}`}${c.location_text ? " · 📍 " + esc(c.location_text) : c.location_id && kc14.locs.length > 1 ? " · 📍 " + esc(locName(c.location_id)) : ""}${c.capacity ? ` · up to ${c.capacity}` : ""}${c.booking ? " · 📌 booking" : ""}${c.instructor ? " · " + esc(c.instructor) : ""}${c.term_only ? " · 🏫 " + termTag(c) : ""}${c.counts_to_plan === false ? " · not counted in plans" : ""}</span></span><span class="muted">Edit</span></button>`;
    v.innerHTML = `${trainNav("classes")}${tipHtml("classes", "Tap a class to edit it. A class can run on several days: tick Mon, Wed and Fri in one go. To cancel a single date or set who's teaching, tap it on the timetable.")}
      <div class="hrow-wrap"><div class="seg" id="cls-mode" role="group" aria-label="View">${[["list", "List"], ["timetable", "Timetable"]].map(([k, l]) => `<button type="button" data-mode="${k}" class="${mode === k ? "on" : ""}">${l}</button>`).join("")}</div>
        <div class="actions" style="margin:0"><button type="button" class="btn small" id="cls-add">+ Add a class</button></div></div>
      ${locSeg(kc14.locs, loc)}
      ${mode === "timetable" ? `${weekNav(ttWeek)}${timetableHtml(all, ttWeek, { editable: true, ...wk, locs: kc14.locs })}
        <div class="actions" style="margin-top:12px"><button type="button" class="btn ghost small" id="tt-post">📣 Post this week's timetable</button><a class="btn ghost small" href="#/members/timetable">See what parents see</a></div>
        <p class="note">Tap a class to see bookings, cancel that date, or change who's teaching. Parents see this timetable on their members page.</p>`
      : `<h2>Weekly classes</h2>${weekly.length ? [1, 2, 3, 4, 5, 6, 0].filter(d => weekly.some(c => c.weekday === d)).map(d => `<h3 class="sec-h day-h${d === new Date().getDay() ? " is-today" : ""}">${DAYS[d]}${d === new Date().getDay() ? ` <span class="pill">Today</span>` : ""}</h3>
          <div class="list">${weekly.filter(c => c.weekday === d).map(row).join("")}</div>`).join("") : `<p class="muted">No weekly classes yet.</p>`}
        <h2>One-off and short-run classes</h2>${desc("Holiday classes, a 4-week beginners course, or every Monday between two dates. They show on the timetable only on their dates. For seminars and competitions, use Events.")}
        <div class="list">${upcoming.map(row).join("") || `<p class="muted">None coming up. Add one with + Add a class › How often.</p>`}</div>
        ${finished.length ? `<details class="card"><summary>Finished (${finished.length})</summary><div class="list" style="margin-top:10px">${finished.map(row).join("")}</div></details>` : ""}
        <p class="note">Finish times are used to add up each student's total training time.</p>`}`;
  };
  v.onclick = guard(async e => {
    const m = e.target.closest("[data-mode]"); if (m) { mode = m.dataset.mode; try { localStorage.setItem("cls-view", mode); } catch { /* ignore */ } return draw(); }
    const l = e.target.closest("[data-loc]"); if (l) { loc = l.dataset.loc; return draw(); }
    const w = e.target.closest("[data-wk]"); if (w) { ttWeek = w.dataset.wk === "0" ? mondayOf(todayIso()) : addDays(ttWeek, Number(w.dataset.wk)); await loadWk(); return draw(); }
    if (e.target.closest("#cls-add")) return classSheet(null, route);
    const live = shown();
    if (e.target.closest("#tt-post")) return socialSheet({ title: "Post this week's timetable", text: timetableText(live, ttWeek, ctx.school.name), image: () => timetableImage(live, ttWeek, ctx.school.name), file: "Timetable" });
    const c = e.target.closest("[data-cls]"); if (!c) return;
    const cls = all.find(x => x.id === c.dataset.cls);
    if (c.dataset.date) return classDateSheet(cls, c.dataset.date, async () => { await loadWk(); draw(); });
    classSheet(cls, route);
  });
  draw();
}
function postClass(c) {
  const when = (classKind(c) === "weekly" ? `Every ${DAYS[c.weekday]}` : classKind(c) === "once" ? new Date(c.starts_on + "T00:00:00").toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long" }) : classDates(c)) + (c.term_only ? " (school terms)" : "");
  const time = `${fmtTime(c.start_time)}${c.end_time ? " – " + fmtTime(c.end_time) : ""}`;
  socialSheet({ title: `Post ${c.name}`, file: c.name,
    text: `🥋 ${c.name}${c.audience ? ` (${c.audience})` : ""}\n📅 ${when}\n🕔 ${time}${c.instructor ? `\n👤 With ${c.instructor}` : ""}${c.notes ? `\n\n${c.notes}` : ""}\n\nSee you on the mat at ${ctx.school.name}!`,
    image: () => textCardImage(c.name, [when, time, c.audience || ""].filter(Boolean)) });
}

/* ---------- post to socials: copy the words, open the app, paste ---------- */
const SOCIALS = [["facebook", "Facebook", "Your page link, e.g. facebook.com/johnsmithmartialarts"], ["instagram", "Instagram", "Your handle, e.g. @johnsmithmartialarts"],
  ["tiktok", "TikTok", "Your handle, e.g. @johnsmithmartialarts"], ["x", "X (Twitter)", "Your handle, e.g. @johnsmithmartialarts"], ["youtube", "YouTube", "Your channel link"]];
const handleOf = v => String(v || "").trim().replace(/^https?:\/\/(www\.)?[^/]+\//, "").replace(/^@/, "").replace(/\/.*$/, "");
function socialUrl(k, v, text) {
  const val = String(v || "").trim();
  if (k === "facebook") return /^https?:/.test(val) ? val : val ? "https://www.facebook.com/" + handleOf(val) : "https://www.facebook.com/";
  if (k === "instagram") return "https://www.instagram.com/" + (val ? handleOf(val) + "/" : "");
  if (k === "tiktok") return "https://www.tiktok.com/upload";
  if (k === "x") return "https://x.com/intent/post?text=" + encodeURIComponent(text.slice(0, 270));
  if (k === "youtube") return /^https?:/.test(val) ? val : "https://studio.youtube.com/";
  return val;
}
// opts: { title, text, image: () => Promise<Blob>, file (name), consent (mentions a student) }
async function socialSheet({ title = "Post to socials", text, image, file = "post", consent = false }) {
  const so = ctx.school.socials || {};
  const extra = [so.add_trial && !text.includes("#/trial/") ? `Book a free trial: ${location.origin + location.pathname}#/trial/${ctx.school.id}` : "", so.hashtags || ""].filter(Boolean).join("\n\n");
  const full = text + (extra ? "\n\n" + extra : "");
  const nets = SOCIALS.filter(([k]) => so[k]);
  const f = sheet(title, `
    ${consent ? `<p class="note warn-note">⚠ Only post a student's name or photo if their family agreed (for example the photo question on your membership form).</p>` : ""}
    <label>Your post (change anything you like)<textarea name="text" rows="9">${esc(full)}</textarea></label>
    ${image ? `<div class="post-img"><p class="muted">Making the picture…</p></div>` : ""}
    <div class="post-btns">
      ${navigator.share ? `<button type="button" class="btn" data-share>Share… (pick the app)</button>` : ""}
      ${(nets.length ? nets : [["facebook", "Facebook"], ["instagram", "Instagram"]]).map(([k, l]) => `<button type="button" class="btn ghost" data-net="${k}">Copy and open ${l}</button>`).join("")}
      <button type="button" class="btn ghost" data-copy-post>Copy the words</button>${image ? `<button type="button" class="btn ghost" data-save-img>Save the picture</button>` : ""}</div>
    <p class="note">${nets.length ? "" : `Add your pages in Settings › Social media and they'll show here. `}The words are copied for you: open the app, start a post and paste.${image ? " Add the saved picture to the post." : ""}</p>`, () => false, "Done");
  f.querySelector("[type=submit]").remove(); f.querySelector("[data-close]").textContent = "Close";
  let blob = null;
  if (image) image().then(b => { blob = b; const box = f.querySelector(".post-img"); if (box && b) box.innerHTML = `<img src="${URL.createObjectURL(b)}" alt="Picture for the post">`; });
  const words = () => f.text.value;
  const save = () => { if (!blob) return; const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `${String(file).replace(/[^\p{L}\p{N} ._-]/gu, "").trim() || "post"}.png`; document.body.appendChild(a); a.click(); a.remove(); };
  const copyWords = async () => { try { await navigator.clipboard.writeText(words()); return true; } catch { return false; } };
  f.addEventListener("click", guard(async e => {
    if (e.target.closest("[data-share]")) {
      const files = blob ? [new File([blob], `${file}.png`, { type: "image/png" })] : [];
      await copyWords();
      try { await navigator.share(files.length && navigator.canShare?.({ files }) ? { text: words(), files } : { text: words() }); } catch { /* cancelled */ }
      return;
    }
    const n = e.target.closest("[data-net]");
    if (n) { const ok = await copyWords(); if (blob && n.dataset.net !== "x") save(); window.open(socialUrl(n.dataset.net, so[n.dataset.net], words()), "_blank", "noopener"); toast(ok ? "Copied. Start a post and paste it in." : "Copy the words above, then paste them into your post."); return; }
    if (e.target.closest("[data-copy-post]")) { toast((await copyWords()) ? "Copied. Paste it into your post." : "Select the words above and copy them.", false); return; }
    if (e.target.closest("[data-save-img]")) save();
  }));
}

/* ---------- payments ---------- */
let billPrefill = null;   // students picked on the Payments board to invoice next

// What automatic billing will email next: invoices waiting to go out, new invoices for each billing period, and reminders.
async function drawSchedule(el) {
  if (!el) return;
  const { data: p, error } = await sb.rpc("kc_billing_preview", { p_days: 200 });
  const sub = el.querySelector("small");
  if (error || !p) { sub.textContent = "Couldn't load the schedule right now."; return; }
  const n = (k, w) => `${k} ${w}${k === 1 ? "" : "s"}`, auto = p.mode === "auto", tomorrow = addDays(todayIso(), 1);
  if (p.mode === "off") { sub.innerHTML = `Automatic billing is off, so invoices are only emailed when you send them. <a href="#/settings/fees">Turn it on</a>`; return; }
  if (!p.active) { sub.textContent = `Paused: automatic billing only runs while your ${APP} subscription is active.`; return; }
  const items = [];
  if (p.unsent?.count) items.push({ on: tomorrow, t: `${n(p.unsent.count, "invoice")} waiting to be emailed`, s: money(p.unsent.total) });
  (p.runs || []).forEach(r => items.push({ on: r.on, t: auto ? `${r.label}: ${n(r.count, "invoice")} emailed` : `${r.label}: ${n(r.count, "draft invoice")} for you to check`,
    s: `${money(r.total)} · due ${fmtDate(r.due)}${auto ? "" : " · nothing is emailed until you send them"}`, names: r.names || [],
    warn: r.no_fee ? `${n(r.no_fee, "member")} with no fee set won't get one` : "" }));
  if (p.reminders) (p.reminders_due || []).forEach(x => items.push({ on: x.on, t: `${n(x.count, "reminder")} for overdue invoices`, s: "Only if still unpaid and the parent hasn't said they've paid" }));
  items.sort((a, b) => a.on.localeCompare(b.on));
  sub.innerHTML = `Emails go out each morning at about 8am${p.who === "selected" ? ", to members set to automatic invoicing" : ""}. <a href="#/settings/fees">Change</a>`;
  const row = (x, i) => `<div class="sched-row"><span class="sched-d">${esc(x.on === tomorrow ? "Tomorrow" : shortDay(x.on))}</span><div class="sched-m"><b>${esc(x.t)}</b><small>${esc(x.s)}</small>
    ${x.warn ? `<small class="hc-warn">⚠ ${esc(x.warn)}</small>` : ""}
    ${x.names?.length ? `<details><summary>Who (${x.names.length})</summary><p class="muted">${esc(x.names.join(", "))}</p></details>` : ""}</div></div>`;
  const empty = p.who === "selected" && !(p.runs || []).length
    ? `<p class="muted">Nothing scheduled. Nobody is set to automatic invoicing yet: turn it on for members in People, or bill everyone in <a href="#/settings/fees">Settings</a>.</p>`
    : `<p class="muted">Nothing scheduled in the next few months.</p>`;
  const list = document.createElement("div"); list.className = "sched-list"; el.appendChild(list);
  const draw = all => { list.innerHTML = items.length ? items.slice(0, all ? 40 : 3).map(row).join("")
    + (items.length > 3 && !all ? `<button type="button" class="linkbtn" data-sched-all>Show all ${items.length}</button>` : "") : empty;
    list.querySelector("[data-sched-all]")?.addEventListener("click", () => draw(true)); };
  draw(false);
}
async function viewPayments() {
  const v = loading();
  const [invs, students] = await Promise.all([
    fetchAll(() => sb.from("invoices").select(INV_SEL).order("issued_on", { ascending: false }).order("number", { ascending: false })),
    fetchAll(() => sb.from("students").select("id,first_name,last_name,family_id,active").eq("active", true).order("first_name").order("id"))
  ]);
  const today = todayIso(), monthStart = today.slice(0, 8) + "01";
  const real = invs.filter(i => !i.draft), drafts = invs.filter(i => i.draft);
  const unsent = real.filter(i => !i.paid_on && !i.emailed_at);

  // Billing periods that have invoices, newest first
  const periods = [...new Map(invs.filter(i => i.period_key).map(i => [i.period_key, { key: i.period_key, label: i.period_label || i.period_key, start: i.period_start || i.issued_on }])).values()]
    .sort((a, b) => String(b.start).localeCompare(String(a.start)));
  let period = periods[0]?.key || "", boardFilter = "unpaid", filter = "unpaid", term = "", selecting = false, shown = [];
  const sel = new Set();

  const unpaid = real.filter(i => !i.paid_on), overdue = unpaid.filter(i => invStatus(i) === "overdue");
  const got = real.filter(i => i.paid_on && i.paid_on >= monthStart);
  const claims = unpaid.filter(i => i.parent_paid_at), bankOn = hasBankPay(ctx.school);
  v.innerHTML = `<div class="stat">Owing <b>${money(sum(unpaid))}</b> (${unpaid.length}) · Overdue <b>${money(sum(overdue))}</b> (${overdue.length}) · Received this month <b>${money(sum(got))}</b></div>
    ${bankOn ? "" : `<div class="card bankcard"><div class="bk-head"><span class="trow-ic h-green">${ico("card")}</span><div><b>Get paid with no fees</b>
      <small>Add your PayID or bank details in <a href="#/settings/fees">Settings › Fees and payments</a>. Parents pay straight into your account, then tap "I've paid" so you know to check.</small></div>
      <a class="btn small" href="#/settings/fees">Set up</a></div></div>`}
    ${claims.length ? `<div class="card bankcard"><div class="bk-head"><span class="trow-ic h-green">${ico("check")}</span><div><b>Parents who say they've paid (${claims.length})</b>
      <small>Check the money is in your bank account, then mark it paid.</small></div>
      ${claims.length > 1 ? `<button type="button" class="btn small" id="claims-all">Mark all ${claims.length} paid</button>` : ""}</div>
      <div class="claims">${claims.map(i => `<div class="claim-row"><a href="#/invoice/${i.id}"><b>${esc(payerOf(i).name)}</b> · ${invNo(i)} · ${money(i.amount)}<span class="sub muted">Said paid ${fmtDate(i.parent_paid_at)}</span></a>
        <button type="button" class="btn small ghost" data-claim="${i.id}">It's in: mark paid</button></div>`).join("")}</div></div>` : ""}
    <div class="card schedcard" id="sched"><div class="bk-head"><span class="trow-ic h-blue">${ico("mail")}</span><div><b>Scheduled emails</b><small class="muted">Loading…</small></div></div></div>
    <div class="actions" style="margin-bottom:12px"><a class="btn" href="#/bill">+ Create invoices</a><a class="btn ghost" href="#/shop">🛍 Shop</a>
      ${unsent.length ? `<button class="btn ghost" id="send-unsent">Email ${unsent.length} unsent</button>` : ""}</div>
    ${drafts.length ? `<div class="card notice"><p><strong>${drafts.length} draft invoice${drafts.length > 1 ? "s" : ""}</strong> prepared by automatic billing, waiting for you to check (${money(sum(drafts))}).</p>
      <div class="actions" style="margin-top:10px"><button class="btn small" id="drafts-send">Send all drafts</button><button class="btn ghost small" id="drafts-view">Review them</button></div></div>` : ""}
    ${head("h3", "Who's paid", "payboard", "")}
    ${periods.length ? `<div class="card"><label style="margin-top:0">Billing period<select id="pb-period">${periods.map(x => opt(x.key, x.label, period)).join("")}</select></label>
      <div class="seg" id="pb-seg" role="group" aria-label="Show"></div><div id="pb-list"></div></div>`
      : `<div class="card"><p class="muted">Invoices you create from now on are grouped by billing period here, showing who has paid, who hasn't, and who hasn't been invoiced.</p></div>`}
    <h3>All invoices</h3>
    <div class="seg" id="p-seg" role="group" aria-label="Show">${[["unpaid","Unpaid"],["overdue","Overdue"],["unsent","Not emailed"],["paid","Paid"],["draft","Drafts"],["all","All"]].map(([k,l]) => `<button type="button" data-f="${k}">${l}</button>`).join("")}</div>
    ${tipHtml("pay-select", "Tap <b>Select</b> to pick several invoices, then email them, send reminders or mark them paid together.")}
    <div class="bar"><input type="search" id="p-q" placeholder="Search name or invoice" aria-label="Search invoices"><span id="sel-slot"></span></div>
    <div class="list" id="p-list"></div>`;

  const ca = document.getElementById("claims-all");
  if (ca) ca.onclick = guard(async () => { if (!confirm(`Mark ${claims.length} invoices paid? Check the money is in your bank first.`)) return;
    await q(sb.from("invoices").update({ paid_on: todayIso(), method: "Bank transfer" }).in("id", claims.map(i => i.id)).is("paid_on", null)); toast(`${claims.length} invoices marked paid`); route(); });
  drawSchedule(document.getElementById("sched"));
  v.querySelectorAll("[data-claim]").forEach(b => b.onclick = guard(async () => { await q(sb.from("invoices").update({ paid_on: todayIso(), method: "Bank transfer" }).eq("id", b.dataset.claim)); toast("Marked paid"); route(); }));
  // ---- who's paid board ----
  function drawBoard() {
    if (!periods.length) return;
    const pi = invs.filter(i => i.period_key === period);
    const famInv = new Map(), stuInv = new Map();
    pi.forEach(i => { if (i.family_id) famInv.set(i.family_id, i); if (i.student_id) stuInv.set(i.student_id, i); });
    const rows = students.map(s => {
      const i = stuInv.get(s.id) || (s.family_id && famInv.get(s.family_id));
      const st = !i ? "none" : i.draft ? "draft" : i.paid_on ? "paid" : invStatus(i) === "overdue" ? "overdue" : "unpaid";
      return { s, i, st };
    });
    const c = k => rows.filter(r => k === "unpaid" ? ["unpaid", "overdue"].includes(r.st) : r.st === k).length;
    const chips = [["unpaid", `Not paid ${c("unpaid")}`], ["paid", `Paid ${c("paid")}`], ["none", `Not invoiced ${c("none")}`], ...(c("draft") ? [["draft", `Draft ${c("draft")}`]] : []), ["all", "Everyone"]];
    document.getElementById("pb-seg").innerHTML = chips.map(([k, l]) => `<button type="button" data-b="${k}" class="${k === boardFilter ? "on" : ""}">${l}</button>`).join("");
    const list = rows.filter(r => boardFilter === "all" || (boardFilter === "unpaid" ? ["unpaid", "overdue"].includes(r.st) : r.st === boardFilter));
    const tag = { paid: `<span class="tag ok">Paid</span>`, unpaid: `<span class="tag">Not paid</span>`, overdue: `<span class="tag warn">Overdue</span>`, none: `<span class="tag off">Not invoiced</span>`, draft: `<span class="tag new">Draft</span>` };
    document.getElementById("pb-list").innerHTML = (list.map(({ s, i, st }) => `<${i ? `a href="#/invoice/${i.id}"` : "div"} class="hist" style="text-decoration:none"><span>${esc(fullName(s))}${i && i.family_id ? ` <span class="muted">(family)</span>` : ""}</span>
        <span>${i ? money(i.amount) + " " : ""}${tag[st]}</span></${i ? "a" : "div"}>`).join("") || `<p class="muted">Nobody here.</p>`)
      + (boardFilter === "none" && list.length ? `<button type="button" class="btn small" id="pb-bill" style="margin-top:12px">Invoice these ${list.length}</button>` : "")
      + (boardFilter === "unpaid" && list.some(r => r.i && !r.i.draft) ? `<button type="button" class="btn ghost small" id="pb-remind" style="margin-top:12px">Email a reminder to these ${list.filter(r => r.i && !r.i.draft).length}</button>` : "");
    const pb = document.getElementById("pb-bill");
    if (pb) pb.onclick = () => { billPrefill = { studentIds: list.map(r => r.s.id) }; location.hash = "#/bill"; };
    const pr = document.getElementById("pb-remind");
    if (pr) pr.onclick = guard(async () => {
      const ids = [...new Set(list.filter(r => r.i && !r.i.draft).map(r => r.i.id))];
      if (!confirm(`Email a payment reminder for ${ids.length} invoice${ids.length > 1 ? "s" : ""}?`)) return;
      if (reportSend(await emailInvoices(ids, true))) route();
    });
  }

  // ---- invoice list ----
  const list = document.getElementById("p-list");
  const match = { unpaid: i => !i.paid_on && !i.draft, overdue: i => !i.draft && invStatus(i) === "overdue", unsent: i => !i.paid_on && !i.draft && !i.emailed_at,
    paid: i => !!i.paid_on, draft: i => i.draft, all: () => true };
  function draw() {
    document.querySelectorAll("#p-seg button").forEach(b => b.classList.toggle("on", b.dataset.f === filter));
    const t = term.toLowerCase();
    const rows = shown = invs.filter(match[filter]).filter(i => { const p = payerOf(i);
      return !t || (p.name + " " + p.sub).toLowerCase().includes(t) || invNo(i).toLowerCase().includes(t) || i.description.toLowerCase().includes(t); });
    document.getElementById("sel-slot").innerHTML = selectToggle(selecting);
    bulkBar(selecting ? sel.size : 0, [["email","Email"],["remind","Send reminder"],["paid","Mark paid"],["due","Change due date"],["delete","Delete"],["clear","Clear"]], guard(async k => bulkInvoices(k)));
    if (!invs.length) { list.innerHTML = `<div class="empty"><h2>No invoices yet</h2><p>Create invoices for a month, a school term, or a number of weeks or classes.</p><a class="btn" href="#/bill">Create invoices</a></div>`; return; }
    list.innerHTML = (selecting ? `<p class="stat"><button type="button" class="linkbtn" id="sel-all">${rows.length && rows.every(x => sel.has(x.id)) ? "Unselect all shown" : `Select all ${rows.length} shown`}</button></p>` : "") + (rows.map(i => {
      const p = payerOf(i);
      const sent = i.emailed_at ? `Emailed ${fmtDate(i.emailed_at)}` : "Not emailed";
      const st = i.draft ? `<span class="tag new">Draft</span>` : statusTag(i);
      if (selecting) return `<label class="inv pick ${sel.has(i.id) ? "on" : ""}"><input type="checkbox" data-sel="${i.id}" ${sel.has(i.id) ? "checked" : ""}>
        <span style="flex:1"><span class="inv-top"><strong>${esc(p.name)}</strong><strong>${money(i.amount)}</strong></span>
        <span class="sub">${invNo(i)} · ${esc(i.description)}</span><span class="sub">${st}${i.paid_on ? "" : " · " + sent}</span></span></label>`;
      return `<div class="inv"><a href="#/invoice/${i.id}"><span class="inv-top"><strong>${esc(p.name)}</strong><strong>${money(i.amount)}</strong></span>
          <span class="sub">${invNo(i)} · ${esc(i.description)}</span>
          <span class="sub">${st}${i.paid_on ? ` ${fmtDate(i.paid_on)}${i.method ? ", " + esc(i.method) : ""}` : ` · ${sent}`}</span></a>
        ${i.paid_on ? "" : `<div class="actions">${p.email ? `<button type="button" class="btn ghost small" data-email="${i.id}">${i.draft ? "Send" : i.emailed_at ? "Email again" : "Email"}</button>` : `<span class="note">No email on file</span>`}
          ${i.draft ? "" : `<button class="btn ghost small" data-paid="${i.id}">Mark paid</button>`}</div>`}</div>`;
    }).join("") || `<p class="muted">Nothing here.</p>`);
  }
  async function bulkInvoices(k) {
    if (k === "clear") { sel.clear(); return draw(); }
    const picked = invs.filter(i => sel.has(i.id)), open = picked.filter(i => !i.paid_on), ids = picked.map(i => i.id);
    const word = n => `${n} invoice${n === 1 ? "" : "s"}`;
    if (k === "email" || k === "remind") {
      if (!open.length) { toast("Those are already paid", true); return; }
      if (!confirm(`${k === "remind" ? "Email a payment reminder for" : "Email"} ${word(open.length)}?`)) return;
      if (reportSend(await emailInvoices(open.map(i => i.id), k === "remind"))) route();
      return;
    }
    if (k === "paid") {
      if (!open.length) { toast("Those are already paid", true); return; }
      return sheet(`Mark ${word(open.length)} as paid`, `<p class="note" style="margin-top:0">Total ${money(sum(open))}${open.length < picked.length ? `. ${picked.length - open.length} already paid are left as they are.` : ""}</p>
        <div class="grid2"><label>Date paid<input type="date" name="paid_on" required value="${todayIso()}"></label>
        <label>Method<select name="method">${METHODS.map(m => `<option>${m}</option>`).join("")}</select></label></div>`, async f => {
        await q(sb.from("invoices").update({ paid_on: f.paid_on.value, method: f.method.value, draft: false }).in("id", open.map(i => i.id)));
        toast(`${word(open.length)} marked as paid`); route();
      }, "Mark paid");
    }
    if (k === "due") return sheet(`Change due date for ${word(picked.length)}`, `<label>New due date<input type="date" name="due_on" required value="${addDays(todayIso(), 7)}"></label>`, async f => {
      await q(sb.from("invoices").update({ due_on: f.due_on.value }).in("id", ids)); toast("Due dates updated"); route();
    });
    if (k === "delete") {
      if (!confirm(`Delete ${word(picked.length)}? This cannot be undone.`)) return;
      await q(sb.from("invoices").delete().in("id", ids)); toast(`${word(picked.length)} deleted`); route();
    }
  }

  // ---- events ----
  const pp = document.getElementById("pb-period");
  if (pp) pp.onchange = e => { period = e.target.value; drawBoard(); };
  const pbs = document.getElementById("pb-seg");
  if (pbs) pbs.onclick = e => { const b = e.target.closest("[data-b]"); if (b) { boardFilter = b.dataset.b; drawBoard(); } };
  document.getElementById("p-seg").onclick = e => { const b = e.target.closest("[data-f]"); if (b) { filter = b.dataset.f; draw(); } };
  document.getElementById("p-q").oninput = e => { term = e.target.value; draw(); };
  list.onchange = e => { const c = e.target.closest("[data-sel]"); if (!c) return; c.checked ? sel.add(c.dataset.sel) : sel.delete(c.dataset.sel); draw(); };
  v.addEventListener("click", e => {
    if (e.target.closest("#sel-toggle")) { selecting = !selecting; if (!selecting) sel.clear(); draw(); }
    if (e.target.closest("#sel-all")) { const all = shown.every(x => sel.has(x.id)); shown.forEach(x => all ? sel.delete(x.id) : sel.add(x.id)); draw(); }
  });
  list.onclick = guard(async e => {
    const m = e.target.closest("[data-email]");
    if (m) {
      const i = invs.find(x => x.id === m.dataset.email);
      m.disabled = true; m.textContent = "Sending…";
      const r = await emailInvoices([i.id]);
      if (r.error && payerOf(i).email && confirm(`Couldn't send through KyuConnect (${r.error}). Open it in your mail app instead?`)) {
        location.href = invoiceMailto(i, payerOf(i));
        await q(sb.from("invoices").update({ emailed_at: new Date().toISOString(), draft: false }).eq("id", i.id));
        return setTimeout(route, 400);
      }
      if (reportSend(r)) route(); else { m.disabled = false; m.textContent = "Email"; }
      return;
    }
    const pb = e.target.closest("[data-paid]"); if (!pb) return;
    const i = invs.find(x => x.id === pb.dataset.paid);
    const method = prompt(`Mark ${invNo(i)} (${money(i.amount)}) as paid today.\nHow was it paid? (${METHODS.join(", ")})`, METHODS[0]);
    if (method === null) return;
    await q(sb.from("invoices").update({ paid_on: todayIso(), method: nullIfEmpty(method) }).eq("id", i.id));
    i.paid_on = todayIso(); i.method = nullIfEmpty(method); toast("Marked as paid"); draw(); drawBoard();
  });
  const su = document.getElementById("send-unsent");
  if (su) su.onclick = guard(async () => {
    if (!confirm(`Email ${unsent.length} invoice${unsent.length > 1 ? "s" : ""} that haven't been sent yet?`)) return;
    if (reportSend(await emailInvoices(unsent.map(i => i.id)))) route();
  });
  const ds = document.getElementById("drafts-send");
  if (ds) ds.onclick = guard(async () => {
    if (!confirm(`Send all ${drafts.length} draft invoices (${money(sum(drafts))})?`)) return;
    const r = await emailInvoices(drafts.map(i => i.id));
    if (r.error) { reportSend(r); return; }
    const notSent = drafts.filter(i => r.skipped?.some(x => x.id === i.id)).map(i => i.id);
    if (notSent.length) await q(sb.from("invoices").update({ draft: false }).in("id", notSent));   // no email: still make them real invoices
    reportSend(r); route();
  });
  const dv = document.getElementById("drafts-view");
  if (dv) dv.onclick = () => { filter = "draft"; draw(); document.getElementById("p-seg").scrollIntoView({ behavior: "smooth" }); };
  drawBoard(); draw();
}

/* ---------- create invoices: month, school term, weeks or classes ---------- */
const DAYMS = 864e5;
const dIso = d => iso(d);
const dateOf = s => new Date(s + "T00:00:00");
const shortDate = d => dateOf(d).toLocaleDateString("en-AU", { day: "numeric", month: "short" });
const inRanges = (d, ranges) => ranges.some(r => d >= r.starts && d <= r.ends);

async function viewBill() {
  const v = loading();
  const [students, families, plans, classes, terms, schoolHols, pubHols, existing] = await Promise.all([
    fetchAll(() => sb.from("students").select("id,first_name,last_name,email,plan_id,family_id,autopay,hold_from,hold_until").eq("active", true).order("first_name").order("id")),
    q(sb.from("families").select("id,name,payer_name,payer_email,plan_id,autopay")),
    loadPlans(),
    q(sb.from("classes").select("*").eq("active", true)),
    q(sb.from("school_terms").select("*").order("starts")),
    q(sb.from("school_holidays").select("*").order("starts")),
    q(sb.from("public_holidays").select("*").order("day")),
    fetchAll(() => sb.from("invoices").select("id,period_key,student_id,family_id").not("period_key", "is", null).order("id"))
  ]);
  classes.sort((a, b) => a.weekday - b.weekday || a.start_time.localeCompare(b.start_time));
  const allStudents = students;
  const P = new Map(plans.map(p => [p.id, p])), fee = ctx.school.default_fee;
  const famById = new Map(families.map(f => [f.id, f]));
  const prefill = billPrefill; billPrefill = null;
  const now = todayIso(), thisMonth = now.slice(0, 7);
  const st = { type: "month", month: thisMonth, state: ctx.school.state || "NSW", termKey: "", withHols: false,
    wStart: now, wCount: 4, from: now, to: addDays(now, 27), classIds: classes.map(c => c.id), skipSchool: true, skipPublic: true,
    amountMode: "same", amount: fee ?? "", group: true };
  const futureTerms = s => terms.filter(t => t.state === s && t.ends >= now);
  st.termKey = (futureTerms(st.state)[0] && `${st.state}-${futureTerms(st.state)[0].year}-T${futureTerms(st.state)[0].term}`) || "";
  const manual = new Map();          // amounts the dojo typed per row
  const picked = new Set();          // payer keys ticked
  let firstDraw = true;

  // Works out the period: key, label, start, end, and units (weeks or classes) for price × units.
  function period() {
    if (st.type === "month") {
      const [y, m] = st.month.split("-").map(Number), start = `${st.month}-01`, end = dIso(new Date(y, m, 0));
      return { key: st.month, label: dateOf(start).toLocaleDateString("en-AU", { month: "long", year: "numeric" }), start, end, unit: null, note: "" };
    }
    if (st.type === "term") {
      const t = terms.find(x => `${x.state}-${x.year}-T${x.term}` === st.termKey);
      if (!t) return null;
      let end = t.ends, note = `${shortDate(t.starts)} – ${shortDate(t.ends)} ${t.year}, ${Math.ceil(((dateOf(t.ends) - dateOf(t.starts)) / DAYMS + 1) / 7)} weeks`;
      if (st.withHols) { const h = schoolHols.find(x => x.state === t.state && x.starts > t.ends && x.starts <= addDays(t.ends, 10)); if (h) { end = h.ends; note += ` + ${h.name.toLowerCase()} to ${shortDate(h.ends)}`; } }
      return { key: st.termKey, label: `Term ${t.term} ${t.year}`, start: t.starts, end, unit: null, note };
    }
    const sh = schoolHols.filter(h => h.state === st.state), ph = pubHols.filter(h => h.state === st.state).map(h => h.day);
    if (st.type === "weeks") {
      let monday = dateOf(st.wStart); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
      let n = 0, skipped = 0, first = null, last = null, guardN = 0;
      while (n < Math.max(1, Number(st.wCount) || 1) && guardN++ < 104) {
        const mon = dIso(monday);
        if (st.skipSchool && inRanges(mon, sh)) skipped++;
        else { n++; first = first || mon; last = mon; }
        monday.setDate(monday.getDate() + 7);
      }
      const end = addDays(last, 6);
      return { key: `${first}_${end}`, label: `${n} weeks from ${shortDate(first)}`, start: first, end, unit: { n, name: "week" },
        note: `${shortDate(first)} – ${shortDate(end)}${skipped ? `, skipping ${skipped} school holiday week${skipped > 1 ? "s" : ""}` : ""}` };
    }
    // classes
    if (!st.from || !st.to || st.to < st.from) return null;
    const chosen = classes.filter(c => st.classIds.includes(c.id));
    let n = 0, sk = 0, pk = 0;
    for (let d = dateOf(st.from); dIso(d) <= st.to; d.setDate(d.getDate() + 1)) {
      const ds = dIso(d), cnt = chosen.filter(c => runsOn(c, ds)).length;
      if (!cnt) continue;
      if (st.skipSchool && inRanges(ds, sh)) { sk += cnt; continue; }
      if (st.skipPublic && ph.includes(ds)) { pk += cnt; continue; }
      n += cnt;
    }
    return { key: `${st.from}_${st.to}_c`, label: `${n} classes ${shortDate(st.from)} – ${shortDate(st.to)}`, start: st.from, end: st.to, unit: { n, name: "class" },
      note: `${n} class${n === 1 ? "" : "es"}${sk ? `, skipping ${sk} in school holidays` : ""}${pk ? `, ${pk} on public holidays` : ""}` };
  }

  // Who gets an invoice: families (if grouping) and students.
  function payers(per) {
    const students = allStudents.filter(s => !onHold(s, per?.start || now));
    const billed = new Set(existing.filter(x => per && x.period_key === per.key).flatMap(x => [x.student_id, x.family_id]).filter(Boolean));
    const out = [];
    const each = s => {
      if (st.amountMode === "plan") return s.plan_id && P.has(s.plan_id) ? Number(P.get(s.plan_id).amount) : (fee == null ? null : Number(fee));
      const a = st.amount === "" ? null : Number(st.amount);
      return a == null ? null : (per?.unit ? a * per.unit.n : a);
    };
    const grouped = new Set();
    if (st.group) for (const f of families) {
      const kids = students.filter(s => s.family_id === f.id); if (!kids.length) continue;
      kids.forEach(k => grouped.add(k.id));
      const fp = st.amountMode === "plan" && f.plan_id && P.has(f.plan_id) ? Number(P.get(f.plan_id).amount) : null;
      const parts = kids.map(each);
      out.push({ key: "f_" + f.id, family_id: f.id, student_id: null, name: f.name, kids, email: f.payer_email,
        auto: fp ?? (parts.some(x => x == null) ? null : parts.reduce((a, b) => a + b, 0)), billed: billed.has(f.id) || kids.some(k => billed.has(k.id)), autopay: f.autopay === "active" });
    }
    for (const s of students.filter(s => !grouped.has(s.id))) {
      const f = s.family_id && famById.get(s.family_id);
      out.push({ key: "s_" + s.id, family_id: null, student_id: s.id, name: fullName(s), kids: [s], email: s.email || f?.payer_email,
        auto: each(s), billed: billed.has(s.id), autopay: s.autopay === "active" });
    }
    return out;
  }

  v.innerHTML = `<a class="link" href="#/payments" style="margin-top:0">‹ Payments</a>${head("h2", "Create invoices", "bill", "")}
    <div class="card"><h3 style="margin-top:0">1. Billing period</h3>
      <div class="seg" id="b-type" role="group" aria-label="Bill for">${[["month","Month"],["term","School term"],["weeks","Weeks"],["classes","Classes"]].map(([k,l]) => `<button type="button" data-t="${k}">${l}</button>`).join("")}</div>
      <div id="b-period"></div><p class="stat" id="b-note"></p></div>
    <div class="card"><h3 style="margin-top:0">2. Amount</h3><div id="b-amount"></div></div>
    <div class="card"><h3 style="margin-top:0">3. Who to invoice</h3>
      <label class="inline-check"><input type="checkbox" id="b-group" checked>Bill brothers and sisters together (one invoice per family, sent to the parent)</label>
      <p class="stat" id="b-sel"></p><div id="b-payers"></div></div>
    <div class="card"><h3 style="margin-top:0">4. Details</h3>
      <label>Description<input id="b-desc" maxlength="100"></label>
      <label>Due date<input type="date" id="b-due"></label>
      <p class="stat" id="b-total"></p>
      <div class="actions"><button class="btn" id="b-go-email">Create and email</button><button class="btn ghost" id="b-go">Create without emailing</button></div></div>`;
  const $ = id => document.getElementById(id);
  let descTouched = false, dueTouched = false;

  function drawPeriod() {
    document.querySelectorAll("#b-type button").forEach(b => b.classList.toggle("on", b.dataset.t === st.type));
    const stateSel = `<label>State<select data-k="state">${AU_STATES.map(([k, l]) => opt(k, k === "NSW" ? "NSW (Eastern division)" : l, st.state)).join("")}</select></label>`;
    const skip = (pub = true) => `<label class="inline-check"><input type="checkbox" data-k="skipSchool" ${st.skipSchool ? "checked" : ""}>Skip school holidays</label>
      ${pub ? `<label class="inline-check"><input type="checkbox" data-k="skipPublic" ${st.skipPublic ? "checked" : ""}>Skip public holidays</label>` : ""}`;
    $("b-period").innerHTML = {
      month: `<label>Month<input type="month" data-k="month" value="${st.month}"></label>`,
      term: `<div class="grid2">${stateSel}<label>Term<select data-k="termKey">${futureTerms(st.state).map(t => opt(`${t.state}-${t.year}-T${t.term}`, `Term ${t.term} ${t.year}`, st.termKey)).join("") || opt("", "No upcoming terms loaded")}</select></label></div>
        <label class="inline-check"><input type="checkbox" data-k="withHols" ${st.withHols ? "checked" : ""}>Also cover the school holidays after this term</label>`,
      weeks: `<div class="grid2"><label>Starting<input type="date" data-k="wStart" value="${st.wStart}"></label><label>Number of weeks<input type="number" min="1" max="52" data-k="wCount" value="${st.wCount}"></label></div>
        <div class="grid2">${stateSel}<div style="align-self:end">${skip(false)}</div></div>`,
      classes: `<div class="grid2"><label>From<input type="date" data-k="from" value="${st.from}"></label><label>To<input type="date" data-k="to" value="${st.to}"></label></div>
        <p class="flabel">Which classes</p><div class="checks">${classes.map(c => `<label><input type="checkbox" data-class="${c.id}" ${st.classIds.includes(c.id) ? "checked" : ""}>${esc(classWhen(c))} ${esc(c.name)}</label>`).join("") || `<p class="muted">Add classes first.</p>`}</div>
        ${stateSel}${skip(true)}`
    }[st.type];
  }
  function drawAmount() {
    const per = period(), unit = per?.unit?.name;
    $("b-amount").innerHTML = unit
      ? `<label>Price per ${unit} (per student)<input type="number" min="0" step="0.01" data-k="amount" value="${esc(st.amount)}" placeholder="e.g. ${unit === "week" ? "20" : "12"}"></label>`
      : `<div class="checks"><label><input type="radio" name="am" data-am="same" ${st.amountMode === "same" ? "checked" : ""}>Same amount for every student</label>
          <label><input type="radio" name="am" data-am="plan" ${st.amountMode === "plan" ? "checked" : ""}>Each student's plan amount (or the usual fee)</label></div>
        ${st.amountMode === "same" ? `<label>Amount per student<input type="number" min="0" step="0.01" data-k="amount" value="${esc(st.amount)}" placeholder="e.g. 39"></label>` : ""}`;
  }
  function drawRest() {
    const per = period(), ps = payers(per);
    const held = per ? allStudents.filter(s => onHold(s, per.start)).length : 0;
    $("b-note").textContent = (per ? per.note || per.label : "Choose a valid period.") + (held ? ` · ${held} on hold left out` : "");
    if (firstDraw) {
      ps.forEach(p => { if (!p.billed && !p.autopay && (!prefill || p.kids.some(k => prefill.studentIds.includes(k.id)))) picked.add(p.key); });
      firstDraw = false;
    }
    if (!descTouched && per) $("b-desc").value = `${st.type === "classes" || st.type === "weeks" ? "Training fees" : "Membership fee"} – ${per.label}`;
    if (!dueTouched && per) $("b-due").value = per.start > now ? per.start : addDays(now, 14);
    const amt = p => manual.has(p.key) ? manual.get(p.key) : p.auto;
    $("b-payers").innerHTML = ps.map(p => `<label class="payer ${picked.has(p.key) ? "on" : ""}"><input type="checkbox" data-pk="${p.key}" ${picked.has(p.key) ? "checked" : ""}>
        <span class="payer-name"><strong>${esc(p.name)}</strong>${p.family_id ? `<span class="sub">${esc(p.kids.map(k => k.first_name).join(", "))}</span>` : ""}
        ${p.billed ? `<span class="tag ok">Already invoiced</span>` : ""}${p.autopay ? `<span class="tag">Autopay</span>` : ""}${p.email ? "" : `<span class="tag off">No email</span>`}</span>
        <input type="number" min="0" step="0.01" class="payer-amt" data-amt="${p.key}" value="${amt(p) == null ? "" : Number(amt(p)).toFixed(2)}" aria-label="Amount for ${esc(p.name)}" placeholder="0.00"></label>`).join("") || `<p class="muted">No active students.</p>`;
    const chosen = ps.filter(p => picked.has(p.key));
    const total = chosen.reduce((t, p) => t + (Number(amt(p)) || 0), 0), missing = chosen.filter(p => !(Number(amt(p)) > 0)).length;
    $("b-sel").innerHTML = `<button type="button" class="linkbtn" id="b-all">${chosen.length === ps.length ? "Untick everyone" : "Tick everyone"}</button> · <b>${chosen.length}</b> of ${ps.length} ticked`;
    $("b-total").innerHTML = `<b>${chosen.length}</b> invoice${chosen.length === 1 ? "" : "s"} totalling <b>${money(total)}</b>${missing ? ` · <span style="color:var(--warn)">${missing} without an amount will be skipped</span>` : ""}`;
    return { per, ps, chosen, amt };
  }
  const redraw = (full = true) => { if (full) { drawPeriod(); drawAmount(); } drawRest(); };

  $("b-type").onclick = e => { const b = e.target.closest("[data-t]"); if (!b) return; st.type = b.dataset.t; manual.clear(); redraw(); };
  v.addEventListener("change", e => {
    const k = e.target.dataset.k;
    if (k) { st[k] = e.target.type === "checkbox" ? e.target.checked : e.target.value;
      if (k === "state") { const ft = futureTerms(st.state)[0]; st.termKey = ft ? `${ft.state}-${ft.year}-T${ft.term}` : ""; }
      manual.clear(); return redraw(k === "state" || k === "termKey" ? true : k !== "amount"); }
    if (e.target.dataset.class) { const id = e.target.dataset.class; st.classIds = e.target.checked ? [...st.classIds, id] : st.classIds.filter(x => x !== id); manual.clear(); return redraw(false); }
    if (e.target.dataset.am) { st.amountMode = e.target.dataset.am; manual.clear(); drawAmount(); return drawRest(); }
    if (e.target.dataset.pk) { e.target.checked ? picked.add(e.target.dataset.pk) : picked.delete(e.target.dataset.pk); return drawRest(); }
    if (e.target.id === "b-group") { st.group = e.target.checked; picked.clear(); firstDraw = true; manual.clear(); return drawRest(); }
  });
  v.addEventListener("input", e => {
    if (e.target.dataset.k === "amount") { st.amount = e.target.value; manual.clear(); return drawRest(); }
    if (e.target.dataset.amt) { manual.set(e.target.dataset.amt, e.target.value === "" ? null : Number(e.target.value)); const pos = e.target.dataset.amt; drawRest(); const el = v.querySelector(`[data-amt="${pos}"]`); if (el) el.focus(); }
    if (e.target.id === "b-desc") descTouched = true;
    if (e.target.id === "b-due") dueTouched = true;
  });
  v.addEventListener("click", e => { if (e.target.closest("#b-all")) { const { ps, chosen } = drawRest(); if (chosen.length === ps.length) picked.clear(); else ps.forEach(p => picked.add(p.key)); drawRest(); } });

  const create = guard(async sendNow => {
    const { per, chosen, amt } = drawRest();
    if (!per) { toast("Choose a valid billing period", true); return; }
    const rows = chosen.filter(p => Number(amt(p)) > 0);
    if (!rows.length) { toast("Tick at least one person with an amount", true); return; }
    const desc = $("b-desc").value.trim() || per.label, due = $("b-due").value || addDays(now, 14);
    if (!confirm(`Create ${rows.length} invoice${rows.length > 1 ? "s" : ""} totalling ${money(rows.reduce((t, p) => t + Number(amt(p)), 0))}${sendNow ? " and email them" : ""}?`)) return;
    const made = await q(sb.from("invoices").insert(rows.map(p => ({ student_id: p.student_id, family_id: p.family_id,
      description: p.family_id ? `${desc} (${p.kids.map(k => k.first_name).join(", ")})` : desc, amount: Number(amt(p)), due_on: due,
      period_key: per.key, period_label: per.label, period_start: per.start, period_end: per.end }))).select("id"));
    toast(`${made.length} invoice${made.length > 1 ? "s" : ""} created`);
    if (sendNow) reportSend(await emailInvoices(made.map(x => x.id)));
    location.hash = "#/payments";
  });
  $("b-go").onclick = () => create(false);
  $("b-go-email").onclick = () => create(true);
  redraw();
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
        : (payLines(school, i).lines.length ? `${payHtml(school, i)}${hasBankPay(school) ? "" : `<p>Reference: <strong>${invNo(i)}</strong></p>`}` : "")}
    </div>
    <div class="actions no-print" style="margin-bottom:6px">
      ${p.email && !i.paid_on ? `<button class="btn" id="mail">${i.draft ? "Send invoice" : i.emailed_at ? "Email again" : "Email invoice"}</button><button class="btn ghost" id="mail-remind" ${i.emailed_at ? "" : "hidden"}>Send reminder</button>` : p.email ? "" : `<a class="btn ghost" href="${p.href}">Add an email to send</a>`}
      <button class="btn ghost" id="print">Print / save PDF</button></div>
    <p class="note no-print">${i.draft ? "Draft: not sent to the parent yet. " : ""}${i.emailed_at ? "Last emailed " + fmtDate(i.emailed_at) : "Not emailed yet"}${i.reminder_sent_at ? ", reminder sent " + fmtDate(i.reminder_sent_at) : ""}.${i.period_label ? " Billing period: " + esc(i.period_label) + "." : ""}${i.stripe_invoice_id ? " Created by Stripe autopay." : ""}</p>
    <div class="no-print">
    <h3>Payment</h3>
    ${!i.paid_on && i.autopay_error ? `<p class="tag warn" style="margin-bottom:8px">Automatic payment failed: ${esc(i.autopay_error)}</p>` : ""}
    ${!i.paid_on && i.parent_paid_at ? `<div class="card notice claim"><p><b>The parent says they paid</b> on ${fmtDate(i.parent_paid_at)}${i.parent_paid_note ? `: "${esc(i.parent_paid_note)}"` : ""}.</p>
      <p class="note">Check it's in your bank account, then confirm.</p>
      <div class="actions"><button class="btn small" id="claim-ok">It's in the bank: mark paid</button><button class="btn ghost small" id="claim-no">Not received</button></div></div>` : ""}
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
  const mail = document.getElementById("mail"), remind = document.getElementById("mail-remind");
  const sendOne = guard(async reminder => {
    const r = await emailInvoices([id], reminder);
    if (r.error && confirm(`Couldn't send through KyuConnect (${r.error}). Open it in your mail app instead?`)) {
      location.href = invoiceMailto(i, p);
      await q(sb.from("invoices").update({ emailed_at: new Date().toISOString(), draft: false }).eq("id", id));
      return setTimeout(route, 400);
    }
    if (reportSend(r)) route();
  });
  if (mail) mail.onclick = () => sendOne(false);
  if (remind) remind.onclick = () => sendOne(true);
  const pf = document.getElementById("pf");
  if (pf) pf.onsubmit = guard(async e => {
    e.preventDefault();
    await q(sb.from("invoices").update({ paid_on: pf.paid_on.value, method: pf.method.value }).eq("id", id));
    toast("Payment recorded"); route();
  });
  const cOk = document.getElementById("claim-ok"), cNo = document.getElementById("claim-no");
  if (cOk) cOk.onclick = guard(async () => { await q(sb.from("invoices").update({ paid_on: todayIso(), method: "Bank transfer" }).eq("id", id)); toast("Marked paid"); route(); });
  if (cNo) cNo.onclick = guard(async () => { if (!confirm("Clear the parent's note that they paid? The invoice stays unpaid, and you can email them a reminder.")) return;
    await q(sb.from("invoices").update({ parent_paid_at: null, parent_paid_note: null }).eq("id", id)); route(); });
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
/* ---------- unsaved changes: ask before leaving a page with edits ---------- */
// leaveGuard = { hash, items: () => [{ name, save, discard }] } for the page on screen.
let leaveGuard = null, settingsLast = null;
const fieldChanged = el => {
  if (!el.name || el.disabled || ["submit", "button", "file", "hidden"].includes(el.type)) return false;
  if (el.type === "checkbox" || el.type === "radio") return el.checked !== el.defaultChecked;
  if (el.tagName === "SELECT") { const d = [...el.options].findIndex(o => o.defaultSelected); return el.selectedIndex !== (d < 0 ? 0 : d); }
  return el.value !== el.defaultValue;
};
const formDirty = f => [...f.elements].some(fieldChanged);
// After saving, what's on screen becomes the new "unchanged" state.
function commitForm(f) {
  [...f.elements].forEach(el => {
    if (el.type === "checkbox" || el.type === "radio") el.defaultChecked = el.checked;
    else if (el.tagName === "SELECT") [...el.options].forEach(o => { o.defaultSelected = o.selected; });
    else if ("defaultValue" in el && el.type !== "file") el.defaultValue = el.value;
  });
}
const unsaved = () => (leaveGuard ? leaveGuard.items() : []);
// "Save your changes?" Save, discard, or keep editing. then() runs once it's OK to leave.
function askLeave(items, then) {
  document.querySelectorAll(".sheet-wrap").forEach(x => x.remove());
  const wrap = document.createElement("div");
  wrap.className = "sheet-wrap";
  wrap.innerHTML = `<div class="sheet" role="alertdialog" aria-modal="true" aria-label="Unsaved changes"><h2>Save your changes?</h2>
    <p>You changed <b>${esc(items.map(i => i.name).join(", "))}</b> but haven't saved yet.</p>
    <div class="actions leave-actions"><button class="btn" type="button" data-l="save">Save changes</button><button class="btn ghost" type="button" data-l="stay">Keep editing</button><div class="leave-gap" aria-hidden="true"></div><button class="btn" type="button" data-l="discard">Discard changes</button></div></div>`;
  wrap.classList.add("arming");   // ignore taps for a moment, so an impatient double-tap can't hit a button by accident
  document.body.appendChild(wrap);
  setTimeout(() => wrap.classList.remove("arming"), 450);
  const close = () => wrap.remove(), btns = () => wrap.querySelectorAll("button");
  wrap.addEventListener("keydown", e => { if (e.key === "Escape") close(); });
  wrap.onclick = async e => {
    if (wrap.classList.contains("arming")) return;
    if (e.target === wrap) return close();
    const b = e.target.closest("[data-l]"); if (!b) return;
    if (b.dataset.l === "stay") return close();
    if (b.dataset.l === "save") {
      btns().forEach(x => { x.disabled = true; });
      try { for (const i of items) await i.save(); }
      catch (err) { toast(String(err?.message || err).replace(/^PLAN_LIMIT:\s*/, ""), true); btns().forEach(x => { x.disabled = false; }); return; }
      toast("Changes saved");
    } else items.forEach(i => i.discard?.());
    leaveGuard = null; close(); then();
  };
  setTimeout(() => wrap.querySelector("[data-l=save]").focus({ preventScroll: true }), 50);
}
// Bar above the tabs while Settings has unsaved edits: always one tap from Save, however long the section.
function settingsSaveBar() {
  const items = unsaved();
  document.querySelectorAll(".sgroup").forEach(g => { const t = g.querySelector(".sg-dirty"); if (t) t.hidden = !items.some(i => g.contains(i.form)); });
  let el = document.getElementById("savebar");
  if (!items.length) { el?.remove(); return; }
  if (!el) {
    el = document.createElement("div"); el.id = "savebar"; el.className = "bulkbar savebar"; el.setAttribute("role", "region"); el.setAttribute("aria-label", "Changes not saved");
    el.innerHTML = `<span class="bulk-count"></span><button type="button" class="btn small ghost" data-sb="discard">Undo</button><button type="button" class="btn small" data-sb="save">Save</button>`;
    root.appendChild(el);
    el.onclick = guard(async e => {
      const b = e.target.closest("[data-sb]"); if (!b) return;
      const list = unsaved();
      if (b.dataset.sb === "discard") { list.forEach(i => i.discard()); toast("Changes discarded"); }
      else { b.disabled = true; try { for (const i of list) await i.save(); toast("Changes saved"); } finally { b.disabled = false; } }
      settingsSaveBar();
    });
  }
  // Only the text changes, so a tap on Save isn't lost when a field's change event redraws the bar.
  el.firstElementChild.innerHTML = `Not saved: <b>${esc(items.map(i => i.name).join(", "))}</b>`;
}

async function viewSettings(id) {
  const v = loading(), school = ctx.school;
  const [plans, myN] = await Promise.all([loadPlans(), myNotify(true).catch(() => ({}))]);
  const base = location.origin + location.pathname;
  const signupUrl = `${base}#/signup/${school.id}`, trialUrl = `${base}#/trial/${school.id}`;
  const embed = `<iframe src="${trialUrl}" title="Book a free trial" style="width:100%;height:1100px;border:0"></iframe>`;
  const owner = isOwner();
  const fy = (() => { const d = new Date(), y = d.getMonth() >= 6 ? d.getFullYear() : d.getFullYear() - 1; return `${y}-07-01`; })();
  const acc = school.accounting || {};
  const want = id === "subscribed" ? "subscription" : id || null;

  // A fold-out group: icon, title and one line saying what's inside.
  const KEYS = SET_KEYS;
  const grp = (k, icon, title, line, body, help = "") => `<details class="sgroup" id="set-${k}" data-sec="${k}" data-k="${KEYS[k] || ""}"${want === k ? " open" : ""}>
    <summary><span class="sg-ico" aria-hidden="true">${icon}</span><span class="sg-t"><b>${title}</b><small>${line}</small></span>
      <span class="sg-dirty" hidden>Not saved</span>${helpBtn(help)}<span class="sg-chev" aria-hidden="true"></span></summary>
    <div class="sg-body">${body}</div></details>`;
  // A small form inside a group, with its own Save button.
  const sub = (fid, title, body, help = "", label = "Save") => `<form id="${fid}" class="sform">${title ? `<h3 class="hrow sub-h"><span>${title}</span>${helpBtn(help)}</h3>` : ""}${body}
    <div class="sform-foot"><button class="btn small" type="submit">${label}</button></div></form>`;

  const groups = owner ? [
    grp("school", "📊", "Club details & statistics", "Your dojo's name and numbers at a glance", sub("f-school", "", `
      <label>School name<input name="name" required maxlength="100" value="${esc(school.name)}"></label>
      <label>Type of club<select name="club_type">${Object.entries(CLUB_TYPES).map(([k, t]) => opt(k, t.label, school.club_type || "dojo")).join("")}</select></label>
      <p class="note">Changes the words and examples the app uses (for example "${esc(clubType().word)}" and "${esc(egInstructor())}"). Your belt or grade system is set under Grading.</p>`) + `<div id="club-stats" class="club-stats"><p class="muted">Loading your numbers…</p></div>`),
    grp("grading", "🥋", "Grading", "When students are ready, stripes and the grading fee", sub("f-ranks", "Belt ranks", rankEditorHtml(school), "ranks", "Save belt ranks")
      + sub("f-grading", "When students are ready", `
      <div class="grid2"><label>Classes needed since last grading<input name="grading_min_classes" type="number" min="0" required value="${school.grading_min_classes ?? 30}"></label>
      <label>Months needed since last grading<input name="grading_min_months" type="number" min="0" required value="${school.grading_min_months ?? 3}"></label></div>
      <label class="inline-check"><input type="checkbox" name="grading_need_syllabus" ${school.grading_need_syllabus ? "checked" : ""}>Students must also finish their syllabus to be "Ready" <a href="#/syllabus">Edit syllabus</a></label>
      <div class="grid2"><label>Stripes between belts (0 = don't use stripes) ${helpBtn("stripes")}<input name="max_stripes" type="number" min="0" max="10" required value="${school.max_stripes ?? 4}"></label>
      <label>Grading fee (optional; offered whenever you record a grading)<input name="grading_fee" type="number" min="0" step="0.01" value="${school.grading_fee ?? ""}" placeholder="e.g. 40"></label></div>`, "", "Save grading rules")),
    grp("certs", "🏅", "Certificates", "Your certificate design and who signs it", `${desc("Use the standard certificate or upload your own design. Names, grades and dates fill in by themselves.")}
      <div class="actions"><a class="btn" href="#/cert-design">Design your certificate</a><a class="btn ghost" href="#/certificate/pick">Create a certificate</a></div>`, "certdesign"),
    grp("fees", "💳", "Fees and payments", "Usual fee, how members pay, and automatic invoices",
      sub("f-fee", "Usual fee", `<label>For students without a plan<input name="default_fee" type="number" min="0" step="0.01" value="${school.default_fee ?? ""}" placeholder="e.g. 90"></label>`)
      + sub("f-pay", "Payment methods", paymentSettingsHtml(school), "paymethods")
      + sub("f-auto", "Automatic billing", automationSettingsHtml(school), "automation")),
    grp("plans", "📋", "Membership plans", "A price for each kind of membership", `<div id="plans-box"></div>`),
    grp("online", "📝", "Sign-up form and waiver", "Online sign-ups, free trial bookings and your waiver", `
      <p><strong>Sign-up form with waiver</strong></p><p class="note">New members fill in their details and sign. Their student record (and family) is created and shows under People › New sign-ups.</p>
      <div class="actions" style="margin-bottom:16px"><button type="button" class="btn ghost small" data-copy="${esc(signupUrl)}">Copy link</button><a class="btn ghost small" href="${esc(signupUrl)}" target="_blank" rel="noopener">Open</a></div>
      <p><strong>Free trial booking form</strong></p><p class="note">Enquiries land in People › Leads. Link to it from your website's "Book a trial" button, or paste the code into a page.</p>
      <div class="actions" style="margin-bottom:8px"><button type="button" class="btn ghost small" data-copy="${esc(trialUrl)}">Copy link</button><a class="btn ghost small" href="${esc(trialUrl)}" target="_blank" rel="noopener">Open</a><button type="button" class="btn ghost small" data-copy="${esc(embed)}">Copy embed code</button><button type="button" class="btn ghost small" id="post-trial2">📣 Post to socials</button></div>
      ${sub("f-waiver", "Waiver", `<label>Shown on the online sign-up form. Have it checked for your situation; this isn't legal advice.<textarea name="waiver_text" rows="8" required>${esc(school.waiver_text)}</textarea></label>`)}`)]
    : [];
  const members = `<p class="note" style="margin-top:0">Parents sign in at <b>${esc(appUrl())}</b> (tap <b>Parents</b>) with a code sent to their email. Give a parent access from their family's page (People › Families), or from a student's page if they're not in a family.</p>
      <div class="actions" style="margin-bottom:8px"><a class="btn small" href="#/parent-access">How to give parents access</a><button type="button" class="btn ghost small" data-copy="${esc(appUrl())}">Copy sign-in link</button><a class="btn ghost small" href="#/members">Preview as a parent</a></div>
      ${owner ? sub("chat-f", "Dojo chat", `<div class="checks"><label><input type="radio" name="chat_mode" value="off" ${(school.chat_mode || "off") === "off" ? "checked" : ""}>Off (parents can still message the ${clubWord()} privately)</label>
        <label><input type="radio" name="chat_mode" value="staff" ${school.chat_mode === "staff" ? "checked" : ""}>Only staff can post (a noticeboard parents can read)</label>
        <label><input type="radio" name="chat_mode" value="everyone" ${school.chat_mode === "everyone" ? "checked" : ""}>Everyone can chat (you can remove messages)</label></div>`, "messages") : ""}`;
  groups.push(
    grp("members", "👨‍👩‍👧", "Parents and dojo chat", owner ? "How parents sign in, and whether they can chat" : "How parents sign in", members, "notify"),
    grp("org", "🏢", "Organisation", school.org_id ? "Your linked clubs, locations and shared announcements" : "Link branches or affiliated clubs under one head club",
      `${desc("A head club can link other clubs (its own branches, or affiliated clubs), see every club and location, and post announcements to all of them.")}
      <div class="actions"><a class="btn${school.org_id ? "" : " ghost"}" href="#/org">${school.org_id ? "Open the organisation" : owner ? "Start or join an organisation" : "See more"}</a></div>`),
    ...(owner ? [grp("social", "📣", "Social media", "Your pages, for Post to socials", sub("f-social", "", `
      ${desc("Add your pages and every \"Post to socials\" button gets a shortcut to them. Posts are copied for you: open the app and paste.")}
      ${SOCIALS.map(([k, l, ph]) => `<label>${l}<input name="so_${k}" maxlength="200" value="${esc((school.socials || {})[k] || "")}" placeholder="${esc(ph)}"></label>`).join("")}
      <label>Hashtags added to every post (optional)<input name="so_hashtags" maxlength="200" value="${esc((school.socials || {}).hashtags || "")}" placeholder="e.g. #karate #martialarts #coffsharbour"></label>
      <label class="inline-check"><input type="checkbox" name="so_add_trial" ${(school.socials || {}).add_trial ? "checked" : ""}>Add my free trial booking link to every post</label>`)
      + `<div class="actions" style="margin-top:12px"><button type="button" class="btn ghost small" id="post-trial">📣 Post a free trial offer</button><button type="button" class="btn ghost small" id="post-tt">📣 Post this week's timetable</button></div>`)] : []),
    grp("notify", "🔔", "Notifications", "What shows under the bell, and which emails go out", sub("f-notify", "Show under the 🔔", `
      <div class="checks">${STAFF_ALERTS.filter(([k]) => owner || k !== "overdue").map(([k, l]) => `<label><input type="checkbox" name="app_${k}" ${alertOn(myN, k) ? "checked" : ""}>${esc(l)}</label>`).join("")}</div>
      <p class="note">These are just for you${owner ? "" : " (each instructor chooses their own)"}. Parents choose their own on their members page.</p>`)
      + (owner ? sub("f-notifyemail", "Emails", `<label class="inline-check"><input type="checkbox" name="email_parent_messages" ${school.email_parent_messages !== false ? "checked" : ""}>Email me when a parent sends a message</label>`) : "")
      + `<p class="note">When a parent messages the ${clubWord()}, an email goes to ${esc(school.reply_email || "the owner's email")}${owner ? ` (change it under Fees and payments › Automatic billing › replies)` : ""}. Parents get invoices and reminders by email, and choose whether they also get announcements, replies and progress news.</p>`),
    grp("checkin", "✅", "Self check-in", "A tablet at the door, or a QR code poster", `${desc("Let students check themselves in: a tablet at the door, or a QR code poster parents scan with their phone.")}
      <div class="qr-wrap"><div id="qr-box" class="qr-box"></div>
        <div><p><strong>QR code poster</strong></p><p class="note">Parents scan it, sign in to the members page and tap Check in. It works from 45 minutes before a class until 15 minutes after it.</p>
        <div class="actions"><a class="btn ghost small" href="#/poster">Print poster</a><button type="button" class="btn ghost small" data-copy="${esc(appUrl() + "#/here")}">Copy link</button></div></div></div>
      <p style="margin-top:14px"><strong>Tablet at the door</strong></p><p class="note">Open ${esc(APP)} on a tablet, sign in, and tap below. Students tap their own name.</p>
      <a class="btn ghost small" href="#/kiosk">Start self check-in mode</a>`, "kiosk"));
  if (owner) groups.push(
    grp("staff", "👥", "Staff logins", "Give instructors their own login", `<div id="staff-box">${desc("Give instructors their own login. They can't see payments or change settings.")}<p class="muted">Loading…</p></div>`, "staff"),
    grp("data", "📦", "Import, Xero and backups", "Bring members across, export for your accountant, download backups", `
      <p style="margin-top:0"><strong>Import from another app</strong> ${helpBtn("import")}</p>
      ${desc("Moving from Gymdesk, Revolutionise Sport, Clubworx, Spark, Kicksite, Zen Planner, Mindbody or a spreadsheet? Bring your members and attendance across in a few minutes.")}
      <div class="actions"><a class="btn" href="#/import">Import members</a><button type="button" class="btn ghost" data-setup-tpl>⬇ Excel template</button><a class="btn ghost" href="${esc(freeSetupMail())}">🎁 Ask for free setup</a></div>
      <p class="note">Rather we did it? Setup is free: send us your export and we'll bring everything across for you.</p>
      <p style="margin-top:18px"><strong>Accounting export for Xero</strong> ${helpBtn("xero")}</p>
      <form id="xf"><div class="grid2"><label>From<input type="date" name="from" value="${fy}"></label><label>To<input type="date" name="to" value="${todayIso()}"></label></div>
        <div class="grid2"><label>GST<select name="tax">${opt("none", "Not registered for GST", acc.tax || "none")}${opt("gst", "Registered: fees include GST", acc.tax)}</select></label>
        <label>Sales account code<input name="account" maxlength="10" value="${esc(acc.account || "200")}"></label></div>
        <div class="actions"><button class="btn ghost" type="submit" name="kind" value="invoices">Invoices for Xero</button><button class="btn ghost" type="button" id="x-pay">Payments received</button></div></form>
      <p style="margin-top:18px"><strong>Back up your data</strong></p><p class="note" style="margin-bottom:12px">Spreadsheets you can open in Excel or Google Sheets. Do this regularly.</p>
      <div class="actions"><button type="button" class="btn ghost" id="ex-s">Students</button><button type="button" class="btn ghost" id="ex-a">Attendance</button><button type="button" class="btn ghost" id="ex-p">Payments</button><button type="button" class="btn ghost" id="ex-l">Leads</button></div>`),
    grp("subscription", "⭐", "Subscription", `Your ${esc(APP)} plan and student limit`, `<div id="subcard">${subscriptionSummary(school)}</div>`));
  groups.push(
    grp("look", "🎨", "Appearance", "Light or dark colours", `${desc("Light is easiest to read in daylight. Dark is gentler at night. This is just for this phone or computer.")}${themePicker()}`),
    grp("account", "🔑", "Your login", "Your name, email, password and two-step login", `<p class="note" style="margin-top:0">Signed in as <b>${esc(ctx.email || "")}</b>${owner ? " (owner)" : " (instructor)"}</p>
      <form id="acc-name" class="bar sform-inline"><input name="display_name" maxlength="60" placeholder="Your name in messages (e.g. ${clubType().title} John)" aria-label="Your name in messages" style="margin-top:0"><button class="btn small" type="submit">Save name</button></form>
      <form id="acc-email" class="bar" style="margin-top:10px"><input type="email" name="email" required placeholder="New email address" aria-label="New email address" style="margin-top:0"><button class="btn small" type="submit">Change email</button></form>
      <form id="acc-pass" class="bar" style="margin-top:10px"><input type="password" name="password" required minlength="8" autocomplete="new-password" placeholder="New password (8+ characters)" aria-label="New password" style="margin-top:0"><button class="btn small" type="submit">Change password</button></form>
      <div class="mfa-box" id="mfa-box"><p class="sub-h">Two-step login</p><p class="note">Checking…</p></div>
      <div class="actions" style="margin-top:14px"><button type="button" class="btn ghost" id="out">Sign out</button><button type="button" class="btn danger" id="acc-del">Delete my account</button></div>`, "account"),
    grp("support", "💬", "Help and support", "Contact us, or read the privacy policy", `<p class="note" style="margin-top:0">Questions, problems or ideas? We usually reply within one business day. Tap any <b>?</b> in the app for quick help.</p><p style="margin:0 0 12px"><a class="btn ghost small" href="${VIDEOS_URL}" target="_blank" rel="noopener">▶ Video guides on YouTube</a></p>
      <div class="actions"><button type="button" class="btn" id="fb-btn">Send feedback</button><a class="btn ghost" id="support" href="#">Contact support</a>${owner ? `<a class="btn ghost" href="#/setup">Setup guide</a>` : ""}${cfg.PRIVACY_URL ? `<a class="btn ghost" href="${esc(cfg.PRIVACY_URL)}" target="_blank" rel="noopener">Privacy policy</a>` : ""}</div>
      <p class="note">${esc(SUPPORT)} · Build 63 · <a href="#" data-feedback>Send feedback</a></p>`));

  if (owner) groups.splice(groups.findIndex(g => g.includes('id="set-online"')) + 1, 0, ...settings14(grp, sub, school));
  { const i = groups.findIndex(g => g.includes('id="set-notify"'));
    if (i >= 0) groups[i] = groups[i].replace(/<\/div><\/details>$/, `<form id="f-push" class="sform">${pushBoxHtml(myN, STAFF_PUSH)}<div class="sform-foot"><button class="btn small" type="submit">Save</button></div></form></div></details>`); }
  // Settings is a short menu. Each section opens on its own page with only its own controls.
  const SET_ICO = SET_ICONS;
  const SET_CATS = HUBS.map(h => [h.t, h.set]);
  const solo = want && groups.some(g => g.includes(`id="set-${want}"`)) ? want : null;
  v.innerHTML = solo ? `<div class="page-h"><a class="back" href="#/more/${hubOfSetting(want)}">${ico("back")}Back</a><h1 id="set-title"></h1><p class="muted page-sub" id="set-line"></p></div>
      <div class="sgroups solo">${groups.join("")}</div>`
    : `<div class="page-h"><h1>Settings</h1></div>
      <div class="set-search"><span class="set-search-ic">${ico("search")}</span><input type="search" id="set-q" placeholder="Search, e.g. belts, password, invoices" aria-label="Search Settings and More" autocomplete="off"></div>
      <div id="set-menu"></div>
      <p class="muted set-none" id="set-none" hidden>No settings match that. Try another word, or <a href="#" id="set-clear">show everything</a>.</p>
      <div class="sgroups" hidden>${groups.join("")}</div>`;
  if (solo) {
    v.querySelectorAll(".sgroup").forEach(g => { g.hidden = g.dataset.sec !== solo; });
    const g = document.getElementById("set-" + solo); g.open = true;
    document.getElementById("set-title").textContent = g.querySelector(".sg-t b").textContent;
    { const [n, h] = icHue(SET_ICONS[solo] || "sliders h-slate"); document.getElementById("set-title").insertAdjacentHTML("afterbegin", `<span class="trow-ic${h}" aria-hidden="true">${ico(n)}</span>`); }
    document.getElementById("set-line").textContent = g.querySelector(".sg-t small").textContent;
    const hb = g.querySelector("summary .help"); if (hb) document.getElementById("set-title").append(" ", hb);
    g.addEventListener("toggle", () => { if (!g.open) g.open = true; });
    window.scrollTo(0, 0);
  } else {
    const info = new Map([...v.querySelectorAll(".sgroup")].map(g => [g.dataset.sec, { t: g.querySelector(".sg-t b").textContent, l: g.querySelector(".sg-t small").textContent,
      text: (g.dataset.k + " " + g.textContent + " " + [...g.querySelectorAll("input,textarea,select")].map(x => x.placeholder || "").join(" ")).toLowerCase() }]));
    const placed = new Set(SET_CATS.flatMap(c => c[1]));
    const cats = [...SET_CATS, ["More", [...info.keys()].filter(k => !placed.has(k))]];
    document.getElementById("set-menu").innerHTML = cats.map(([title, keys]) => { const ks = keys.filter(k => info.has(k)); return ks.length ? `<section class="set-cat"><h3 class="sec-h">${title}</h3><div class="card tlist">${ks.map(k =>
      tRow(SET_ICO[k] || "sliders h-slate", `#/settings/${k}`, info.get(k).t, info.get(k).l, ` data-k="${k}"`)).join("")}</div></section>` : ""; }).join("");
    try { localStorage.setItem("kc-set-index", JSON.stringify({ sid: school.id, role: ctx.role || "owner", items: [...info].map(([k, x]) => ({ k, t: x.t, l: x.l, text: `${x.t} ${x.l} ${KEYS[k] || ""}`.toLowerCase() })) })); } catch { /* ignore */ }
    const TOP = [["grading", "Belts & grading"], ["online", "Sign-up form"], ["plans", "Plans & prices"], ["checkin", "Self check-in"], ["staff", "Staff logins"], ["data", "Import & backups"]].filter(([k]) => info.has(k)).slice(0, 6);
    if (TOP.length >= 3) document.getElementById("set-menu").insertAdjacentHTML("beforebegin", `<div class="mtiles set-tiles" id="set-tiles">${TOP.map(([k, t]) => { const [n, h] = icHue(SET_ICO[k]);
      return `<a class="mtile" href="#/settings/${k}"><span class="mtile-ic${h}">${ico(n)}</span><b>${esc(t)}</b><small>${esc(info.get(k).l)}</small></a>`; }).join("")}</div>`);
    const more = moreItems();
    document.getElementById("set-menu").insertAdjacentHTML("beforeend", `<section class="set-cat set-more" hidden><h3 class="sec-h">On the More page</h3><div class="card tlist">${more.map((i, n) => tRow(i.ic, i.href, i.t, i.sub, ` data-m="${n}"`)).join("")}</div></section>`);
    const sq = document.getElementById("set-q");
    const runSearch = () => {
      const q = sq.value.trim(), words = q.toLowerCase().split(/\s+/).filter(Boolean); let shown = 0;
      v.querySelectorAll("#set-menu .trow[data-k]").forEach(r => { const hit = !words.length || words.every(w => info.get(r.dataset.k).text.includes(w)); r.hidden = !hit; if (hit) shown++; });
      v.querySelectorAll("#set-menu .trow[data-m]").forEach(r => { const hit = !!q && searchHit(more[r.dataset.m].text, q); r.hidden = !hit; if (hit) shown++; });
      v.querySelectorAll(".set-cat").forEach(c => { c.hidden = !c.querySelector(".trow:not([hidden])"); });
      document.getElementById("set-none").hidden = shown > 0;
      const tl = document.getElementById("set-tiles"); if (tl) tl.hidden = !!words.length;
    };
    runSearch();
    sq.oninput = runSearch;
    sq.onkeydown = e => { if (e.key === "Escape") { sq.value = ""; runSearch(); } if (e.key === "Enter") { const r = v.querySelector("#set-menu .trow:not([hidden])"); if (r) location.hash = r.getAttribute("href"); } };
    document.getElementById("set-clear").onclick = e => { e.preventDefault(); sq.value = ""; runSearch(); sq.focus(); };
  }
  // ---- saving, and keeping track of what's changed ----
  const forms = new Map();   // form -> { name, save }
  const doSave = async f => {
    const btn = f.querySelector("[type=submit]"); if (btn) btn.disabled = true;
    try { await forms.get(f).save(f); commitForm(f); } finally { if (btn) btn.disabled = false; settingsSaveBar(); }
  };
  const track = (f, name, save, done = "Saved") => {
    if (!f) return;
    forms.set(f, { name, save });
    f.onsubmit = guard(async e => { e.preventDefault(); if (!f.reportValidity()) return; await doSave(f); toast(done); });
  };
  leaveGuard = { hash: location.hash, items: () => [...forms.keys()].filter(f => document.body.contains(f) && formDirty(f))
    .map(f => ({ form: f, name: forms.get(f).name, save: () => { if (!f.reportValidity()) throw new Error(`Check ${forms.get(f).name}`); return doSave(f); }, discard: () => f.reset() })) };
  v.addEventListener("input", settingsSaveBar);
  v.addEventListener("change", settingsSaveBar);
  v.addEventListener("reset", () => setTimeout(settingsSaveBar, 0));

  const qrBox = document.getElementById("qr-box");
  if (qrBox) qrBox.innerHTML = window.KCQR ? window.KCQR(appUrl() + "#/here", 150) : `<p class="note">QR code unavailable</p>`;
  document.getElementById("support").href = mailHref(SUPPORT, `${APP} support – ${school.name}`, [
    "Hi,", "", "(Describe your question or what went wrong here.)", "", "", "----", `Dojo: ${school.name}`, `Login: ${ctx.email || ""}`,
    `Role: ${ctx.role || "owner"}`, `App: build 19, ${location.host}`, `Device: ${navigator.userAgent.slice(0, 160)}`].join("\r\n"));

  const nameForm = document.getElementById("acc-name");
  staffName().then(n => { const i = nameForm.display_name; if (i && staffNameCache && !fieldChanged(i)) { i.value = n; i.defaultValue = n; } });
  track(nameForm, "Your name", async f => {
    const n = f.display_name.value.trim();
    await q(sb.from("parent_profiles").upsert({ user_id: ctx.uid, display_name: n || null, updated_at: new Date().toISOString() }, { onConflict: "user_id" }));
    staffNameCache = n;
  });
  document.getElementById("acc-email").onsubmit = guard(async e => {
    e.preventDefault();
    const email = e.target.email.value.trim();
    const { error } = await sb.auth.updateUser({ email }, { emailRedirectTo: appUrl() + "#/settings" });
    if (error) { toast(error.message, true); return; }
    toast(`Check ${email} (and your current inbox) for a confirmation link. Your login changes once you tap it.`); e.target.reset();
  });
  document.getElementById("acc-pass").onsubmit = guard(async e => {
    e.preventDefault();
    const { error } = await sb.auth.updateUser({ password: e.target.password.value });
    if (error) { toast(/reauth|recent/i.test(error.message) ? "For security, sign out and back in, then change your password." : error.message, true); return; }
    toast("Password changed"); e.target.reset();
  });
  document.getElementById("fb-btn").onclick = () => feedbackSheet();
  document.getElementById("acc-del").onclick = guard(() => deleteAccountSheet());
  track(document.getElementById("f-notify"), "Notifications", async f => {
    const cur = await myNotify(true);
    const notify = { ...cur, app: { ...(cur.app || {}), ...Object.fromEntries(STAFF_ALERTS.filter(([k]) => f["app_" + k]).map(([k]) => [k, f["app_" + k].checked])) } };
    await q(sb.from("parent_profiles").upsert({ user_id: ctx.uid, notify, updated_at: new Date().toISOString() }, { onConflict: "user_id" }));
    myNotifyCache = notify; staffAlertCache = null; setTimeout(updateStaffBell, 100);
  });
  track(document.getElementById("f-push"), "Phone notifications", async f => {
    const cur = await myNotify(true), notify = { ...cur, push: readPush(f, STAFF_PUSH) };
    await q(sb.from("parent_profiles").upsert({ user_id: ctx.uid, notify, updated_at: new Date().toISOString() }, { onConflict: "user_id" }));
    myNotifyCache = notify;
  });
  bindPushBox(document.getElementById("set-notify") || v);
  const signOut = () => { const items = unsaved(); if (items.length) askLeave(items, signOutNow); else signOutNow(); };
  ["out", "out2", "out3"].forEach(i => { const b = document.getElementById(i); if (b) b.onclick = signOut; });
  fillMfaBox().catch(() => {});
  v.onclick = guard(async e => {
    const c = e.target.closest("[data-copy]"); if (c) return copy(c.dataset.copy);
    const r = e.target.closest("[data-rmplan]"); if (!r) return;
    if (!confirm("Remove this plan? Students on it keep their history but will use the usual fee until you pick a new plan.")) return;
    await q(sb.from("plans").update({ active: false }).eq("id", r.dataset.rmplan));
    await q(sb.from("students").update({ plan_id: null }).eq("plan_id", r.dataset.rmplan));
    await q(sb.from("families").update({ plan_id: null }).eq("plan_id", r.dataset.rmplan));
    toast("Plan removed"); drawPlans(await loadPlans());
  });
  if (!owner) return;

  // Each part saves only its own fields.
  const schoolSave = build => async f => {
    const patch = await build(f);
    await q(sb.from("schools").update(patch).eq("id", school.id));
    Object.assign(ctx.school, patch);
    if ("name" in patch) { const h = document.querySelector("header.top strong"); if (h) h.textContent = patch.name; }
  };
  const num = (f, k) => (f[k].value === "" ? null : Number(f[k].value));
  track(document.getElementById("f-school"), "Club details", schoolSave(f => ({ name: f.name.value.trim(), club_type: f.club_type.value })));
  bindSettings14({ track, schoolSave }).catch(e => console.error(e));
  const fne = document.getElementById("f-notifyemail");
  if (fne) track(fne, "Email settings", schoolSave(f => ({ email_parent_messages: f.email_parent_messages.checked })));
  const rf = document.getElementById("f-ranks");
  bindRankEditor(rf);
  track(rf, "Belt ranks", async f => { await schoolSave(saveRanks)(f); f.__ranksSaved?.(); });
  drawClubStats().catch(() => { const b = document.getElementById("club-stats"); if (b) b.innerHTML = ""; });
  track(document.getElementById("f-grading"), "Grading", schoolSave(f => ({
    grading_min_classes: Number(f.grading_min_classes.value), grading_min_months: Number(f.grading_min_months.value), grading_fee: num(f, "grading_fee"),
    max_stripes: Math.min(10, Math.max(0, Number(f.max_stripes.value) || 0)), grading_need_syllabus: f.grading_need_syllabus.checked })));
  track(document.getElementById("f-fee"), "Usual fee", schoolSave(f => ({ default_fee: num(f, "default_fee") })));
  track(document.getElementById("f-pay"), "Payment methods", schoolSave(f => readPaymentSettings(f)));
  track(document.getElementById("f-auto"), "Automatic billing", schoolSave(f => readAutomationSettings(f)));
  { const fa = document.getElementById("f-auto");
    if (fa?.ab_cycle) { const cs = () => { const d = fa.querySelector(".ab-days-only"); if (d) d.hidden = fa.ab_cycle.value !== "days"; }; fa.ab_cycle.addEventListener("change", cs); cs(); }
    const abc = document.getElementById("ab-count");
    if (abc) sb.from("students").select("id", { count: "exact", head: true }).eq("active", true).eq("auto_invoice", true).then(({ count }) => { abc.innerHTML = `<b>${count || 0}</b> on now.`; }); }
  track(document.getElementById("f-waiver"), "Waiver", schoolSave(f => ({ waiver_text: f.waiver_text.value.trim() })));
  track(document.getElementById("f-social"), "Social media", schoolSave(f => ({ socials: { ...Object.fromEntries(SOCIALS.map(([k]) => [k, f["so_" + k].value.trim()])),
    hashtags: f.so_hashtags.value.trim(), add_trial: f.so_add_trial.checked } })));
  document.getElementById("post-trial2").onclick = () => document.getElementById("post-trial").click();
  document.getElementById("post-trial").onclick = () => socialSheet({ title: "Post a free trial offer", file: "Free trial",
    text: `🥋 Try a free class at ${school.name}!\n\nKids and adults welcome, no experience needed. Book your free trial here:\n${trialUrl}`,
    image: () => textCardImage("Try a free class", ["Kids and adults welcome", "No experience needed", "Book online"]) });
  document.getElementById("post-tt").onclick = guard(async () => { const cls = await q(sb.from("classes").select("*").eq("active", true)), ws = mondayOf(todayIso());
    socialSheet({ title: "Post this week's timetable", file: "Timetable", text: timetableText(cls, ws, school.name), image: () => timetableImage(cls, ws, school.name) }); });
  track(document.getElementById("chat-f"), "Dojo chat", schoolSave(f => ({ chat_mode: f.chat_mode.value })), "Saved. Parents see the dojo chat under Messages.");

  // Membership plans: each one opens to edit, with its own Save.
  function drawPlans(list) {
    const box = document.getElementById("plans-box"); if (!box) return;
    box.innerHTML = `${desc(`Give each student or family a plan so invoices fill in the right amount.${cfg.MEMBER_AUTOPAY ? " Add a Stripe payment link to a plan to offer autopay." : ""}`)}
      ${list.map(p => `<details class="plan"><summary><strong>${esc(p.name)}</strong> ${money(p.amount)}${p.per_family ? ' <span class="tag">Whole family</span>' : ""}${p.class_limit != null ? ` <span class="tag">${p.class_limit} class${p.class_limit === 1 ? "" : "es"} ${esc((PERIODS.find(x => x[0] === (p.limit_period || "week")) || [, ""])[1])}</span>` : ""}${p.stripe_link ? ' <span class="tag ok">Autopay</span>' : ""}</summary>
        <form data-plan="${p.id}" style="margin-top:10px">${planFields(p)}<div class="actions"><button class="btn small" type="submit">Save plan</button><button class="btn danger small" type="button" data-rmplan="${p.id}">Remove</button></div></form></details>`).join("") || `<p class="muted">No plans yet.</p>`}
      <details class="plan"><summary><strong>+ Add a plan</strong></summary><form data-plan="new" style="margin-top:10px">${planFields({})}<button class="btn small" type="submit">Add plan</button></form></details>`;
    box.querySelectorAll("form[data-plan]").forEach(f => {
      const p = list.find(x => x.id === f.dataset.plan);
      const holSync = () => f.querySelectorAll(".plan-hols").forEach(x => { x.hidden = f.class_limit.value === "" || f.limit_period.value !== "term"; });
      f.class_limit.addEventListener("input", holSync); f.limit_period.addEventListener("change", holSync); holSync();
      if (f.billing_period) { const dSync = () => { const d = f.querySelector(".plan-days-only"); if (d) d.hidden = f.billing_period.value !== "days"; }; f.billing_period.addEventListener("change", dSync); dSync(); }
      forms.set(f, { name: p ? `Plan "${p.name}"` : "New plan", save: async () => {
        const link = f.stripe_link ? nullIfEmpty(f.stripe_link.value) : (p?.stripe_link ?? null);
        if (link && !/^https:\/\/(buy\.stripe\.com|checkout\.stripe\.com)\//.test(link)) throw new Error("That doesn't look like a Stripe payment link (https://buy.stripe.com/…)");
        if (!f.pname.value.trim() || f.amount.value === "") throw new Error("Give the plan a name and an amount");
        const rec = { name: f.pname.value.trim(), amount: Number(f.amount.value), per_family: f.per_family.checked, stripe_link: link,
          class_limit: f.class_limit.value === "" ? null : Number(f.class_limit.value), limit_period: f.class_limit.value === "" ? null : f.limit_period.value,
          holiday_classes: f.class_limit.value !== "" && f.limit_period.value === "term" ? f.holiday_classes.value : "free",
          ...(f.billing_period ? { billing_period: f.billing_period.value || null, billing_days: f.billing_period.value === "days" ? Math.min(365, Math.max(1, parseInt(f.billing_days.value, 10) || 10)) : null } : {}) };
        if (f.dataset.plan === "new") await q(sb.from("plans").insert(rec));
        else await q(sb.from("plans").update(rec).eq("id", f.dataset.plan));
        commitForm(f);
        const others = [...box.querySelectorAll("form[data-plan]")].filter(x => x !== f && formDirty(x));
        if (!others.length) drawPlans(await loadPlans());   // refresh the list unless you're mid-way through another plan
      } });
      f.onsubmit = guard(async e => { e.preventDefault(); if (!f.reportValidity()) return; await forms.get(f).save(); toast("Plan saved"); settingsSaveBar(); });
    });
  }
  drawPlans(plans);

  const portalBtn = document.getElementById("sub-portal");
  if (portalBtn) portalBtn.onclick = guard(() => openBilling("portal"));
  const cards = document.getElementById("plan-cards"), uline = document.getElementById("usage-line");
  if (uline) loadUsage().then(u => {
    if (!u) return;
    uline.innerHTML = `<p class="stat">Active students: <b>${u.used}</b>${u.limit ? ` of ${u.limit}` : ""}${u.limit ? "" : school.subscription_status === "trialing" ? " (no limit during your trial)" : ""}</p>
      ${u.limit ? `<span class="meter" aria-hidden="true"><span style="width:${Math.min(100, Math.round(u.used / u.limit * 100))}%"></span></span>` : ""}
      ${u.locations || u.location_limit ? `<p class="stat">Locations: <b>${u.locations || 0}</b>${u.location_limit ? ` of ${u.location_limit}` : ""}</p>` : ""}`;
    if (cards) { planInterval = school.billing_interval || "month"; cards.innerHTML = planCards(school, u); bindPlanCards(cards, school, u); }
  });

  bindStaff();
  document.getElementById("xf").onsubmit = guard(async e => { e.preventDefault(); await xeroExport(e.target, "invoices"); });
  document.getElementById("x-pay").onclick = guard(() => xeroExport(document.getElementById("xf"), "payments"));
  bindBackups();
}
// Backup downloads (Settings › Import, Xero and backups, and the trial-ended screen). Payments need an owner.
function bindBackups() {
  document.getElementById("ex-s").onclick = guard(async () => {
    const rows = await fetchAll(() => sb.from("students").select("*, families(name), plans(name)").order("first_name").order("id"));
    download("students.csv", ["first_name","last_name","email","phone","dob","joined","belt","stripes","family","plan","emergency_name","emergency_phone","active","notes"],
      rows.map(r => ({ ...r, family: r.families?.name || "", plan: r.plans?.name || "" })));
  });
  document.getElementById("ex-a").onclick = guard(async () => {
    const rows = await fetchAll(() => sb.from("attendance").select("class_date, students(first_name,last_name), classes(name)").order("class_date", { ascending: false }).order("id"));
    download("attendance.csv", ["date","student","class"], rows.map(r => ({ date: r.class_date, student: r.students ? fullName(r.students) : "", class: r.classes?.name || "" })));
  });
  const exp = document.getElementById("ex-p"); if (exp) exp.onclick = guard(async () => {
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
    <div class="grid2"><label>Billed every<select name="billing_period">${opt("", "Same as your automatic billing", p.billing_period || "")}${BILL_EVERY.map(([k, l]) => opt(k, l, p.billing_period)).join("")}</select></label>
      <label class="plan-days-only"${p.billing_period === "days" ? "" : " hidden"}>Number of days<input name="billing_days" type="number" min="1" max="365" value="${p.billing_days ?? 10}"></label></div>
    <p class="note" style="margin-top:-4px">The amount is for one ${p.billing_period === "days" ? `${p.billing_days || 10}-day period` : ["quarter", "term", "month", "week", "fortnight"].includes(p.billing_period) ? p.billing_period : "invoice"}. Automatic billing sends each plan's invoices on its own schedule, so monthly and quarterly members can be in the same ${clubWord()}.</p>
    <label><input type="checkbox" name="per_family" ${p.per_family ? "checked" : ""}>One price covers the whole family</label>
    <div class="grid2"><label>Classes allowed (leave empty for unlimited) ${helpBtn("allowance")}<input name="class_limit" type="number" min="0" max="1000" value="${p.class_limit ?? ""}" placeholder="Unlimited"></label>
      <label>Per<select name="limit_period">${PERIODS.map(([k, l]) => opt(k, l, p.limit_period || "week")).join("")}</select></label></div>
    <label class="plan-hols">Classes in the school holidays<select name="holiday_classes">${opt("free", "Don't count (holidays are free)", p.holiday_classes || "free")}${opt("prev", "Count towards the term just finished", p.holiday_classes)}${opt("next", "Count towards the next term", p.holiday_classes)}</select></label>
    <p class="note plan-hols">For plans billed by school term. Classes you've marked "doesn't count" never use up a student's classes.</p>
    ${cfg.MEMBER_AUTOPAY ? `<label>Stripe payment link for autopay (optional)<input name="stripe_link" type="url" value="${esc(p.stripe_link)}" placeholder="https://buy.stripe.com/…"></label>` : ""}`;
}

// Settings › Staff logins: the team, pending invitations, and inviting someone new.
async function bindStaff() {
  const box = document.getElementById("staff-box"); if (!box) return;
  const [team, invites] = await Promise.all([q(sb.rpc("staff_list")), q(sb.from("staff_invites").select("*").is("accepted_at", null).order("created_at"))]);
  const school = ctx.school.name;
  const inviteMail = email => mailHref(email, `You're invited to ${school} on ${APP}`, ["Hi,", "",
    `You've been invited to help run ${school} on ${APP}.`, "",
    `1. Open ${appUrl()}#/join`, `2. Create your login using this email address: ${email}`, "3. Check your inbox and tap the link to confirm your email. You'll go straight in.", "",
    "Thanks,", school].join("\r\n"));
  // KyuConnect emails the invitation itself. If that fails, offer the user's own email app or a copy of the message.
  const sendInvite = async (id, email) => {
    const r = await sendEmailFn({ staff_invite_id: id });
    if (r?.sent) { toast(`Invitation emailed to ${email}`); return true; }
    const href = inviteMail(email), text = decodeURIComponent(href.split("&body=")[1] || "");
    const f = sheet("Send the invitation yourself", `<p class="note" style="margin-top:0">We couldn't email ${esc(email)} just now${r?.error ? ` (${esc(r.error)})` : ""}. Send them these steps yourself:</p>
      <textarea rows="9" readonly>${esc(text)}</textarea>
      <p style="margin:10px 0 0"><a href="${esc(href)}">Or open it in my email app</a></p>`, () => { copy(text); }, "Copy message");
    void f; return false;
  };
  const roleSel = (val, attr) => `<select ${attr} aria-label="Role">${opt("instructor", "Instructor", val)}${opt("owner", "Owner", val)}</select>`;
  box.innerHTML = `${desc("Give instructors their own login. They can't see payments or change settings.")}
    ${team.map(t => `<div class="hist staff-row"><span>${esc(t.email)}${t.is_me ? " <span class=\"muted\">(you)</span>" : ""}<span class="sub muted">${t.last_sign_in_at ? "Last signed in " + fmtDate(t.last_sign_in_at) : "Hasn't signed in yet"}</span></span>
      <span class="staff-actions">${t.is_me ? `<span class="tag">${t.role === "owner" ? "Owner" : "Instructor"}</span>` : `${roleSel(t.role, `data-role="${t.user_id}"`)}<button type="button" class="btn ghost small" data-rmstaff="${t.user_id}">Remove</button>`}</span></div>`).join("")}
    ${invites.map(i => `<div class="hist"><span>${esc(i.email)}<span class="sub muted">Invited ${fmtDate(i.created_at)} as ${i.role === "owner" ? "an owner" : "an instructor"}, not joined yet</span></span>
      <span><button type="button" class="btn ghost small" data-sendinv="${i.id}" data-email="${esc(i.email)}">Send invite</button><button type="button" class="btn ghost small" data-rminv="${i.id}">Cancel</button></span></div>`).join("")}
    <form id="inv-f" style="margin-top:12px"><div class="grid2"><label>Their email<input type="email" name="email" required></label><label>Role${roleSel("instructor", 'name="role"')}</label></div>
      <button class="btn small" type="submit">Invite</button></form>`;
  box.querySelector("#inv-f").onsubmit = guard(async e => {
    e.preventDefault();
    const email = e.target.email.value.trim().toLowerCase();
    const { data: row, error } = await sb.from("staff_invites").insert({ email, role: e.target.role.value }).select("id").single();
    if (error) { toast(/duplicate/i.test(error.message) ? "That email is already invited" : error.message, true); return; }
    await sendInvite(row.id, email); bindStaff();
  });
  box.onchange = guard(async e => {
    const r = e.target.closest("[data-role]"); if (!r) return;
    await q(sb.from("staff").update({ role: r.value }).eq("user_id", r.dataset.role)); toast("Role updated");
  });
  box.onclick = guard(async e => {
    const rs = e.target.closest("[data-rmstaff]");
    if (rs) { if (!confirm("Remove this person's access to your dojo? Their login stays, but they can't see your dojo any more.")) return;
      await q(sb.from("staff").delete().eq("user_id", rs.dataset.rmstaff)); toast("Access removed"); return bindStaff(); }
    const si = e.target.closest("[data-sendinv]");
    if (si) { si.disabled = true; si.textContent = "Sending…"; await sendInvite(si.dataset.sendinv, si.dataset.email); si.disabled = false; si.textContent = "Send again"; return; }
    const ri = e.target.closest("[data-rminv]");
    if (ri) { await q(sb.from("staff_invites").delete().eq("id", ri.dataset.rminv)); toast("Invitation cancelled"); bindStaff(); }
  });
}

// Settings › Xero: invoices in Xero's sales invoice import format, or a list of payments received.
async function xeroExport(f, kind) {
  const from = f.from.value, to = f.to.value, tax = f.tax.value, account = f.account.value.trim() || "200";
  if (!from || !to || to < from) { toast("Choose a date range", true); return; }
  q(sb.from("schools").update({ accounting: { tax, account } }).eq("id", ctx.school.id)).then(() => { ctx.school.accounting = { tax, account }; }).catch(() => {});
  const au = d => d ? d.slice(8, 10) + "/" + d.slice(5, 7) + "/" + d.slice(0, 4) : "";
  const col = kind === "invoices" ? "issued_on" : "paid_on";
  const rows = await fetchAll(() => sb.from("invoices").select(INV_SEL).eq("draft", false).gte(col, from).lte(col, to).order(col).order("number"));
  const range = `${from}_to_${to}`;
  if (kind === "invoices") {
    const cols = ["*ContactName", "EmailAddress", "*InvoiceNumber", "Reference", "*InvoiceDate", "*DueDate", "*Description", "*Quantity", "*UnitAmount", "*AccountCode", "*TaxType", "Currency"];
    download(`xero-invoices-${range}.csv`, cols, rows.map(i => { const p = payerOf(i); return {
      "*ContactName": p.name || "Member", EmailAddress: p.email || "", "*InvoiceNumber": invNo(i), Reference: i.period_label || invNo(i),
      "*InvoiceDate": au(i.issued_on), "*DueDate": au(i.due_on), "*Description": i.description, "*Quantity": "1", "*UnitAmount": Number(i.amount).toFixed(2),
      "*AccountCode": account, "*TaxType": tax === "gst" ? "GST on Income" : "BAS Excluded", Currency: CURRENCY }; }));
    toast(rows.length ? `${rows.length} invoice${rows.length > 1 ? "s" : ""} exported. In Xero: Sales › Invoices › Import.` : "No invoices in those dates", !rows.length);
  } else {
    download(`payments-received-${range}.csv`, ["Date", "Amount", "Payee", "Reference", "Description", "Method"], rows.map(i => ({
      Date: au(i.paid_on), Amount: Number(i.amount).toFixed(2), Payee: payerOf(i).name, Reference: invNo(i), Description: i.description, Method: i.method || "" })));
    toast(rows.length ? `${rows.length} payment${rows.length > 1 ? "s" : ""} exported` : "No payments in those dates", !rows.length);
  }
}

/* ---------- self check-in: tablet at the door, and the QR poster ---------- */
async function viewKiosk() {
  root.innerHTML = `<div class="kiosk"><p class="muted">Loading…</p></div>`;
  const today = todayIso(), dow = new Date().getDay();
  const [classes, students, stats, nowc, profs] = await Promise.all([
    q(sb.from("classes").select("*").eq("active", true)),
    fetchAll(() => sb.from("students").select("id,first_name,last_name,belt,stripes,dob,rank_system,plan_id,family_id").eq("active", true).order("first_name").order("id")),
    loadStats(),
    sb.rpc("kc_class_now", { p_school: ctx.school.id }).then(r => (r.data && r.data.id ? r.data : null)),
    loadProfiles(true).catch(() => new Map())
  ]);
  let allow = {};
  const todays = classes.filter(c => runsOn(c, today)).sort((a, b) => a.start_time.localeCompare(b.start_time));
  let cls = nowc || todays.find(c => mins(c.start_time) + 120 >= new Date().getHours() * 60 + new Date().getMinutes()) || todays[0] || null;
  let pin = null, search = "";
  try { pin = sessionStorage.getItem("kiosk-pin"); } catch { /* ignore */ }
  const present = new Set(), regular = new Map(), total = new Map(students.map(s => [s.id, stats.get(s.id)?.total_classes || 0]));
  const box = root.firstElementChild;
  async function loadAtt() {
    present.clear(); regular.clear();
    if (!cls) return;
    const [rows, recent] = await Promise.all([
      q(sb.from("attendance").select("student_id").eq("class_id", cls.id).eq("class_date", today)),
      fetchAll(() => sb.from("attendance").select("student_id").eq("class_id", cls.id).gte("class_date", addDays(today, -56)).order("class_date"))]);
    rows.forEach(r => present.add(r.student_id)); recent.forEach(r => regular.set(r.student_id, (regular.get(r.student_id) || 0) + 1));
    allow = await loadAllowances(today);
  }
  const overlay = html => { const o = document.createElement("div"); o.className = "k-over"; o.innerHTML = `<div class="k-card">${html}</div>`; box.appendChild(o); return o; };
  function draw() {
    const t = search.trim().toLowerCase();
    let rows = students.filter(s => !t || (fullName(s) + " " + (profs.get(s.id)?.preferred_name || "")).toLowerCase().includes(t));
    // Without a search, only the people this class is for. Typing a name finds anyone.
    if (!t && cls?.eligibility) rows = rows.filter(s => fitsClass(cls, s, today) || present.has(s.id));
    if (!t) rows = rows.sort((a, b) => (regular.get(b.id) || 0) - (regular.get(a.id) || 0) || fullName(a).localeCompare(fullName(b)));
    document.getElementById("k-grid").innerHTML = rows.slice(0, t ? 60 : 40).map(s => `<button type="button" class="k-tile ${present.has(s.id) ? "on" : ""}" data-k="${s.id}">
      ${avatar(s, profs.get(s.id), 52)}<strong>${esc(profs.get(s.id)?.preferred_name || s.first_name)}</strong><span>${esc(s.last_name || "")}</span>${beltOf(s)}
      ${present.has(s.id) ? `<em>✓ Checked in</em>` : allow[s.id] && !allow[s.id].off ? `<small class="k-allow">${esc(allowText(allow[s.id]))}</small>` : ""}</button>`).join("")
      || `<p class="muted">No one called "${esc(search)}". Ask your instructor.</p>`;
    document.getElementById("k-count").textContent = `${present.size} checked in`;
  }
  function screen() {
    box.innerHTML = `<header class="k-top"><div><strong>${esc(ctx.school.name)}</strong>
        ${todays.length ? `<select id="k-class" aria-label="Class">${todays.map(c => opt(c.id, `${fmtTime(c.start_time)} ${c.name}`, cls?.id)).join("")}</select>` : ""}</div>
        <span id="k-count" class="pill"></span><button type="button" class="btn ghost small" id="k-exit">Exit</button></header>
      ${cls ? `<h1 class="k-h">Tap your name to check in</h1>
        <input type="search" id="k-q" class="k-search" placeholder="Start typing your name" autocomplete="off" aria-label="Your name">
        <div class="k-grid" id="k-grid"></div>` : `<div class="empty"><h2>No classes today</h2><p>Self check-in works on days you have a class.</p></div>`}`;
    const kc = document.getElementById("k-class");
    if (kc) kc.onchange = guard(async e => { cls = classes.find(c => c.id === e.target.value); await loadAtt(); draw(); });
    const kq = document.getElementById("k-q");
    if (kq) kq.oninput = e => { search = e.target.value; draw(); };
    document.getElementById("k-exit").onclick = () => {
      if (!pin) { location.hash = "#/checkin"; return; }
      const o = overlay(`<h2>Enter the PIN to exit</h2><input type="password" inputmode="numeric" maxlength="8" id="k-pin" class="k-search" aria-label="PIN"><div class="actions"><button class="btn" id="k-pin-go">Exit</button><button class="btn ghost" id="k-pin-no">Cancel</button></div><p class="form-msg" id="k-pin-msg"></p>`);
      const go = () => { if (document.getElementById("k-pin").value === pin) { o.remove(); location.hash = "#/checkin"; } else document.getElementById("k-pin-msg").textContent = "That's not the PIN."; };
      document.getElementById("k-pin-go").onclick = go;
      document.getElementById("k-pin").onkeydown = e => { if (e.key === "Enter") go(); };
      document.getElementById("k-pin-no").onclick = () => o.remove();
      setTimeout(() => document.getElementById("k-pin").focus(), 50);
    };
    const grid = document.getElementById("k-grid");
    if (grid) grid.onclick = e => {
      const b = e.target.closest("[data-k]"); if (!b) return;
      const s = students.find(x => x.id === b.dataset.k);
      if (present.has(s.id)) { const o = overlay(`<h2>${esc(s.first_name)}, you're already checked in ✓</h2>`); setTimeout(() => o.remove(), 1800); return; }
      const o = overlay(`<p class="muted">${esc(cls.name)} · ${fmtTime(cls.start_time)}</p><h2>Are you ${esc(fullName(s))}?</h2>
        <div class="actions k-yes"><button class="btn" id="k-yes">Yes, check me in</button><button class="btn ghost" id="k-no">No</button></div>`);
      document.getElementById("k-no").onclick = () => o.remove();
      document.getElementById("k-yes").onclick = guard(async () => {
        document.getElementById("k-yes").disabled = true;
        await q(sb.from("attendance").upsert({ student_id: s.id, class_id: cls.id, class_date: today }, { onConflict: "student_id,class_id,class_date", ignoreDuplicates: true }));
        present.add(s.id); total.set(s.id, (total.get(s.id) || 0) + 1);
        const n = total.get(s.id), a = allow[s.id]; if (a && !a.off) a.used++;
        o.querySelector(".k-card").innerHTML = `<div class="k-done">✓</div><h2>Welcome, ${esc(s.first_name)}!</h2>
          ${isBirthday(s.dob, today) ? `<p class="k-extra">🎂 Happy birthday!</p>` : ""}${MILESTONES.includes(n) ? `<p class="k-extra k-award"><span aria-hidden="true">${awardOf("c" + n).icon}</span> Award unlocked: ${n} classes! Ask your instructor for your certificate.</p>` : ""}${a && !a.off ? `<p class="k-extra">${esc(allowText(a))}</p>` : ""}`;
        search = ""; if (kq) kq.value = ""; draw();
        setTimeout(() => o.remove(), MILESTONES.includes(n) ? 6000 : isBirthday(s.dob, today) ? 3500 : 2000);
      });
    };
    draw();
  }
  await loadAtt();
  if (pin === null) {
    box.innerHTML = `<div class="auth"><h1>Self check-in</h1><p class="muted">Students will tap their own name. Set a PIN so only staff can leave this screen (optional).</p>
      <form id="k-setup" style="margin-top:16px"><label>4-digit PIN<input name="pin" inputmode="numeric" pattern="[0-9]{4,8}" maxlength="8" autocomplete="off" placeholder="e.g. 2580"></label>
      <div class="actions"><button class="btn" type="submit">Start</button><a class="btn ghost" href="#/checkin">Cancel</a></div></form></div>`;
    document.getElementById("k-setup").onsubmit = e => {
      e.preventDefault(); pin = e.target.pin.value.trim();
      try { sessionStorage.setItem("kiosk-pin", pin); } catch { /* ignore */ }
      try { document.documentElement.requestFullscreen?.().catch(() => {}); } catch { /* not supported */ }
      screen();
    };
    return;
  }
  screen();
}

// A printable A4 poster with the QR code parents scan to check in.
function viewPoster() {
  const url = appUrl() + "#/here";
  root.innerHTML = `<div class="cert-bar no-print"><a class="btn ghost small" href="#/settings">‹ Back</a><button class="btn small" id="p-print">Print</button></div>
    <div class="poster"><p class="poster-school">${esc(ctx.school.name)}</p><h1>Check in here</h1>
      <div class="poster-qr">${window.KCQR ? window.KCQR(url, 520) : ""}</div>
      <ol><li>Scan with your phone's camera</li><li>Sign in as a parent (first time only)</li><li>Tap <b>Check in</b></li></ol>
      <p class="poster-url">${esc(url.replace(/^https?:\/\//, ""))}</p></div>`;
  document.getElementById("p-print").onclick = () => window.print();
}

function download(name, cols, rows) {
  const cell = v => { v = String(v ?? ""); if (/^[=+\-@]/.test(v)) v = "'" + v; return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const csv = [cols.join(","), ...rows.map(r => cols.map(c => cell(r[c])).join(","))].join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
}


/* =====================================================================
   Build 14: phone notifications, online payments, bookings and waitlists,
   cancelling a class, trial follow-ups, awards, video homework, the shop,
   locations, and instructor pay.
   ===================================================================== */

// ---------- small shared pieces ----------
let kc14 = { locs: [], ins: [] }, liteStudents = null;
async function loadClassExtras() {
  const [l, i] = await Promise.all([sb.from("locations").select("*").eq("active", true).order("name"), sb.from("instructors").select("*").eq("active", true).order("name")]);
  kc14 = { locs: l.data || [], ins: i.data || [] };
  return kc14;
}
const locName = id => (kc14.locs.find(l => l.id === id) || {}).name || "";
// Who's teaching a class on a date: the cover instructor if someone's covering, otherwise the usual one.
const teacherOf = (c, cover) => (cover?.instructor_id && (kc14.ins.find(i => i.id === cover.instructor_id) || {}).name) || c?.instructor || "";
async function loadWeekExtras(from, to) {
  const [x, b] = await Promise.all([
    sb.from("class_cancellations").select("*").gte("class_date", from).lte("class_date", to),
    sb.from("class_bookings").select("class_id,class_date,student_id,status").gte("class_date", from).lte("class_date", to).neq("status", "cancelled")]);
  const counts = [];
  (b.data || []).forEach(r => { let c = counts.find(x => x.class_id === r.class_id && x.class_date === r.class_date);
    if (!c) counts.push(c = { class_id: r.class_id, class_date: r.class_date, booked: 0, waitlist: 0 }); c[r.status === "booked" ? "booked" : "waitlist"]++; });
  return { cancels: x.data || [], counts };
}
async function studentsLite(force) {
  if (liteStudents && !force) return liteStudents;
  return (liteStudents = await fetchAll(() => sb.from("students").select("id,first_name,last_name,family_id").eq("active", true).order("first_name").order("id")));
}
// A panel with its own buttons (not a form).
function panel(title, html) {
  const wrap = document.createElement("div");
  wrap.className = "sheet-wrap";
  wrap.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}"><h2>${esc(title)}</h2>${html}</div>`;
  document.body.appendChild(wrap);
  const close = () => wrap.remove();
  wrap.addEventListener("click", e => { if (e.target === wrap || e.target.closest("[data-close]")) close(); });
  wrap.addEventListener("keydown", e => { if (e.key === "Escape") close(); });
  return wrap;
}
const locSeg = (locs, cur) => locs.length > 1 ? `<div class="seg loc-seg" role="group" aria-label="Location"><button type="button" data-loc="" class="${cur ? "" : "on"}">All locations</button>${locs.map(l =>
  `<button type="button" data-loc="${l.id}" class="${cur === l.id ? "on" : ""}">📍 ${esc(l.name)}</button>`).join("")}</div>` : "";

// ---------- phone notifications ----------
async function pushFn(body) {
  try { const { data, error } = await sb.functions.invoke("push", { body }); if (error) return { error: error.message }; return data || {}; }
  catch (e) { return { error: String(e?.message || e) }; }
}
const b64u = s => { const b = atob((s + "=".repeat((4 - s.length % 4) % 4)).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(b, c => c.charCodeAt(0)); };
const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
const isStandalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
// "Add to Home Screen" card for iPhone and iPad. Apple has no install prompt websites can trigger, so this shows how to do it:
// only in a browser (not the Home Screen app), from the second visit (or right after joining), never again after "Got it",
// and two weeks after "Not now". Also matters for notifications: on iPhone they only work from the Home Screen app.
function maybeA2hs(now = false) {
  const ipad = navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
  if (!(isIos() || ipad) || isStandalone() || document.querySelector(".a2hs")) return;
  let st = {}; try { st = JSON.parse(localStorage.getItem("kc-a2hs") || "{}"); } catch { /* private browsing */ }
  const save = () => { try { localStorage.setItem("kc-a2hs", JSON.stringify(st)); } catch { /* private browsing */ } };
  try { if (!sessionStorage.getItem("kc-a2hs-seen")) { sessionStorage.setItem("kc-a2hs-seen", "1"); st.v = (st.v || 0) + 1; save(); } } catch { /* private browsing */ }
  if (st.done || (st.until && Date.now() < st.until) || (!now && (st.v || 0) < 2)) return;
  const ua = navigator.userAgent, inApp = /FBAN|FBAV|Instagram|Line\/|GSA\/|Snapchat/i.test(ua), other = /CriOS|EdgiOS|FxiOS|OPiOS/.test(ua);
  const shareIc = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/></svg>`;
  const steps = inApp ? `<li>Tap <b>⋯</b> and choose <b>Open in Safari</b> (or Open in browser)</li><li>Then tap <span class="a2-ic">${shareIc}</span> <b>Share</b> › <b>Add to Home Screen</b></li>`
    : `<li>Tap <span class="a2-ic">${shareIc}</span> <b>Share</b> ${other || ipad ? "at the top of the screen" : "at the bottom of the screen (on newer iPhones, tap <b>⋯</b> first)"}</li>
       <li>Scroll down and tap <b>Add to Home Screen</b></li><li>Tap <b>Add</b>. Then open ${esc(APP)} from your Home Screen</li>`;
  const el = document.createElement("div");
  el.className = "a2hs" + (!inApp && !other && !ipad ? " a2-down" : "");
  el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "Add to Home Screen");
  el.innerHTML = `<div class="a2-card"><div class="a2-top"><img src="icon-192.png" alt="" width="44" height="44"><div><b>Add ${esc(APP)} to your Home Screen</b>
      <small>It opens like an app, full screen, and can send you notifications.</small></div></div>
    <ol class="a2-steps">${steps}</ol>
    <div class="actions"><button type="button" class="btn small" data-a2="done">Got it</button><button type="button" class="btn ghost small" data-a2="later">Not now</button></div></div>`;
  el.addEventListener("click", e => { const b = e.target.closest("[data-a2]"); if (!b) return;
    if (b.dataset.a2 === "done") st.done = true; else st.until = Date.now() + 14 * 864e5;
    save(); el.classList.add("a2-out"); setTimeout(() => el.remove(), 250); });
  document.body.appendChild(el);
}
async function pushSub() {
  if (!pushSupported()) return null;
  try { const reg = await navigator.serviceWorker.getRegistration(); return reg ? await reg.pushManager.getSubscription() : null; } catch { return null; }
}
async function pushEnable() {
  if (!pushSupported()) throw new Error(isIos() && !isStandalone() ? "On iPhone and iPad: tap Share › Add to Home Screen, open KyuConnect from your Home Screen, then turn this on there." : "This browser can't show notifications. Try Chrome, or the app from Google Play.");
  const k = await pushFn({ action: "key" });
  if (!k?.key) throw new Error("Phone notifications aren't switched on for the app yet. Please let your ${clubWord()} know.");
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error("Notifications are blocked for this app. Allow them in your browser or phone settings, then try again.");
  const reg = await navigator.serviceWorker.register("sw.js"); await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(k.key) });
  const save = s => { const j = s.toJSON(); return sb.from("push_subscriptions").upsert({ user_id: ctx.uid, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth,
    user_agent: navigator.userAgent.slice(0, 200) }, { onConflict: "endpoint" }); };
  let { error } = await save(sub);
  if (error) {   // this device was last used by someone else: start fresh
    await sub.unsubscribe().catch(() => {});
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(k.key) });
    ({ error } = await save(sub));
    if (error) throw new Error(error.message);
  }
}
async function pushDisable() {
  const sub = await pushSub(); if (!sub) return;
  await sb.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
  await sub.unsubscribe().catch(() => {});
}
const STAFF_PUSH = [["messages", "💬 Messages from parents"], ["homework", "🎥 Homework videos and replies"]];
const PARENT_PUSH = [["announcements", "📣 Announcements"], ["cancel", "🚫 Class cancellations"], ["messages", "💬 Replies from the ${clubWord()}"],
  ["bookings", "📌 A spot opens up from the waitlist"], ["invoices", "💳 New and overdue invoices"], ["homework", "🎥 Comments on homework videos"]];
const pushPrefs = (n, kinds) => kinds.map(([k, l]) => `<label><input type="checkbox" name="push_${k}" ${(n?.push || {})[k] !== false ? "checked" : ""}>${esc(l)}</label>`).join("");
const readPush = (f, kinds) => Object.fromEntries(kinds.map(([k]) => [k, !!f["push_" + k]?.checked]));
function pushBoxHtml(n, kinds) {
  return `<div class="pushbox"><p class="flabel">Phone notifications</p>
    <p class="note" style="margin-top:0">Pop-up alerts on this phone or computer, even when ${esc(APP)} is closed. Turn them on for each device you use.</p>
    <p class="push-state" data-push-state>Checking this device…</p>
    <div class="actions"><button type="button" class="btn small" data-push="on" hidden>Turn on for this device</button>
      <button type="button" class="btn ghost small" data-push="test" hidden>Send a test</button><button type="button" class="btn ghost small" data-push="off" hidden>Turn off on this device</button></div>
    <p class="flabel">Notify me about</p><div class="checks">${pushPrefs(n, kinds)}</div></div>`;
}
async function bindPushBox(el) {
  const box = el.querySelector(".pushbox"); if (!box) return;
  const st = box.querySelector("[data-push-state]"), b = k => box.querySelector(`[data-push="${k}"]`);
  const show = async () => {
    const sub = await pushSub(), on = !!sub && Notification.permission === "granted";
    st.textContent = !pushSupported() ? (isIos() && !isStandalone() ? "On iPhone and iPad, add the app to your Home Screen first (Share › Add to Home Screen), then open it from there." : "This browser can't show notifications.")
      : on ? "✓ On for this device." : Notification.permission === "denied" ? "Blocked for this app. Allow notifications in your browser or phone settings." : "Off for this device.";
    b("on").hidden = on || !pushSupported(); b("test").hidden = !on; b("off").hidden = !on;
  };
  box.addEventListener("click", guard(async e => {
    const x = e.target.closest("[data-push]"); if (!x) return;
    if (x.dataset.push === "on") { await pushEnable(); toast("Notifications are on for this device"); pushFn({ action: "test" }); }
    if (x.dataset.push === "off") { await pushDisable(); toast("Notifications are off for this device"); }
    if (x.dataset.push === "test") { const r = await pushFn({ action: "test" }); toast(r.error || (r.sent ? "Test sent. It should pop up in a moment." : r.note || "Nothing was sent. Try turning it off and on again."), !!r.error || !r.sent); }
    await show();
  }));
  await show();
}
// Fire-and-forget pushes after something happens in the app.
const pushParents = (ids, kind, title, body, url = "#/p/home") => pushFn({ action: "send", kind, title, body, url, ...(ids ? { student_ids: ids } : {}) });
const pushStaff = (schoolId, kind, title, body, url) => pushFn({ action: "send_staff", school_id: schoolId, kind, title, body, url });

// Settings helper (for the person who runs KyuConnect): make the VAPID key pair once, in the browser.
async function viewPushKeys() {
  root.innerHTML = `<div class="auth"><h1>Phone notification keys</h1><p class="muted">Make these once, for the whole app (not per dojo).</p><div id="pk"><p class="muted">Making keys…</p></div></div>`;
  const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey)), jwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
  const pub = btoa(String.fromCharCode(...raw)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  document.getElementById("pk").innerHTML = `<p>In Supabase: <b>Edge Functions › Secrets</b>, add these two. Keep the private key secret: don't put it in config.js, GitHub or email.</p>
    <label>VAPID_PUBLIC_KEY<input readonly value="${esc(pub)}"></label><button class="btn ghost small" data-copy="${esc(pub)}">Copy</button>
    <label>VAPID_PRIVATE_KEY<input readonly value="${esc(jwk.d)}"></label><button class="btn ghost small" data-copy="${esc(jwk.d)}">Copy</button>
    <p class="note">Only make them once. New keys switch off every phone that already turned notifications on.</p><p><a class="btn" href="#/home">Done</a></p>`;
  root.onclick = e => { const c = e.target.closest("[data-copy]"); if (c) copy(c.dataset.copy); };
}

// ---------- online payments (Stripe Connect) ----------
async function payFn(body) {
  const { data, error } = await sb.functions.invoke("pay", { body: { return_url: appUrl() + location.hash, ...body } });
  if (error) { let msg; try { msg = (await error.context.json()).error; } catch { msg = error.message; } throw new Error(msg || "Online payments aren't switched on yet"); }
  return data;
}
async function bindPayOnline(box) {
  if (!box) return;
  const sc = ctx.school;
  box.innerHTML = `<p class="muted">Checking your Stripe account…</p>`;
  let st;
  try { st = await payFn({ action: "status" }); } catch (e) { box.innerHTML = `<p class="note">${esc(e.message)}</p>`; return; }
  if (typeof st.ready === "boolean") ctx.school.stripe_ready = st.ready;
  const [fa, sa] = await Promise.all([sb.from("families").select("id", { count: "exact", head: true }).eq("autopay_on", true), sb.from("students").select("id", { count: "exact", head: true }).eq("autopay_on", true)]);
  const autos = (fa.count || 0) + (sa.count || 0);
  box.innerHTML = `${desc("Parents pay invoices by card or direct debit from the members page, and can turn on autopay so invoices are paid on their due date. The money goes straight to your own Stripe account.")}
    ${!st.connected ? `<div class="actions"><button type="button" class="btn" data-pay="connect">Connect with Stripe</button></div>
        <p class="note">Takes about 10 minutes: your business details, ABN and the bank account for payouts. Stripe's fees come out of each payment.</p>`
      : !st.ready ? `<p class="tag warn">Not finished</p><p class="note">Stripe needs a few more details${st.due ? ` (${st.due} item${st.due > 1 ? "s" : ""})` : ""} before you can take payments.</p>
        <div class="actions"><button type="button" class="btn" data-pay="connect">Finish setting up</button></div>`
      : `<p><span class="tag ok">✓ Connected</span>${st.payouts ? "" : ` <span class="tag warn">Payouts not set up yet</span>`}</p>
        <label class="inline-check"><input type="checkbox" data-pay-on ${sc.online_pay ? "checked" : ""}>Show "Pay now" and autopay to parents</label>
        <p class="stat"><b>${autos}</b> ${autos === 1 ? "family has" : "families have"} autopay on.</p>
        <div class="actions"><button type="button" class="btn ghost small" data-pay="dashboard">Open Stripe (payouts and refunds)</button></div>`}
    <p class="note">Paid online invoices are marked paid by themselves. Autopay charges each invoice once, on its due date (or the next morning if the invoice is made late). If a payment fails, the invoice shows the reason and stays unpaid.</p>`;
  box.onclick = guard(async e => {
    const b = e.target.closest("[data-pay]"); if (!b) return;
    const r = await payFn({ action: b.dataset.pay });
    if (r.url) { if (b.dataset.pay === "dashboard") window.open(r.url, "_blank", "noopener"); else location.href = r.url; }
  });
  box.onchange = guard(async e => {
    if (!e.target.matches("[data-pay-on]")) return;
    await q(sb.from("schools").update({ online_pay: e.target.checked }).eq("id", sc.id));
    ctx.school.online_pay = e.target.checked; toast(e.target.checked ? "Parents can now pay online" : "Online payments are hidden from parents");
  });
}
// Members page › Me › Payments: pay now, and autopay.
function payOnlineHtml(data, kids, unpaid) {
  const ready = new Set(kids.filter(k => k.school?.pay_ready).map(k => k.school.id));
  if (!ready.size) return "";
  const payers = [...new Map(kids.filter(k => ready.has(k.school.id)).map(k => [k.family_id || k.id, k])).values()];
  return `${unpaid.filter(i => ready.has(i.school_id)).map(i => `<p><button type="button" class="btn small" data-paynow="${i.id}">💳 Pay ${money(i.amount)} now: ${invNo(i)}</button></p>`).join("")}
    <h3>Automatic payments</h3>${payers.map(k => { const who = k.family_id ? "your family" : k.first_name;
      return k.autopay_on ? `<p>✓ Automatic payments are on for ${esc(who)}${k.pay_method_label ? ` (${esc(k.pay_method_label)})` : ""}. Invoices are paid on their due date.
          <button type="button" class="linkbtn" data-autooff="${k.family_id || ""}|${k.family_id ? "" : k.id}">Turn off</button></p>`
        : `<p><button type="button" class="btn ghost small" data-autoon="${k.family_id || ""}|${k.family_id ? "" : k.id}">Set up automatic payments${payers.length > 1 ? ` for ${esc(who)}` : ""}</button></p>`; }).join("")}
    <p class="note">Card or bank account (direct debit). Payments are handled securely by Stripe; the dojo never sees your card number.</p>`;
}
function bindPayOnline2(main, refresh) {
  main.addEventListener("click", guard(async e => {
    const p = e.target.closest("[data-paynow]"), on = e.target.closest("[data-autoon]"), off = e.target.closest("[data-autooff]");
    if (p) {
      const save = confirm("Save this card or bank account for automatic payments? Future invoices will then be paid on their due date.\n\nOK = pay and turn on automatic payments\nCancel = just pay this one");
      const r = await payFn({ action: "checkout", invoice_id: p.dataset.paynow, save, return_url: appUrl() + "#/p/me" });
      if (r.url) location.href = r.url;
    }
    if (on) { const [fam, stu] = on.dataset.autoon.split("|"); const r = await payFn({ action: "autopay", family_id: fam || null, student_id: stu || null, return_url: appUrl() + "#/p/me" }); if (r.url) location.href = r.url; }
    if (off) {
      if (!confirm("Turn off automatic payments? You'll need to pay each invoice yourself.")) return;
      const [fam, stu] = off.dataset.autooff.split("|"); await q(sb.rpc("guardian_autopay_off", { p_family: fam || null, p_student: stu || null }));
      toast("Automatic payments are off"); refresh("me");
    }
  }));
}

// ---------- timetable with cancellations, bookings and locations ----------
function timetableHtml(classes, weekStart, { editable = false, cancels = [], counts = [], mine = [], kids = [], locs = [], bookable = false } = {}) {
  const today = todayIso(), L = new Map(locs.map(l => [l.id, l.name]));
  const cnt = (c, d) => counts.find(x => x.class_id === c.id && x.class_date === d) || { booked: 0, waitlist: 0 };
  // Compact by default: time, name and anything you must act on. The rest is behind "View details".
  let all = false; try { all = localStorage.getItem("kc-tt-all") === "1"; } catch { /* fine */ }
  return `<div class="tt-wrap ${all ? "tt-all" : ""}"><div class="tt-bar"><button type="button" class="linkbtn" data-tt-all aria-pressed="${all}">${all ? "Hide details" : "Show all details"}</button></div><div class="tt">${[0, 1, 2, 3, 4, 5, 6].map(i => {
    const d = addDays(weekStart, i), list = classes.filter(c => runsOn(c, d)).sort((a, b) => a.start_time.localeCompare(b.start_time));
    return `<section class="tt-day ${d === today ? "today" : ""} ${list.length ? "" : "tt-empty"}"><h3>${esc(shortDay(d))}${d === today ? ' <span class="tag ok">Today</span>' : ""}</h3>
      ${list.map(c => {
        const x = cancels.find(y => y.class_id === c.id && y.class_date === d), n = cnt(c, d), full = c.capacity && n.booked >= c.capacity;
        const spots = c.capacity ? `${n.booked}/${c.capacity} booked${n.waitlist ? ` · ${n.waitlist} waiting` : ""}` : n.booked ? `${n.booked} booked` : "";
        const book = bookable && c.booking && !x && d >= today ? `<span class="tt-book">${kids.map(k => {
          const m = mine.find(b => b.class_id === c.id && b.class_date === d && b.student_id === k.id);
          return m ? `<span class="tt-mine">${m.status === "booked" ? "✓" : "⏳"} ${esc(k.first_name)} ${m.status === "booked" ? "booked" : `on the waitlist (#${m.position})`}
              <button type="button" class="linkbtn" data-book="${c.id}|${d}|${k.id}|off">${m.status === "booked" ? "Cancel" : "Leave"}</button></span>`
            : `<button type="button" class="btn small ${full ? "ghost" : ""}" data-book="${c.id}|${d}|${k.id}|on">${full ? "Join waitlist" : "Book"}${kids.length > 1 ? ": " + esc(k.first_name) : ""}</button>`; }).join("")}</span>` : "";
        const tag = editable ? `button type="button" data-cls="${c.id}" data-date="${d}"` : "div";
        return `<${tag} class="tt-cls ${classKind(c) !== "weekly" ? "special" : ""} ${x ? "cancelled" : ""}">
          <span class="tt-time">${fmtTime(c.start_time)}${c.end_time ? "–" + fmtTime(c.end_time) : ""}</span><strong>${esc(c.name)}</strong>
          ${x ? `<span class="tag warn">Cancelled</span>${x.reason ? `<span class="tt-sub">${esc(x.reason)}</span>` : ""}` : ""}
          ${(() => { const more = (c.audience ? `<span class="tt-sub">${esc(c.audience)}</span>` : "") + (c.instructor ? `<span class="tt-sub">👤 ${esc(c.instructor)}</span>` : "")
            + (c.location_text ? `<span class="tt-sub">📍 ${esc(c.location_text)}</span>` : L.size > 1 && c.location_id ? `<span class="tt-sub">📍 ${esc(L.get(c.location_id) || "")}</span>` : "")
            + (!x && (c.booking || spots) ? `<span class="tt-sub">${c.booking ? "📌 " : "👥 "}${spots || "Booking needed"}</span>` : "")
            + (c.notes ? `<span class="tt-sub tt-note">${esc(c.notes)}</span>` : "");
            return more ? `<span class="tt-more">${more}</span>${editable ? "" : `<button type="button" class="linkbtn tt-dbtn" data-tt-one aria-expanded="false">View details</button>`}` : ""; })()}
          ${classKind(c) === "once" ? `<span class="tag new">One-off</span>` : classKind(c) === "times" ? `<span class="tag new">Week ${Math.round((new Date(d) - new Date(c.starts_on)) / 604800000) + 1} of ${c.repeats}</span>` : classKind(c) === "range" ? `<span class="tag new">Until ${esc(shortDay(c.ends_on))}</span>` : ""}
          ${book}</${editable ? "button" : "div"}>`; }).join("") || `<p class="muted tt-none">No classes</p>`}</section>`; }).join("")}</div></div>`;
}

document.addEventListener("click", e => {
  const all = e.target.closest("[data-tt-all]");
  if (all) { const w = all.closest(".tt-wrap"), on = !w.classList.contains("tt-all"); w.classList.toggle("tt-all", on);
    all.textContent = on ? "Hide details" : "Show all details"; all.setAttribute("aria-pressed", on); try { localStorage.setItem("kc-tt-all", on ? "1" : "0"); } catch { /* fine */ } return; }
  const one = e.target.closest("[data-tt-one]");
  if (one) { const c = one.closest(".tt-cls"), on = !c.classList.contains("open"); c.classList.toggle("open", on); one.textContent = on ? "Hide details" : "View details"; one.setAttribute("aria-expanded", on); }
});
// Members page › Classes, as a list: each class, when it runs, and booking for the next one.
function classListHtml(classes, { cancels = [], counts = [], mine = [], kids = [], locs = [], bookable = false } = {}) {
  const today = todayIso(), L = new Map(locs.map(l => [l.id, l.name]));
  const next = c => { for (let i = 0; i < 370; i++) { const d = addDays(today, i); if (runsOn(c, d)) return d; if (c.ends_on && d > c.ends_on) break; } return null; };
  const rows = classes.map(c => ({ c, d: next(c) })).filter(r => r.d || classKind(r.c) === "weekly")
    .sort((a, b) => classKind(a.c) === "weekly" && classKind(b.c) === "weekly" ? (a.c.weekday - b.c.weekday || a.c.start_time.localeCompare(b.c.start_time)) : String(a.d).localeCompare(String(b.d)));
  if (!rows.length) return `<p class="muted">No upcoming classes.</p>`;
  return `<div class="list cls-list">${rows.map(({ c, d }) => {
    const x = d && cancels.find(y => y.class_id === c.id && y.class_date === d), n = counts.find(y => y.class_id === c.id && y.class_date === d) || { booked: 0, waitlist: 0 };
    const full = c.capacity && n.booked >= c.capacity, place = c.location_text || (L.size > 1 && c.location_id ? L.get(c.location_id) : "");
    const when = (classKind(c) === "weekly" ? `Every ${DAYS[c.weekday]}` : classKind(c) === "once" ? shortDay(c.starts_on) : classKind(c) === "range" ? `Every ${DAYS[c.weekday]} until ${shortDay(c.ends_on)}` : `${c.repeats} weeks from ${shortDay(c.starts_on)}`) + (c.term_only ? ", school terms" : "");
    const book = bookable && c.booking && d && !x ? kids.map(k => { const m = mine.find(b => b.class_id === c.id && b.class_date === d && b.student_id === k.id);
      return m ? `<span class="tt-mine">${m.status === "booked" ? "✓" : "⏳"} ${esc(k.first_name)} ${m.status === "booked" ? "booked" : `on the waitlist (#${m.position})`} <button type="button" class="linkbtn" data-book="${c.id}|${d}|${k.id}|off">${m.status === "booked" ? "Cancel" : "Leave"}</button></span>`
        : `<button type="button" class="btn small ${full ? "ghost" : ""}" data-book="${c.id}|${d}|${k.id}|on">${full ? "Join waitlist" : "Book"}${kids.length > 1 ? ": " + esc(k.first_name) : ""}</button>`; }).join("") : "";
    return `<div class="row cls-row"><span><strong>${esc(c.name)}</strong>${c.audience ? ` <span class="muted">· ${esc(c.audience)}</span>` : ""}
      <span class="sub">${esc(when)}, ${fmtTime(c.start_time)}${c.end_time ? "–" + fmtTime(c.end_time) : ""}${place ? " · 📍 " + esc(place) : ""}${c.instructor ? " · " + esc(c.instructor) : ""}</span>
      ${d ? `<span class="sub">Next: ${esc(shortDay(d))}${x ? ` <span class="tag warn">Cancelled</span>${x.reason ? " " + esc(x.reason) : ""}` : ""}${c.booking && !x ? ` · 📌 ${c.capacity ? `${n.booked}/${c.capacity} booked` : `${n.booked} booked`}${n.waitlist ? `, ${n.waitlist} waiting` : ""}` : ""}</span>` : ""}
      ${c.notes ? `<span class="sub tt-note">${esc(c.notes)}</span>` : ""}${book ? `<span class="tt-book">${book}</span>` : ""}</span></div>`; }).join("")}</div>`;
}
// Members page › Timetable: parents see the week, book a spot or join the waitlist.
async function pTimetable(main) {
  main.innerHTML = `<p class="muted">Loading…</p>`;
  let list = [];
  const load = async () => { const { data, error } = await sb.rpc("guardian_timetable"); list = error ? [] : (data || []);
    list.forEach(s => (s.classes || []).forEach(c => { c._hols = s.holidays || []; })); };
  await load();
  let ws = mondayOf(todayIso()), loc = "", view = "list";
  try { view = localStorage.getItem("p-tt-view") || "list"; } catch { /* ignore */ }
  const draw = () => {
    main.innerHTML = `<h1 class="ptitle">Classes</h1>
      <div class="seg" role="group" aria-label="View"><button type="button" data-view="list" class="${view === "list" ? "on" : ""}">List</button><button type="button" data-view="timetable" class="${view === "timetable" ? "on" : ""}">Timetable</button></div>
      ${view === "timetable" ? weekNav(ws) : ""}${list.map(s => { const locs = s.locations || [], cls = loc ? s.classes.filter(c => c.location_id === loc) : s.classes;
      const opts = { cancels: s.cancellations || [], counts: s.counts || [], mine: s.mine || [], kids: s.kids || [], locs, bookable: true };
      return `${list.length > 1 ? `<h2>${esc(s.school)}</h2>` : ""}${locSeg(locs, loc)}${!s.classes.length ? `<p class="muted">No classes have been added yet.</p>`
        : view === "timetable" ? timetableHtml(cls, ws, opts) : classListHtml(cls, opts)}`; }).join("") || `<p class="muted">No classes yet.</p>`}
      ${list.some(s => s.classes.some(c => c.booking)) ? `<p class="note">📌 These classes need booking. If one is full, join the waitlist: if a spot opens up you're booked in and we'll let you know.</p>` : ""}`;
  };
  main.onclick = guard(async e => {
    const vw = e.target.closest("[data-view]"); if (vw) { view = vw.dataset.view; try { localStorage.setItem("p-tt-view", view); } catch { /* ignore */ } return draw(); }
    const w = e.target.closest("[data-wk]"); if (w) { ws = w.dataset.wk === "0" ? mondayOf(todayIso()) : addDays(ws, Number(w.dataset.wk)); return draw(); }
    const l = e.target.closest("[data-loc]"); if (l) { loc = l.dataset.loc; return draw(); }
    const b = e.target.closest("[data-book]"); if (!b) return;
    const [cid, d, sid, act] = b.dataset.book.split("|"), kid = list.flatMap(s => s.kids || []).find(k => k.id === sid);
    if (act === "on") {
      const r = await q(sb.rpc("guardian_book", { p_student: sid, p_class: cid, p_date: d }));
      toast(r.status === "booked" ? `${kid?.first_name || "Your child"} is booked in` : `${kid?.first_name || "Your child"} is on the waitlist (number ${r.position}). We'll let you know if a spot opens.`);
    } else {
      if (!confirm("Cancel this booking?")) return;
      const r = await q(sb.rpc("guardian_unbook", { p_student: sid, p_class: cid, p_date: d }));
      if (r?.promoted) pushFn({ action: "promoted", class_id: cid, class_date: d, student_id: r.promoted });
      toast("Booking cancelled");
    }
    await load(); draw();
  });
  draw();
}

// Training › a class on one date: bookings, cancel, who's teaching.
async function classDateSheet(c, d, after) {
  const [x, books, cover, studs] = await Promise.all([
    q(sb.from("class_cancellations").select("*").eq("class_id", c.id).eq("class_date", d).maybeSingle()),
    q(sb.from("class_bookings").select("*").eq("class_id", c.id).eq("class_date", d).neq("status", "cancelled").order("created_at")),
    q(sb.from("class_covers").select("*").eq("class_id", c.id).eq("class_date", d).maybeSingle()),
    studentsLite()]);
  const S = new Map(studs.map(s => [s.id, s])), nm = id => S.get(id) ? fullName(S.get(id)) : "A student";
  const booked = books.filter(b => b.status === "booked"), wait = books.filter(b => b.status === "waitlist"), past = d < todayIso();
  const row = (b, pos) => `<div class="row brow"><span>${pos ? `<b>${pos}.</b> ` : ""}${esc(nm(b.student_id))}</span>${past ? "" : `<button type="button" class="linkbtn" data-unb="${b.student_id}">Remove</button>`}</div>`;
  const wrap = panel(`${c.name} · ${shortDay(d)}`, `
    <p class="muted" style="margin-top:0">${fmtTime(c.start_time)}${c.end_time ? "–" + fmtTime(c.end_time) : ""}${c.location_text ? " · 📍 " + esc(c.location_text) : c.location_id && kc14.locs.length > 1 ? " · 📍 " + esc(locName(c.location_id)) : ""}</p>
    ${teacherOf(c, cover) ? `<p class="cds-ins"><b>Instructor:</b> ${esc(teacherOf(c, cover))}${cover?.instructor_id && cover.instructor_id !== c.instructor_id ? ` <span class="tag">Covering${c.instructor ? " for " + esc(c.instructor) : ""}</span>` : ""}</p>` : `<p class="cds-ins muted"><b>Instructor:</b> not set</p>`}
    ${x ? `<div class="card notice"><p><strong>Cancelled</strong>${x.reason ? ": " + esc(x.reason) : ""}</p>
        <div class="actions"><button type="button" class="btn small" data-undo>Undo: the class is on</button><button type="button" class="btn ghost small" data-postx>📣 Post the cancellation</button></div></div>`
      : `<div class="actions"><button type="button" class="btn ghost small" data-ci>✅ Check in</button>${past ? "" : `<button type="button" class="btn danger small" data-cancel>Cancel this class…</button>`}</div>`}
    ${c.booking || books.length ? `<h3>Booked${c.capacity ? ` (${booked.length} of ${c.capacity})` : ` (${booked.length})`}</h3>
      <div class="list">${booked.map(b => row(b)).join("") || `<p class="muted">Nobody yet.</p>`}</div>
      ${wait.length ? `<p class="flabel">Waitlist</p><div class="list">${wait.map((b, i) => row(b, i + 1)).join("")}</div>` : ""}
      ${x || past ? "" : `<form class="bar" data-addb style="margin-top:8px"><select name="s" aria-label="Student" style="margin-top:0"><option value="">Book a student in…</option>${studs.filter(s => !books.some(b => b.student_id === s.id)).map(s => opt(s.id, fullName(s))).join("")}</select><button class="btn small" type="submit">Book</button></form>`}` : ""}
    ${kc14.ins.length ? `<h3>Who's teaching</h3><form class="bar" data-cover><select name="i" aria-label="Instructor" style="margin-top:0">${opt("", "Nobody set", "")}${kc14.ins.map(i => opt(i.id, i.name + (i.id === c.instructor_id ? " (usual)" : ""), cover?.instructor_id || c.instructor_id || "")).join("")}</select><button class="btn ghost small" type="submit">Save</button></form>
      <p class="note">Change it when someone covers this class. Pay is added up under Reports › Instructor hours.</p>` : ""}
    <div class="actions" style="margin-top:14px"><button type="button" class="btn ghost small" data-edit>Edit class</button><button type="button" class="btn ghost small" data-post>📣 Post to socials</button><button type="button" class="btn ghost small" data-close>Close</button></div>`);
  const again = () => { wrap.remove(); after?.(); classDateSheet(c, d, after); };
  wrap.addEventListener("click", guard(async e => {
    if (e.target.closest("[data-undo]")) { await q(sb.from("class_cancellations").delete().eq("id", x.id)); toast("The class is back on the timetable"); return again(); }
    if (e.target.closest("[data-cancel]")) { wrap.remove(); return cancelClassSheet(c, d, () => { after?.(); classDateSheet(c, d, after); }); }
    if (e.target.closest("[data-ci]")) { wrap.remove(); ci.classId = c.id; ci.date = d; ci.touched = true; location.hash = "#/checkin"; return; }
    if (e.target.closest("[data-edit]")) { wrap.remove(); return classSheet(c, after); }
    if (e.target.closest("[data-post]")) { wrap.remove(); return postClass(c); }
    if (e.target.closest("[data-postx]")) { wrap.remove(); return socialSheet({ title: "Post the cancellation", file: c.name + " cancelled",
      text: `⚠️ ${c.name} on ${new Date(d + "T00:00:00").toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long" })} is cancelled${x.reason ? ` (${x.reason})` : ""}. Sorry for the trouble, see you at the next class!`,
      image: () => textCardImage(`${c.name}: cancelled`, [shortDay(d), x.reason || ""].filter(Boolean)) }); }
    const u = e.target.closest("[data-unb]");
    if (u) { if (!confirm(`Remove ${nm(u.dataset.unb)}'s booking?`)) return;
      const r = await q(sb.rpc("staff_unbook", { p_student: u.dataset.unb, p_class: c.id, p_date: d }));
      if (r?.promoted) { pushFn({ action: "promoted", class_id: c.id, class_date: d, student_id: r.promoted }); toast(`${nm(r.promoted)} moved up from the waitlist`); }
      return again(); }
  }));
  wrap.querySelector("[data-addb]")?.addEventListener("submit", guard(async e => {
    e.preventDefault(); const sid = e.target.s.value; if (!sid) return;
    const r = await q(sb.rpc("staff_book", { p_student: sid, p_class: c.id, p_date: d }));
    toast(r.status === "booked" ? `${nm(sid)} is booked in` : `The class is full: ${nm(sid)} is on the waitlist (#${r.position})`); again();
  }));
  wrap.querySelector("[data-cover]")?.addEventListener("submit", guard(async e => {
    e.preventDefault(); const iid = e.target.i.value;
    if (!iid || iid === c.instructor_id) await q(sb.from("class_covers").delete().eq("class_id", c.id).eq("class_date", d));
    else await q(sb.from("class_covers").upsert({ class_id: c.id, class_date: d, instructor_id: iid }, { onConflict: "class_id,class_date" }));
    toast("Saved"); again();
  }));
}
// Cancel one date: marks the timetable and tells everyone affected.
async function cancelClassSheet(c, d, after) {
  const day = new Date(d + "T00:00:00").toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long" });
  const f = sheet(`Cancel ${c.name}`, `<p class="muted" style="margin-top:0">${esc(day)}, ${fmtTime(c.start_time)}</p>
    <label>Reason (optional, shown to parents)<input name="reason" maxlength="300" placeholder="e.g. Hall unavailable, ${egInstructor()} is away"></label>
    <label class="inline-check"><input type="checkbox" name="push" checked>Send a phone notification to everyone affected</label>
    <label class="inline-check"><input type="checkbox" name="tell">Also email them</label>
    <label class="cx-msg">Email message<textarea name="text" rows="6">Hi {first},\n\n${esc(c.name)} on ${esc(day)} at ${esc(fmtTime(c.start_time))} is cancelled. Sorry for the trouble – see you at the next class.\n\n${esc(ctx.school.name)}</textarea></label>
    <p class="note">"Everyone affected" means anyone booked in, plus students who came to <b>this class</b> in the last 8 weeks. Other members aren't told. The timetable shows it as cancelled for everyone.</p>`, async f => {
    const reason = nullIfEmpty(f.reason.value.trim());
    const { error } = await sb.from("class_cancellations").insert({ class_id: c.id, class_date: d, reason });
    if (error && !/duplicate|unique/i.test(error.message)) throw new Error(error.message);
    if (f.tell.checked || f.push.checked) {
      const [att, bk] = await Promise.all([
        fetchAll(() => sb.from("attendance").select("student_id").eq("class_id", c.id).gte("class_date", addDays(d, -56)).order("class_date")),
        q(sb.from("class_bookings").select("student_id").eq("class_id", c.id).eq("class_date", d).neq("status", "cancelled"))]);
      const ids = [...new Set([...att, ...bk].map(r => r.student_id))];
      if (ids.length) {
        const text = f.text.value.replace("is cancelled.", `is cancelled${reason ? ` (${reason})` : ""}.`);
        if (f.tell.checked) reportSend(await sendMessage(ids, `${c.name} cancelled: ${shortDay(d)}`, text, false, "cancel"));
        else toast(`Class cancelled. ${ids.length} ${ids.length === 1 ? "family" : "families"} notified on their phones (if they turned notifications on).`);
        if (f.push.checked) pushParents(ids, "cancel", `${c.name} is cancelled`, `${shortDay(d)}, ${fmtTime(c.start_time)}${reason ? ": " + reason : ""}`, "#/p/timetable");
      } else toast("Class cancelled. Nobody to tell yet.");
    } else toast("Class cancelled");
    after?.();
  }, "Cancel the class");
  f.querySelector("[type=submit]").classList.add("danger");
  const cxs = () => { f.querySelector(".cx-msg").hidden = !f.tell.checked; }; f.tell.addEventListener("change", cxs); cxs();
}

// ---------- awards for kids: class milestones and weekly streaks ----------
const STREAKS = [4, 8, 12, 26, 52];
const awardOf = key => { const n = Number(key.slice(1));
  return key[0] === "w" ? { key, icon: n >= 26 ? "🔥" : "📅", title: `${n} weeks in a row`, line: "for training every single week" }
    : { key, icon: n >= 100 ? "🏆" : n >= 50 ? "🔥" : n >= 25 ? "⭐" : "🎯", title: `${n} classes`, line: "for turning up and training hard" }; };
const awardsEarned = (total, streak) => [...MILESTONES.filter(m => m <= total).map(m => "c" + m), ...STREAKS.filter(w => w <= streak).map(w => "w" + w)].map(awardOf);
function drawAward(cv, a) {
  const W = 2000, H = 1414; cv.width = W; cv.height = H;
  const g = cv.getContext("2d"), F = "Georgia, 'Times New Roman', serif";
  g.fillStyle = "#fffdf7"; g.fillRect(0, 0, W, H);
  g.strokeStyle = "#b08d3c"; g.lineWidth = 18; g.strokeRect(50, 50, W - 100, H - 100); g.lineWidth = 4; g.strokeRect(92, 92, W - 184, H - 184);
  g.textAlign = "center";
  const fit = (t, y, px, w = "", col = "#1d1d1f") => { if (!t) return; let s = px; do { g.font = `${w} ${s}px ${F}`; s -= 2; } while (g.measureText(t).width > W * 0.8 && s > 12); g.fillStyle = col; g.fillText(t, W / 2, y); };
  fit(String(a.school || "").toUpperCase(), 230, 52, "600", "#6b6f76");
  g.font = `200px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`; g.fillStyle = "#1d1d1f"; g.fillText(a.icon, W / 2, 500);
  fit("Award of Achievement", 660, 96, "700");
  fit("presented to", 750, 46, "italic", "#6b6f76");
  fit(a.name, 890, 124, "700", "#b08d3c");
  fit(a.title, 1020, 70, "600");
  fit(a.line, 1100, 44, "", "#444");
  fit(a.date, 1240, 40, "", "#6b6f76");
}
function printImage(src, landscape = true) {
  document.querySelectorAll(".print-only").forEach(x => x.remove());
  const d = document.createElement("div"); d.className = "print-only"; d.innerHTML = `<img src="${src}" alt="">`;
  document.body.appendChild(d); document.body.classList.add("printing");
  let st = document.getElementById("cert-page-style"); if (!st) { st = document.createElement("style"); st.id = "cert-page-style"; document.head.appendChild(st); }
  st.textContent = `@page { size: A4 ${landscape ? "landscape" : "portrait"}; margin: 0 }`;
  const done = () => { document.body.classList.remove("printing"); d.remove(); removeEventListener("afterprint", done); };
  addEventListener("afterprint", done);
  d.querySelector("img").onload = () => setTimeout(() => window.print(), 50);
}
// One award, on screen: download, print, post.
function awardSheet(a, { post = false } = {}) {
  const cv = document.createElement("canvas"); drawAward(cv, a);
  const src = cv.toDataURL("image/png"), file = `${a.name} ${a.title}.png`.replace(/[^\w .-]+/g, "");
  const wrap = panel(`${a.icon} ${a.title}`, `<img class="award-img" src="${src}" alt="Award for ${esc(a.name)}: ${esc(a.title)}">
    <div class="actions" style="margin-top:12px"><a class="btn small" href="${src}" download="${esc(file)}">Download</a><button type="button" class="btn ghost small" data-print>Print</button>
      ${post ? `<button type="button" class="btn ghost small" data-post>📣 Post to socials</button>` : ""}<button type="button" class="btn ghost small" data-close>Close</button></div>`);
  wrap.querySelector("[data-print]").onclick = () => printImage(src);
  wrap.querySelector("[data-post]")?.addEventListener("click", () => { wrap.remove(); socialSheet({ title: "Post this award", consent: true, file: file.replace(/\.png$/, ""),
    text: `🎉 Huge congratulations to ${a.name.split(" ")[0]} on ${a.title} at ${a.school}! ${a.icon} Keep it up! 🥋`, image: () => new Promise(r => cv.toBlob(r, "image/png")) }); });
}
// A pop-up at check-in when someone reaches a milestone.
function awardPop(s, n, { kiosk = false } = {}) {
  const a = { ...awardOf("c" + n), name: fullName(s), school: ctx.school?.name || "", date: certDate(todayIso()) };
  const wrap = panel("Milestone!", `<div class="award-pop"><p class="award-ico" aria-hidden="true">${a.icon}</p><p class="award-big">${esc(s.first_name)} just reached <b>${n} classes</b>!</p></div>
    <div class="actions">${kiosk ? "" : `<button type="button" class="btn small" data-show>See the award</button>`}<button type="button" class="btn ghost small" data-close>${kiosk ? "Great work!" : "Close"}</button></div>`);
  wrap.classList.add("award-wrap");
  wrap.querySelector("[data-show]")?.addEventListener("click", () => { wrap.remove(); awardSheet(a, { post: true }); });
  if (kiosk) setTimeout(() => wrap.remove(), 6000);
}
// Staff: a student's awards.
async function awardsFor(sid) {
  const [st, att] = await Promise.all([loadStats([sid]), fetchAll(() => sb.from("attendance").select("class_date").eq("student_id", sid).gte("class_date", addDays(todayIso(), -800)).order("class_date"))]);
  return awardsEarned(st.get(sid)?.total_classes || 0, trainingStreak(att));
}
async function awardListSheet(s) {
  const list = await awardsFor(s.id);
  const wrap = panel(`${s.first_name}'s awards`, list.length ? `<div class="badges">${list.map(a => `<button type="button" class="badge" data-aw="${a.key}"><b aria-hidden="true">${a.icon}</b>${esc(a.title)}</button>`).join("")}</div>
      <p class="note">Tap one to download, print or post it.</p><div class="actions"><button type="button" class="btn ghost small" data-close>Close</button></div>`
    : `<p class="muted">No awards yet. The first comes at ${MILESTONES[0]} classes, or ${STREAKS[0]} weeks in a row.</p><div class="actions"><button type="button" class="btn ghost small" data-close>Close</button></div>`);
  wrap.onclick = e => { const b = e.target.closest("[data-aw]"); if (!b) return; wrap.remove();
    awardSheet({ ...awardOf(b.dataset.aw), name: fullName(s), school: ctx.school.name, date: certDate(todayIso()) }, { post: true }); };
}

// ---------- video homework ----------
function homeworkCard(k, files, comments, nb, isStaff) {
  const mine = files.filter(f => f.kind === "student" && f.student_id === k.id && f.category === "Homework");
  const thread = f => comments.filter(c => c.file_id === f.id).map(c => `<div class="hw-c ${c.from_staff ? "staff" : ""}"><b>${esc(c.author_name || (c.from_staff ? "Instructor" : "Parent"))}</b> ${esc(c.body)}<small>${fmtDate(String(c.created_at).slice(0, 10))}</small></div>`).join("");
  return `<section class="card" id="homework"><h2>Video homework</h2>
    <p class="note" style="margin-top:0">Film ${esc(k.first_name)} practising${nb ? ` for ${esc(nb)}` : ""} and send it in. An instructor will watch it and leave a comment.</p>
    ${mine.map(f => `<div class="hw">${fileRow(f)}<p class="hw-st">${f.reviewed_at ? `<span class="tag ok">✓ Checked${f.reviewed_by ? " by " + esc(f.reviewed_by) : ""}</span>` : `<span class="tag">Waiting for an instructor</span>`}</p>
      ${thread(f)}${isStaff ? "" : `<form class="bar hw-reply" data-hwreply="${f.id}"><input name="body" maxlength="2000" placeholder="Reply…" aria-label="Reply" style="margin-top:0"><button class="btn ghost small" type="submit">Send</button></form>`}</div>`).join("") || `<p class="muted">Nothing sent yet.</p>`}
    ${isStaff ? "" : `<form id="up-hw" style="margin-top:12px"><label>What is it?<input name="title" maxlength="150" placeholder="e.g. ${clubType().drill}"></label>
      <label>Video (up to 3 minutes)<input type="file" name="file" required accept="video/*"></label>
      <p class="note">Tip: film in 1080p (HD), not 4K. A 4K clip is around 6 MB per second and takes much longer to send.</p>
      <div class="hw-prog" hidden><div class="meter"><span style="width:0%"></span></div><p class="note hw-prog-t">Starting…</p><button type="button" class="btn ghost small" data-hwcancel>Cancel upload</button></div>
      <button class="btn small" type="submit">Send to the ${clubWord()}</button></form>`}</section>`;
}
function bindHomework(main, k, nb, refresh) {
  const up = main.querySelector("#up-hw");
  if (up) up.onsubmit = guard(async e => {
    e.preventDefault(); const file = up.file.files[0]; if (!file) return;
    if (!/^video\//.test(file.type) && !/\.(mp4|mov|m4v|webm|3gp)$/i.test(file.name)) return toast("Please choose a video", true);
    if (file.size > 209715200) return toast(`That video is ${fmtSize(file.size)}. The most is 200 MB: try a shorter clip, or film in 1080p instead of 4K.`, true);
    const secs = await videoSeconds(file);
    if (secs > 200) return toast(`That video is ${Math.round(secs / 60)} minutes long. Please keep homework videos under 3 minutes.`, true);
    const btn = up.querySelector("[type=submit]"), prog = up.querySelector(".hw-prog"), bar = prog.querySelector(".meter span"), pt = prog.querySelector(".hw-prog-t");
    const ctl = new AbortController(); prog.hidden = false; btn.disabled = true; btn.textContent = "Sending… keep this page open";
    prog.querySelector("[data-hwcancel]").onclick = () => ctl.abort();
    let r = null;
    try {
      r = await q(sb.rpc("guardian_add_file", { p: { student_id: k.id, name: file.name, title: up.title.value.trim() || "Homework video", mime: file.type || "video/mp4", size: file.size, homework: true, belt: nb || null } }));
      await putFileProgress(r.id, file, p => { bar.style.width = Math.round(p * 100) + "%"; pt.textContent = `Sending: ${Math.round(p * 100)}% of ${fmtSize(file.size)}`; }, ctl.signal);
      pushStaff(k.school.id, "homework", "New homework video", `${k.first_name}: ${up.title.value.trim() || "Homework video"}`, "#/homework");
      toast("Sent! You'll see the instructor's comments here."); pState.files = null; refresh("progress");
    } catch (err) { if (r?.id) filesFn({ action: "delete", file_id: r.id }); toast(err.message, true); btn.disabled = false; btn.textContent = `Send to the ${clubWord()}`; prog.hidden = true; }
  });
  main.querySelectorAll("[data-hwreply]").forEach(f => f.onsubmit = guard(async e => {
    e.preventDefault(); const body = f.body.value.trim(); if (!body) return;
    await q(sb.rpc("guardian_comment", { p_file: f.dataset.hwreply, p_body: body }));
    pushStaff(k.school.id, "homework", `Reply from ${k.first_name}'s family`, body.slice(0, 120), "#/homework");
    toast("Sent"); refresh("progress");
  }));
}
// Training › Homework (staff): watch, comment, mark as checked.
async function viewHomework() {
  const v = loading();
  const [files, studs, me] = await Promise.all([
    q(sb.from("files").select("*").eq("kind", "student").eq("category", "Homework").order("created_at", { ascending: false }).limit(300)),
    studentsLite(true), staffName()]);
  const list = files.filter(f => !f.path || f.uploaded);
  const comments = list.length ? await q(sb.from("file_comments").select("*").in("file_id", list.map(f => f.id)).order("created_at")) : [];
  const S = new Map(studs.map(s => [s.id, s]));
  let show = "todo";
  const draw = () => {
    const rows = list.filter(f => show === "all" || (show === "todo" ? !f.reviewed_at : !!f.reviewed_at));
    v.innerHTML = `${trainNav("homework")}${desc("Videos parents send from their members page (Progress › Video homework). Watch, leave a comment, and mark them as checked.")}
      <div class="seg" role="group" aria-label="Show">${[["todo", `To check (${list.filter(f => !f.reviewed_at).length})`], ["done", "Checked"], ["all", "All"]].map(([k, l]) => `<button type="button" data-show="${k}" class="${show === k ? "on" : ""}">${l}</button>`).join("")}</div>
      <div class="hw-list">${rows.map(f => { const s = S.get(f.student_id);
        return `<section class="card hw"><h3>${esc(s ? fullName(s) : "Student")} <span class="muted">· ${esc(f.title)}</span></h3>
          <p class="note" style="margin-top:0">${fmtDate(String(f.created_at).slice(0, 10))}${f.belt ? ` · for ${esc(f.belt)}` : ""}</p>
          <div class="actions"><button type="button" class="btn small" data-watch="${f.id}">▶ Watch</button>
            ${f.reviewed_at ? `<span class="tag ok">✓ Checked${f.reviewed_by ? " by " + esc(f.reviewed_by) : ""}</span><button type="button" class="linkbtn" data-unrev="${f.id}">Undo</button>` : `<button type="button" class="btn ghost small" data-rev="${f.id}">Mark as checked</button>`}</div>
          ${comments.filter(c => c.file_id === f.id).map(c => `<div class="hw-c ${c.from_staff ? "staff" : ""}"><b>${esc(c.author_name || "")}</b> ${esc(c.body)}<small>${fmtDate(String(c.created_at).slice(0, 10))}</small></div>`).join("")}
          <form class="bar" data-hwc="${f.id}"><input name="body" maxlength="2000" placeholder="Comment for the family, e.g. Great stances! Watch your guard hand." aria-label="Comment" style="margin-top:0"><button class="btn small" type="submit">Send</button></form></section>`; }).join("")
        || `<p class="muted">${show === "todo" ? "All caught up. Nothing to check." : "No videos yet."}</p>`}</div>`;
  };
  v.onclick = guard(async e => {
    const sh = e.target.closest("[data-show]"); if (sh) { show = sh.dataset.show; return draw(); }
    const w = e.target.closest("[data-watch]"); if (w) return openFile(list.find(f => f.id === w.dataset.watch));
    const r = e.target.closest("[data-rev]"), u = e.target.closest("[data-unrev]");
    if (r || u) { const f = list.find(x => x.id === (r || u).dataset[r ? "rev" : "unrev"]);
      const patch = r ? { reviewed_at: new Date().toISOString(), reviewed_by: me } : { reviewed_at: null, reviewed_by: null };
      await q(sb.from("files").update(patch).eq("id", f.id)); Object.assign(f, patch);
      if (r) pushParents([f.student_id], "homework", "Homework checked ✓", `${f.title} was checked by ${me}`, "#/p/progress");
      draw(); }
  });
  v.addEventListener("submit", guard(async e => {
    const fm = e.target.closest("[data-hwc]"); if (!fm) return; e.preventDefault();
    const body = fm.body.value.trim(); if (!body) return;
    const f = list.find(x => x.id === fm.dataset.hwc);
    const row = await q(sb.from("file_comments").insert({ school_id: ctx.school.id, file_id: f.id, body, from_staff: true, author_name: me }).select("*").single());
    comments.push(row);
    pushParents([f.student_id], "homework", `${me} commented on ${f.title}`, body.slice(0, 120), "#/p/progress");
    toast("Comment sent"); draw();
  }));
  draw();
}

// ---------- dojo shop ----------
async function viewShop() {
  const v = loading();
  const items = await q(sb.from("products").select("*").eq("active", true).order("name"));
  const stockText = p => !p.track_stock ? "" : p.sizes.length ? p.sizes.map(s => `${s}: ${(p.stock || {})[s] ?? 0}`).join(" · ") : `${(p.stock || {})[""] ?? 0} in stock`;
  const low = p => p.track_stock && (p.sizes.length ? p.sizes : [""]).some(s => Number((p.stock || {})[s] ?? 0) <= 1);
  v.innerHTML = `<a class="link" href="#/payments" style="margin-top:0">‹ Payments</a><h2>Shop</h2>
    ${desc("Uniforms, gear and merchandise. Selling an item adds it to the student's (or family's) invoices, and takes it off your stock.")}
    <div class="actions" style="margin-bottom:12px"><button type="button" class="btn" id="sh-add">+ Add an item</button>${items.length ? `<button type="button" class="btn ghost" id="sh-sell">Sell an item</button>` : ""}</div>
    <div class="list">${items.map(p => `<div class="row shop-row"><span><strong>${esc(p.name)}</strong> <b>${money(p.price)}</b>${low(p) ? ` <span class="tag warn">Low stock</span>` : ""}
        <span class="sub">${p.sizes.length ? "Sizes " + esc(p.sizes.join(", ")) : "One size"}${p.track_stock ? " · " + esc(stockText(p)) : ""}</span></span>
        <span class="actions" style="margin:0"><button type="button" class="btn small" data-sell="${p.id}">Sell</button><button type="button" class="btn ghost small" data-edit="${p.id}">Edit</button></span></div>`).join("")
      || `<p class="muted">Nothing yet. Add your first item, e.g. a gi or a club T-shirt.</p>`}</div>`;
  v.onclick = e => {
    if (e.target.closest("#sh-add")) return productSheet(null);
    if (e.target.closest("#sh-sell")) return sellSheet(items);
    const s = e.target.closest("[data-sell]"); if (s) return sellSheet(items, { product: s.dataset.sell });
    const ed = e.target.closest("[data-edit]"); if (ed) return productSheet(items.find(p => p.id === ed.dataset.edit));
  };
}
function productSheet(p) {
  const isNew = !p;
  p = p || { name: "", price: "", sizes: [], stock: {}, track_stock: false };
  const f = sheet(isNew ? "Add an item" : `Edit ${p.name}`, `<label>Name<input name="name" required maxlength="80" value="${esc(p.name)}" placeholder="e.g. Kids gi"></label>
    <label>Price<input name="price" type="number" min="0" step="0.01" required value="${esc(p.price)}"></label>
    <label>Sizes (optional, separated by commas)<input name="sizes" maxlength="300" value="${esc((p.sizes || []).join(", "))}" placeholder="e.g. 000, 00, 0, 1, 2, 3, 4"></label>
    <label class="inline-check"><input type="checkbox" name="track" ${p.track_stock ? "checked" : ""}>Keep count of stock</label>
    <div class="stock-box"></div>
    ${isNew ? "" : `<div class="actions"><button type="button" class="btn danger small" data-rm>Remove item</button></div>`}`, async f => {
    const sizes = f.sizes.value.split(",").map(s => s.trim()).filter(Boolean).slice(0, 30);
    const stock = Object.fromEntries((sizes.length ? sizes : [""]).map(s => [s, Math.max(0, Number(f.querySelector(`[data-stock="${CSS.escape(s)}"]`)?.value) || 0)]));
    const rec = { name: f.name.value.trim(), price: Number(f.price.value), sizes, track_stock: f.track.checked, stock };
    if (isNew) await q(sb.from("products").insert(rec)); else await q(sb.from("products").update(rec).eq("id", p.id));
    toast(isNew ? "Item added" : "Item saved"); route();
  }, isNew ? "Add item" : "Save");
  const box = f.querySelector(".stock-box");
  const drawStock = () => {
    const sizes = f.sizes.value.split(",").map(s => s.trim()).filter(Boolean);
    const cur = Object.fromEntries([...box.querySelectorAll("[data-stock]")].map(i => [i.dataset.stock, i.value]));
    box.hidden = !f.track.checked;
    box.innerHTML = `<p class="flabel">How many in stock</p><div class="stock-grid">${(sizes.length ? sizes : [""]).map(s => `<label>${s ? esc(s) : "In stock"}<input type="number" min="0" data-stock="${esc(s)}" value="${esc(cur[s] ?? (p.stock || {})[s] ?? 0)}"></label>`).join("")}</div>`;
  };
  f.sizes.addEventListener("input", drawStock); f.track.addEventListener("change", drawStock); drawStock();
  f.querySelector("[data-rm]")?.addEventListener("click", guard(async () => {
    if (!confirm("Remove this item from the shop? Invoices already made are kept.")) return;
    await q(sb.from("products").update({ active: false }).eq("id", p.id)); f.closest(".sheet-wrap").remove(); toast("Item removed"); route();
  }));
}
async function sellSheet(items, { product = "", student = "" } = {}) {
  if (!items) items = await q(sb.from("products").select("*").eq("active", true).order("name"));
  if (!items.length) { toast("Add items to your shop first (Payments › Shop)", true); location.hash = "#/shop"; return; }
  const studs = await studentsLite();
  const f = sheet("Sell an item", `<label>Item<select name="p">${items.map(p => opt(p.id, `${p.name} (${money(p.price)})`, product || items[0].id)).join("")}</select></label>
    <div class="grid2"><label class="sz">Size<select name="size"></select></label><label>How many<input type="number" name="qty" min="1" max="50" value="1"></label></div>
    <label>Student<select name="s" required>${studs.map(s => opt(s.id, fullName(s), student)).join("")}</select></label>
    <label>Due<input type="date" name="due" value="${addDays(todayIso(), 7)}"></label>
    <label class="inline-check"><input type="checkbox" name="email">Email the invoice now</label>
    <p class="note" data-total></p>`, async f => {
    const p = items.find(x => x.id === f.p.value), s = studs.find(x => x.id === f.s.value);
    const id = await q(sb.rpc("sell_product", { p_product: p.id, p_size: f.size.value || null, p_qty: Number(f.qty.value) || 1, p_student: s.id, p_family: s.family_id || null, p_due: f.due.value || null }));
    if (f.email.checked) reportSend(await emailInvoices([id])); else toast("Sold. The invoice is under Payments.");
    if (location.hash.startsWith("#/shop")) route();
  }, "Sell");
  const sync = () => { const p = items.find(x => x.id === f.p.value);
    f.querySelector(".sz").hidden = !p.sizes.length;
    f.size.innerHTML = p.sizes.map(s => opt(s, p.track_stock ? `${s} (${(p.stock || {})[s] ?? 0} left)` : s, f.size.value)).join("");
    f.querySelector("[data-total]").textContent = `Total ${money(p.price * (Number(f.qty.value) || 1))}`; };
  f.p.onchange = sync; f.qty.oninput = sync; sync();
}

// ---------- settings: locations, instructors, trial follow-ups, online payments ----------
const TRIAL_TEXT1 = "Hi {first},\n\nThanks for coming to try a class at {school}! We hope {who} enjoyed it.\n\nIf you have any questions about classes, times or prices, just reply to this email.\n\n{school}";
const TRIAL_TEXT2 = "Hi {first},\n\nWe'd love to have {who} keep training with us at {school}. You can join online in a couple of minutes:\n{signup}\n\nAny questions, just reply to this email.\n\n{school}";
function settings14(grp, sub, school) {
  const t = school.trial_followup || {};
  return [
    grp("payonline", "💳", "Online payments", "Parents pay by card or direct debit, and autopay", `<div id="payonline-box"><p class="muted">Loading…</p></div>`),
    grp("trials", "📨", "Free trial follow-ups", "Automatic emails after someone tries a class", sub("f-trials", "", `
      ${desc("The day after a free trial, we email a thank-you. A few days later, a \"ready to join?\" email with your sign-up link. Both stop once you mark the enquiry Joined or Lost.")}
      <label class="inline-check"><input type="checkbox" name="on" ${t.on ? "checked" : ""}>Send follow-up emails after free trials</label>
      <label>Days between the two emails<input type="number" name="days" min="1" max="30" value="${esc(t.days ?? 3)}"></label>
      <label>First email: subject<input name="subject1" maxlength="150" value="${esc(t.subject1 || "")}" placeholder="Thanks for trying {school}!"></label>
      <label>First email<textarea name="text1" rows="6" placeholder="${esc(TRIAL_TEXT1)}">${esc(t.text1 || "")}</textarea></label>
      <label>Second email: subject<input name="subject2" maxlength="150" value="${esc(t.subject2 || "")}" placeholder="Ready to join {school}?"></label>
      <label>Second email<textarea name="text2" rows="6" placeholder="${esc(TRIAL_TEXT2)}">${esc(t.text2 || "")}</textarea></label>
      <p class="note">Leave a box empty to use the wording shown in grey. You can use {first} (their first name), {who} (the child's name, or "you"), {school} and {signup} (your sign-up link).</p>`)),
    grp("locations", "📍", "Locations", "More than one hall or dojo", `<div id="loc-box"><p class="muted">Loading…</p></div>`),
    grp("instructors", "🧑‍🏫", "Instructors and pay", "Who teaches each class, and their rate", `<div id="ins-box"><p class="muted">Loading…</p></div>`)];
}
async function bindSettings14({ track, schoolSave }) {
  track(document.getElementById("f-trials"), "Free trial follow-ups", schoolSave(f => ({ trial_followup: { on: f.on.checked, days: Math.max(1, Math.min(30, Number(f.days.value) || 3)),
    subject1: f.subject1.value.trim(), text1: f.text1.value.trim(), subject2: f.subject2.value.trim(), text2: f.text2.value.trim() } })));
  const pg = document.getElementById("set-payonline");
  if (pg) { const go = () => bindPayOnline(document.getElementById("payonline-box")); if (pg.open) go(); else pg.addEventListener("toggle", () => { if (pg.open) go(); }, { once: true }); }
  await loadClassExtras();
  // A simple list editor for locations and instructors.
  const editor = (boxId, table, intro, fields, label) => {
    const box = document.getElementById(boxId); if (!box) return;
    const draw = () => {
      const rows = table === "locations" ? kc14.locs : kc14.ins;
      box.innerHTML = `${desc(intro)}<div class="list">${rows.map(r => `<form class="ed-row" data-id="${r.id}">${fields(r)}<span class="actions" style="margin:0"><button class="btn ghost small" type="submit">Save</button><button type="button" class="btn ghost small" data-rm>Remove</button></span></form>`).join("")
        || `<p class="muted">None yet.</p>`}</div>${table === "locations" && locUse?.location_limit && rows.length >= locUse.location_limit
          ? `<p class="note">Your ${esc(planOf(locUse.plan)?.name || "")} plan covers ${locUse.location_limit} location${locUse.location_limit === 1 ? "" : "s"}. <a href="#/settings/subscription">See plans</a> to add more.</p>`
          : `<form class="ed-row" data-new>${fields({})}<button class="btn small" type="submit">${label}</button></form>`}`;
    };
    const rec = f => table === "locations" ? { name: f.name.value.trim(), address: nullIfEmpty(f.address.value.trim()) }
      : { name: f.name.value.trim(), rate: f.rate.value === "" ? null : Number(f.rate.value), rate_type: f.rate_type.value };
    box.addEventListener("submit", guard(async e => {
      e.preventDefault(); const f = e.target; if (!f.reportValidity()) return;
      if (f.dataset.new !== undefined) await q(sb.from(table).insert(rec(f))); else await q(sb.from(table).update(rec(f)).eq("id", f.dataset.id));
      toast("Saved"); await loadClassExtras(); draw();
    }));
    box.addEventListener("click", guard(async e => {
      const rm = e.target.closest("[data-rm]"); if (!rm) return;
      if (!confirm("Remove this? Classes using it keep working.")) return;
      await q(sb.from(table).update({ active: false }).eq("id", rm.closest("[data-id]").dataset.id)); await loadClassExtras(); draw();
    }));
    draw();
  };
  const locUse = await loadUsage();
  editor("loc-box", "locations", "Teach in more than one place? Add each one, then choose the location on each class. Parents can filter the timetable by location.",
    r => `<input name="name" required maxlength="80" value="${esc(r.name || "")}" placeholder="e.g. Coffs Harbour PCYC" aria-label="Location name"><input name="address" maxlength="200" value="${esc(r.address || "")}" placeholder="Address (optional)" aria-label="Address">`, "Add location");
  editor("ins-box", "instructors", "Add your instructors and what you pay them, then choose who teaches each class (Training › Classes). Change it for one date when someone covers. Reports › Instructor hours adds it all up.",
    r => `<input name="name" required maxlength="80" value="${esc(r.name || "")}" placeholder="e.g. ${egInstructor()}" aria-label="Instructor name"><input name="rate" type="number" min="0" step="0.01" value="${esc(r.rate ?? "")}" placeholder="Rate $ (optional)" aria-label="Rate">
      <select name="rate_type" aria-label="Paid">${opt("class", "per class", r.rate_type || "class")}${opt("hour", "per hour", r.rate_type)}</select>`, "Add instructor");
}

// ---------- reports: instructor hours, trial conversion ----------
async function instructorHoursCard(box) {
  if (!box) return;
  const m0 = todayIso().slice(0, 8) + "01";
  box.innerHTML = `<h2>Instructor hours and pay</h2>${desc("Worked out from the classes that had attendance, and who taught them (including covers).")}
    <form class="grid2" id="ih-f"><label>From<input type="date" name="from" value="${m0}"></label><label>To<input type="date" name="to" value="${todayIso()}"></label></form>
    <div class="actions"><button type="button" class="btn small" id="ih-go">Show</button><button type="button" class="btn ghost small" id="ih-csv">Download spreadsheet</button></div><div id="ih-out"></div>`;
  const f = box.querySelector("#ih-f"); let rows = [];
  const run = guard(async () => {
    rows = await q(sb.rpc("instructor_report", { p_from: f.from.value, p_to: f.to.value }));
    box.querySelector("#ih-out").innerHTML = rows.length ? `<table class="tbl"><thead><tr><th>Instructor</th><th>Classes</th><th>Hours</th><th>Pay</th></tr></thead><tbody>${rows.map(r =>
      `<tr><td>${esc(r.name)}${r.rate != null ? `<small class="muted"> ${money(r.rate)} per ${r.rate_type === "hour" ? "hour" : "class"}</small>` : ""}</td><td>${r.classes}</td><td>${fmtHours(r.minutes)}</td><td>${r.pay != null ? money(r.pay) : "–"}</td></tr>`).join("")}</tbody></table>
      ${rows.some(r => !r.instructor_id) ? `<p class="note">"No instructor set": choose an instructor on those classes (Training › Classes).</p>` : ""}` : `<p class="muted">No classes with attendance in those dates.</p>`;
  });
  box.querySelector("#ih-go").onclick = run;
  box.querySelector("#ih-csv").onclick = guard(async () => { if (!rows.length) await run();
    download(`Instructor hours ${f.from.value} to ${f.to.value}.csv`, ["Instructor", "Date", "Class", "Minutes", "Cover", "Rate", "Paid per"],
      rows.flatMap(r => (r.sessions || []).map(s => ({ Instructor: r.name, Date: s.date, Class: s.class, Minutes: s.minutes, Cover: s.cover ? "Yes" : "", Rate: r.rate ?? "", "Paid per": r.rate_type || "" })))); });
  run();
}
function trialFunnelHtml(leads) {
  const since = addDays(todayIso(), -365), L = leads.filter(l => String(l.created_at).slice(0, 10) >= since);
  if (!L.length) return "";
  const trialled = L.filter(l => ["trialled", "joined"].includes(l.status) || (l.trial_date && l.trial_date < todayIso() && l.status !== "new")).length;
  const booked = L.filter(l => l.trial_date || ["booked", "trialled", "joined"].includes(l.status)).length, joined = L.filter(l => l.status === "joined");
  const days = joined.filter(l => l.joined_at).map(l => (new Date(l.joined_at) - new Date(l.created_at)) / 864e5);
  const pct = (a, b) => b ? Math.round(a / b * 100) + "%" : "–";
  const steps = [["Enquiries", L.length], ["Trial booked", booked], ["Came to a trial", trialled], ["Joined", joined.length]];
  const src = [...L.reduce((m, l) => { const k = l.source || "Not recorded", x = m.get(k) || { n: 0, j: 0 }; x.n++; if (l.status === "joined") x.j++; return m.set(k, x); }, new Map())].sort((a, b) => b[1].n - a[1].n);
  return `<details class="card funnel"><summary><b>Trial to member</b> · last 12 months: ${pct(joined.length, L.length)} joined</summary>
    <div class="fun">${steps.map(([l, n], i) => `<div class="fun-step"><span class="fun-bar" style="width:${Math.max(4, Math.round(n / L.length * 100))}%"></span><span>${esc(l)} <b>${n}</b>${i ? ` <small class="muted">${pct(n, steps[i - 1][1])} of the step before</small>` : ""}</span></div>`).join("")}</div>
    ${days.length ? `<p class="stat">On average people join <b>${Math.round(days.reduce((a, b) => a + b, 0) / days.length)}</b> days after first getting in touch.</p>` : ""}
    <p class="flabel">Where they came from</p>${src.map(([k, x]) => `<div class="hist"><span>${esc(k)}</span><span>${x.n} enquir${x.n === 1 ? "y" : "ies"} · ${x.j} joined (${pct(x.j, x.n)})</span></div>`).join("")}
    <p class="note">${ctx.school.trial_followup?.on ? "✓ Follow-up emails are on." : `Turn on automatic follow-up emails in <a href="#/settings/trials">Settings › Free trial follow-ups</a>.`}</p></details>`;
}

// Buttons on the student page.
document.addEventListener("click", e => {
  const a = e.target.closest("[data-awards14]"), b = e.target.closest("[data-sell14]");
  if (a) guard(async () => { const s = await q(sb.from("students").select("id,first_name,last_name").eq("id", a.dataset.awards14).maybeSingle()); if (s) await awardListSheet(s); })();
  if (b) guard(() => sellSheet(null, { student: b.dataset.sell14 }))();
});


/* =====================================================================
   Build 18: club types, saved certificate designs, giving parents access in bulk,
   safer uploads and sign-out.
   ===================================================================== */

// ---------- safer uploads: progress, cancel, and clear size limits ----------
// Uploads straight to storage with a progress bar (big videos on phones can take a while).
async function putFileProgress(id, file, onProgress, signal) {
  const r = await filesFn({ action: "upload", file_id: id });
  if (r.error) throw new Error(r.error);
  const url = `${cfg.SUPABASE_URL}/storage/v1/object/upload/sign/dojo-files/${r.path.split("/").map(encodeURIComponent).join("/")}?token=${encodeURIComponent(r.token)}`;
  await new Promise((ok, fail) => {
    const x = new XMLHttpRequest();
    x.open("PUT", url);
    x.setRequestHeader("apikey", cfg.SUPABASE_ANON_KEY);
    x.setRequestHeader("x-upsert", "false");
    x.upload.onprogress = e => { if (e.lengthComputable) onProgress?.(e.loaded / e.total); };
    x.onload = () => {
      if (x.status >= 200 && x.status < 300) return ok();
      let msg = ""; try { msg = JSON.parse(x.responseText).message || ""; } catch { msg = x.responseText || ""; }
      fail(new Error(x.status === 413 || /exceeded|too large|maximum allowed size/i.test(msg)
        ? `${file.name} (${fmtSize(file.size)}) is bigger than the dojo's storage allows. Record a shorter clip, or at 1080p instead of 4K.`
        : msg || `Upload failed (${x.status})`));
    };
    x.onerror = () => fail(new Error("The upload was interrupted. Check your connection and try again."));
    x.ontimeout = () => fail(new Error("The upload took too long. Try a shorter clip, or a stronger connection."));
    x.timeout = 20 * 60 * 1000;
    signal?.addEventListener("abort", () => { x.abort(); fail(new Error("Upload cancelled")); });
    const fd = new FormData(); fd.append("cacheControl", "3600"); fd.append("", file);
    x.send(fd);
  });
  const d = await filesFn({ action: "done", file_id: id });
  if (d.error) throw new Error(d.error);
}
// How long a video is, without uploading it.
const videoSeconds = file => new Promise(res => {
  const v = document.createElement("video"), u = URL.createObjectURL(file);
  const done = n => { URL.revokeObjectURL(u); res(n); };
  v.preload = "metadata"; v.onloadedmetadata = () => done(v.duration || 0); v.onerror = () => done(0); v.src = u;
  setTimeout(() => done(0), 4000);
});
// Sign out even if the network is stuck (an upload that never finished, for example).
async function signOutNow() {
  const waiting = await OFF.count().then(() => OFF.waiting()).catch(() => 0);
  if (waiting && !confirm(`${waiting} change${waiting > 1 ? "s" : ""} you made offline ${waiting > 1 ? "haven't" : "hasn't"} been saved yet. ${navigator.onLine ? "Wait a moment for them to send, or sign" : "Sign"} out anyway? They'll send next time you sign in on this device.`)) return;
  await OFF.clearCache();   // saved pages stay on the device only while you're signed in
  try { await Promise.race([sb.auth.signOut(), new Promise(r => setTimeout(r, 4000))]); } catch { /* ignore */ }
  try { Object.keys(localStorage).filter(k => /^sb-.*-auth-token/.test(k)).forEach(k => localStorage.removeItem(k)); } catch { /* ignore */ }
  location.hash = "#/home"; location.reload();
}

// ---------- give parents access to many students at once ----------
async function bulkParentAccess(list) {
  const famIds = [...new Set(list.map(s => s.family_id).filter(Boolean))];
  const [fams, existing] = await Promise.all([
    famIds.length ? q(sb.from("families").select("id,name,payer_email,payer_phone").in("id", famIds)) : [],
    q(sb.from("guardians").select("email,phone,family_id,student_id"))]);
  const F = new Map(fams.map(f => [f.id, f])), plan = [], seen = new Set();
  for (const s of list) {
    const fam = s.family_id ? F.get(s.family_id) : null;
    const rawEmail = String((fam ? fam.payer_email : null) || s.email || "").trim().toLowerCase();
    const email = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(rawEmail) ? rawEmail : null;
    const phone = null;
    const key = fam ? "f" + fam.id : "s" + s.id;
    if (seen.has(key)) continue; seen.add(key);
    const has = existing.some(g => (fam ? g.family_id === fam.id : g.student_id === s.id) && ((email && g.email === email) || (phone && g.phone === phone)));
    plan.push({ s, fam, email, phone, status: !email && !phone ? "none" : has ? "has" : "add" });
  }
  const add = plan.filter(p => p.status === "add");
  const f = sheet("Give parents access", `<p class="note" style="margin-top:0">Each parent can then sign in on the members page with a code sent to their email (no password). Families share one login.</p>
    <div class="list ba-list">${plan.map(p => `<div class="row"><span>${esc(p.fam ? p.fam.name : fullName(p.s))}<span class="sub">${p.status === "none" ? "⚠️ No parent email on file. Add one on their page first."
      : p.status === "has" ? `Already has access (${esc(p.email || showPhone(p.phone))})` : `Will add ${esc(p.email || showPhone(p.phone))}`}</span></span></div>`).join("")}</div>
    ${add.length ? `<label class="inline-check"><input type="checkbox" name="tell">Email them the sign-in steps now</label>` : ""}`, async f => {
    if (!add.length) return;
    let n = 0;
    for (const p of add) {
      const { error } = await sb.from("guardians").insert({ email: p.email, phone: p.email ? null : p.phone, family_id: p.fam?.id || null, student_id: p.fam ? null : p.s.id });
      if (!error) n++;
    }
    if (f.tell?.checked) {
      const ids = add.filter(p => p.email).map(p => p.s.id);
      if (ids.length) reportSend(await sendMessage(ids, `Your ${ctx.school.name} members page`,
        `Hi {first},\n\nYou can now see {student}'s progress, attendance, timetable and invoices online.\n\n1. Open ${appUrl()}\n2. Tap "Parents" and enter this email address\n3. We'll email you a code to sign in. No password needed.\n\n${ctx.school.name}`));
    } else toast(`Access added for ${n} ${n === 1 ? "family" : "families"}`);
  }, add.length ? `Give access to ${add.length}` : "Close");
  if (!add.length) f.querySelector("[type=submit]").textContent = "Close";
}

// ---------- saved certificate designs ----------
let certDesignsCache = null;
async function listCertDesigns(force) {
  if (certDesignsCache && !force) return certDesignsCache;
  const { data, error } = await sb.from("cert_designs").select("id,name,is_default,updated_at").order("is_default", { ascending: false }).order("name");
  certDesignsCache = error ? null : (data || []);
  return certDesignsCache;
}
// A design by id (or the default one). Falls back to the older single design.
async function loadCertTemplate(id) {
  const list = await listCertDesigns();
  if (list) {
    const pick = id ? list.find(d => d.id === id) : list.find(d => d.is_default) || list[0];
    if (pick) {
      const { data } = await sb.from("cert_designs").select("id,name,layout,image,is_default").eq("id", pick.id).maybeSingle();
      if (data) return { id: data.id, name: data.name, layout: certLayout(data.layout), image: data.image || "", list };
    }
    return { id: null, name: "Standard design", layout: certLayout(null), image: "", list };
  }
  const { data } = await sb.from("certificate_templates").select("layout,image").maybeSingle();
  return { id: null, name: "My design", layout: certLayout(data?.layout), image: data?.image || "", list: null };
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

// Joining a club. Email first (with a code, so it's really theirs and they can sign in to the app later), then the details,
// then the club's onboarding forms. Staff signed in on their own device skip the email step (signing someone up at the desk).
function viewSignup(schoolId, inviteId) {
  return publicPage(schoolId, async (box, school) => {
    const { data: { session } } = await sb.auth.getSession();
    const me = session?.user || null;
    const staffHere = me ? !!(await sb.from("staff").select("school_id").eq("user_id", me.id).maybeSingle()).data : false;
    const invite = inviteId && /^[0-9a-f-]{36}$/i.test(inviteId) ? (await sb.rpc("onboard_invite", { p_school: schoolId, p_id: inviteId })).data : null;
    const myEmail = me && !staffHere ? String(me.email || "").toLowerCase() : "";
    if (!me) return signupEmailStep(box, school, invite);
    if (inviteId === "done" && !staffHere) { ctx = null; return signupDone(box, school, schoolId); }
    const plans = school.plans || [];
    const personRow = n => `<div class="person card" data-n="${n}"><div class="grid2"><label>First name<input name="first_name" required maxlength="60"></label>
      <label>Last name<input name="last_name" maxlength="60"></label></div>
      <div class="grid2"><label>Date of birth<input type="date" name="dob" max="${todayIso()}"></label>${n ? `<div style="align-self:end;margin-bottom:12px"><button type="button" class="btn ghost small rm-person">Remove</button></div>` : ""}</div>
      <details class="hdetails" open><summary>Health questions for this person</summary>${healthBlockHtml("sp" + n)}</details></div>`;
    box.innerHTML = `<h1>Join ${esc(school.name)}</h1>${myEmail ? `<p class="ob-step">Step 2: your details</p>` : ""}<p class="muted" style="margin-bottom:18px">Takes about 3 minutes. Parents: you can sign up all your children at once.</p>
      <form id="jf" novalidate>
        <h3>Who's training?</h3>
        <label><input type="checkbox" name="self">I'm an adult signing up myself only</label>
        <div id="people">${personRow(0)}</div>
        <button type="button" class="btn ghost small" id="add-person">+ Add another person</button>
        <h3 id="payer-h">Parent or guardian</h3>
        <label>Full name<input name="payer_name" required maxlength="100" autocomplete="name" value="${esc(invite?.name || "")}"></label>
        <div class="grid2"><label>Email<input type="email" name="email" required maxlength="200" autocomplete="email" value="${esc(myEmail || invite?.email || "")}" ${myEmail ? "readonly" : ""}>
          ${myEmail ? `<span class="sub muted">You'll use this to sign in to the app. <button type="button" class="linkbtn" id="not-me">Use a different email</button></span>` : ""}</label>
        <label>Mobile<input type="tel" name="phone" maxlength="40" autocomplete="tel"></label></div>
        <h3>Emergency contact</h3>
        <div class="grid2"><label>Name<input name="emergency_name" maxlength="100"></label><label>Phone<input type="tel" name="emergency_phone" maxlength="40"></label></div>
        ${plans.length ? `<label>Membership plan<select name="plan_id">${opt("", "Not sure yet")}${plans.map(p => opt(p.id, planLabel(p))).join("")}</select></label>` : ""}
        <h3>Waiver</h3>
        <div class="waiver">${esc(school.waiver_text)}</div>
        <p class="note">Sign with your finger or mouse</p>
        <canvas id="sig" class="sigpad" aria-label="Signature box"></canvas>
        <button type="button" class="btn ghost small" id="sig-clear">Clear signature</button>
        <label style="margin-top:12px">Type your full name<input name="signed_name" required maxlength="100"></label>
        <label><input type="checkbox" name="agree">I have read and agree to the waiver above</label>
        ${consentBox(school.name, "")}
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
    const nm = document.getElementById("not-me"); if (nm) nm.onclick = async () => { await sb.auth.signOut(); ctx = null; route(); };
    document.getElementById("add-person").onclick = () => {
      if (people.children.length >= 6) return;
      people.insertAdjacentHTML("beforeend", personRow(n++));
    };
    people.onclick = e => { const b = e.target.closest(".rm-person"); if (b) b.closest(".person").remove(); };
    document.getElementById("sig-clear").onclick = () => pad.clear();
    f.onsubmit = async e => {
      e.preventDefault();
      const rows = [...people.querySelectorAll(".person")].map(p => { const h = readHealthBlock(p);
        return { first_name: p.querySelector("[name=first_name]").value.trim(), last_name: p.querySelector("[name=last_name]").value.trim(), dob: p.querySelector("[name=dob]").value,
          health: h.checks, medical: h.other, meds: h.meds, _missing: h.missing }; });
      if (rows.some(r => !r.first_name)) return publicError(box, "Please enter a first name for everyone training.");
      const unanswered = rows.find(r => r._missing.length);
      if (unanswered) return publicError(box, `Health questions for ${unanswered.first_name}: please ${unanswered._missing[0]}.`);
      rows.forEach(r => delete r._missing);
      if (!f.payer_name.value.trim()) return publicError(box, "Please enter your full name.");
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.value.trim())) return publicError(box, "Please enter a valid email address.");
      if (!pad.has()) return publicError(box, "Please sign in the signature box.");
      if (!f.signed_name.value.trim()) return publicError(box, "Please type your full name under your signature.");
      if (!f.agree.checked) return publicError(box, "Please tick the box to agree to the waiver.");
      if (!f.consent.checked) return publicError(box, "Please tick the box to agree to your details being stored, or ask the dojo for a paper form.");
      const btn = f.querySelector("button[type=submit]"); btn.disabled = true; btn.textContent = "Sending…";
      const p = {
        people: rows, self: f.self.checked, payer_name: f.payer_name.value, email: f.email.value, phone: f.phone.value,
        emergency_name: f.emergency_name.value, emergency_phone: f.emergency_phone.value,
        plan_id: f.plan_id ? f.plan_id.value : "", signed_name: f.signed_name.value, agree: true, consent: true, signature: pad.data(), website: f.website.value
      };
      const { error } = await sb.rpc("submit_signup", { p_school: schoolId, p });
      if (error) { btn.disabled = false; btn.textContent = "Sign up"; return publicError(box, error.message); }
      window.scrollTo(0, 0);
      if (!myEmail) {   // staff signing someone up at the desk
        box.innerHTML = `<h1>Welcome to ${esc(school.name)}!</h1><p class="muted">Signed up. They can sign in to the app with ${esc(p.email.trim())}: tap Parents and enter that email.</p>
          <div class="actions"><a class="btn" href="#/signup/${esc(schoolId)}">Sign up someone else</a>${staffHere ? `<a class="btn ghost" href="#/home">Back to ${esc(APP)}</a>` : ""}</div>`;
        return;
      }
      ctx = null;
      history.replaceState(null, "", `#/signup/${schoolId}/done`);   // coming back here shows the forms, not the sign-up form again
      return signupDone(box, school, schoolId);
    };
  });
}

// Step 1 of joining: their email, and the code we email them. Signing in brings them back here for step 2.
function signupEmailStep(box, school, invite) {
  box.innerHTML = `<h1>Join ${esc(school.name)}</h1><p class="ob-step">Step 1: your email</p>
    <p class="muted">Parents: use your own email, then you can sign up all your children. You'll use it to sign in to the ${esc(school.name)} app, so there's no password to remember.</p>
    <form id="se"><label>Your email<input type="email" name="email" required maxlength="200" autocomplete="email" autocapitalize="off" value="${esc(invite?.email || "")}"></label>
      <p class="form-msg"></p><button class="btn" type="submit">Email me a code</button></form>
    <form id="sc" hidden><label>The code we emailed you<input name="code" required inputmode="numeric" autocomplete="one-time-code" maxlength="8" placeholder="6 digits"></label>
      <p class="note">It can take a minute. Check your spam folder too.</p><p class="form-msg"></p>
      <div class="actions"><button class="btn" type="submit">Next</button><button class="btn ghost" type="button" id="se-again">Use a different email</button></div></form>`;
  const se = document.getElementById("se"), sc = document.getElementById("sc");
  let email = "";
  se.onsubmit = async e => {
    e.preventDefault(); email = se.email.value.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return publicError(box, "Please enter a valid email address.");
    const b = se.querySelector("button"); b.disabled = true; b.textContent = "Sending…";
    let error; try { ({ error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: true } })); } catch (x) { error = x; }
    b.disabled = false; b.textContent = "Email me a code";
    if (error) return publicError(box, otpMessage(error, "send"));
    se.hidden = true; sc.hidden = false; sc.code.focus();
  };
  sc.onsubmit = async e => {
    e.preventDefault();
    const code = sc.code.value.replace(/\D/g, ""), m = sc.querySelector(".form-msg");
    if (code.length < 6) { m.textContent = "Type the code from the email."; return; }
    const b = sc.querySelector("button[type=submit]"); b.disabled = true; b.textContent = "Checking…";
    let error; try { ({ error } = await sb.auth.verifyOtp({ email, token: code, type: "email" })); } catch (x) { error = x; }
    b.disabled = false; b.textContent = "Next";
    if (error) { m.textContent = otpMessage(error, "verify"); return; }
    ctx = null; route();   // step 2
  };
  document.getElementById("se-again").onclick = () => { sc.hidden = true; se.hidden = false; sc.code.value = ""; se.email.focus(); };
}
// Joined: the club's onboarding forms to fill in now, form files to download, then into the app.
async function signupDone(box, school, schoolId) {
  box.innerHTML = `<h1>Welcome to ${esc(school.name)}! 🎉</h1><p class="muted">You're signed up. Getting your forms ready…</p>`;
  const { data } = await sb.rpc("onboard_start", { p_school: schoolId });
  sb.functions.invoke("send-email", { body: { welcome_school: schoolId } }).catch(() => { /* the welcome email is a bonus */ });
  const forms = (data?.forms || []).filter(x => !x.done), files = data?.files || [];
  const many = new Set(forms.map(x => x.student)).size > 1;
  box.innerHTML = `<h1>Welcome to ${esc(school.name)}! 🎉</h1>
    <p class="muted">You're signed up${forms.length || files.length ? ". Just a couple more things:" : ". See you on the mat!"}</p>
    ${forms.length ? `<p class="ob-step">Step 3: ${forms.length === 1 ? "one more form" : forms.length + " more forms"}</p><div class="card">${forms.map(x => `<div class="hist" style="align-items:center"><span>${esc(x.title)}${many ? `<span class="sub muted">for ${esc(x.student)}</span>` : ""}</span>
      <a class="btn small" href="#/form/${esc(x.token)}">Fill in</a></div>`).join("")}</div>` : ""}
    ${files.length ? `<div class="card"><h3 style="margin-top:0">Forms to print or fill in</h3>${files.map(f => `<div class="hist" style="align-items:center"><span>📄 ${esc(f.title)}</span>
      <button type="button" class="btn ghost small" data-obf="${esc(f.id)}">Download</button></div>`).join("")}
      <p class="note">Fill it in, then send a photo or scan in the app: <b>Me › Documents › Upload</b>. Or bring it to your first class.</p></div>` : ""}
    <div class="card ob-app"><h3 style="margin-top:0">Your ${esc(school.name)} app</h3>
      <p class="note" style="margin-top:0">See belt progress, attendance, the timetable, announcements and invoices, and message the ${["gym", "academy", "club"].includes(school.club_type) ? school.club_type : "dojo"}. ${forms.length ? "Any forms you don't finish now will be waiting there." : ""}</p>
      <p class="note">Next time: open <b>${esc(appUrl().replace(/^https?:\/\//, "").replace(/\/$/, ""))}</b>, tap <b>Parents</b> and enter your email. We'll email you a code. We've emailed you these steps too.</p>
      <p class="note">Tip: add it to your home screen so it opens like an app (iPhone: Share › Add to Home Screen. Android: ⋮ › Add to Home screen).</p>
      <a class="btn" href="#/p/home" id="ob-open">Open the app</a></div>`;
  document.getElementById("ob-open").onclick = () => { ctx = null; };
  setTimeout(() => maybeA2hs(true), 1500);
  box.addEventListener("click", e => { const b = e.target.closest("[data-obf]"); if (b) { const f = files.find(x => x.id === b.dataset.obf); if (f) openFile(f); } });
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

/* =====================================================================
   Build 20: classes that skip the school holidays or run between two dates,
   and events (special trainings, seminars, competitions, calendars) that
   parents can say they're interested in.
   ===================================================================== */

// ---------- school holidays (for "school terms only" classes) ----------
var kcHols = null, kcHolsState = null;
const inHols = (hols, d) => (hols || []).some(h => d >= h.starts && d <= h.ends);
async function ensureHols() {
  const st = ctx?.school?.state || "NSW";
  if (kcHols && kcHolsState === st) return kcHols;
  const { data } = await sb.from("school_holidays").select("starts,ends,name").eq("state", st).gte("ends", addDays(todayIso(), -400));
  kcHols = data || []; kcHolsState = st;
  return kcHols;
}

// ---------- events ----------
const EVENT_KINDS = [["training", "Special training", "🥋"], ["seminar", "Seminar", "🎓"], ["competition", "Competition", "🏆"], ["grading", "Grading", "🎖️"],
  ["camp", "Camp", "⛺"], ["social", "Social", "🎉"], ["other", "Other", "📌"], ["calendar", "Calendar or program (a file)", "🗓️"]];
const eventKind = k => EVENT_KINDS.find(x => x[0] === k) || EVENT_KINDS[6];
const eventWhen = e => {
  if (!e.starts_on) return "";
  const d = e.ends_on && e.ends_on !== e.starts_on ? `${shortDay(e.starts_on)} – ${shortDay(e.ends_on)}` : new Date(e.starts_on + "T00:00:00").toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long", year: e.starts_on.slice(0, 4) !== todayIso().slice(0, 4) ? "numeric" : undefined });
  return d + (e.start_time ? `, ${fmtTime(e.start_time)}${e.end_time ? " – " + fmtTime(e.end_time) : ""}` : "");
};
const eventPast = e => e.kind !== "calendar" && (e.ends_on || e.starts_on) < todayIso();
const safeLink = u => /^https?:\/\//i.test(u || "") ? u : "";
// The parts of an event both staff and parents see.
const eventBody = (e, files = []) => `${e.place ? `<p class="ev-line">📍 ${esc(e.place)}</p>` : ""}${e.cost ? `<p class="ev-line">💲 ${esc(e.cost)}</p>` : ""}
  ${e.details ? `<p class="ann-body">${esc(e.details)}</p>` : ""}${safeLink(e.link) ? `<p class="ev-line"><a href="${esc(e.link)}" target="_blank" rel="noopener">🔗 More information</a></p>` : ""}
  ${files.length ? mediaTiles(files) : ""}`;

// Training › Events: staff add events, upload calendars, and see who's interested.
async function viewEvents() {
  const v = loading();
  let events = [], files = [], interest = [], students = [], showPast = false;
  const load = async () => {
    [events, files, interest, students] = await Promise.all([
      q(sb.from("events").select("*").eq("active", true).order("starts_on", { ascending: true, nullsFirst: true })),
      q(sb.from("files").select("*").eq("kind", "event")),
      q(sb.from("event_interest").select("*").order("created_at")),
      studentsLite()]);
  };
  await load();
  const nameOf = id => { const s = students.find(x => x.id === id); return s ? `${s.first_name} ${s.last_name || ""}`.trim() : "A student"; };
  const card = e => {
    const fs = files.filter(f => f.event_id === e.id), ints = interest.filter(i => i.event_id === e.id), [, kl, ic] = eventKind(e.kind);
    return `<section class="card ev-card ${eventPast(e) ? "ev-past" : ""}"><p class="eyebrow">${ic} ${esc(e.kind === "calendar" ? "Calendar" : kl)}${eventWhen(e) ? " · " + esc(eventWhen(e)) : ""}</p>
      <h2>${esc(e.title)}</h2>${eventBody(e, fs)}
      ${e.kind !== "calendar" && e.interest ? `<details class="ev-int"><summary><b>${ints.length}</b> interested${e.interest_closes ? ` · closes ${esc(fmtDate(e.interest_closes))}` : ""}</summary>
        ${ints.length ? `<div class="list" style="margin-top:8px">${ints.map(i => `<a class="row" href="#/student/${i.student_id}"><span><strong>${esc(nameOf(i.student_id))}</strong>${i.note ? `<span class="sub">${esc(i.note)}</span>` : ""}<span class="sub muted">${esc(fmtDate(i.created_at))}</span></span></a>`).join("")}</div>
          <div class="actions"><button type="button" class="btn ghost small" data-ev-csv="${e.id}">Download the list</button></div>` : `<p class="muted">No one yet.</p>`}</details>` : ""}
      <div class="actions"><button type="button" class="btn ghost small" data-ev-edit="${e.id}">Edit</button><button type="button" class="btn ghost small" data-ev-post="${e.id}">📣 Post to socials</button></div></section>`;
  };
  const draw = () => {
    const cals = events.filter(e => e.kind === "calendar"), up = events.filter(e => e.kind !== "calendar" && !eventPast(e)), past = events.filter(e => eventPast(e)).reverse();
    v.innerHTML = `${trainNav("events")}
      <div class="hrow-wrap"><h1 style="margin:0">Events</h1><div class="actions" style="margin:0"><button type="button" class="btn small" id="ev-add">+ Add an event</button><button type="button" class="btn ghost small" id="ev-cal">Upload a calendar</button></div></div>
      ${desc("Special trainings, seminars, competitions, camps and gradings. Parents see them under Events on their members page and can say their child is interested. Already have a calendar for the year? Upload it as a file.")}
      ${cals.length ? `<h2>Calendars and programs</h2>${cals.map(card).join("")}` : ""}
      <h2>Coming up</h2>${up.map(card).join("") || `<p class="muted">Nothing coming up. Tap <b>+ Add an event</b>.</p>`}
      ${past.length ? `<button type="button" class="linkbtn" id="ev-past">${showPast ? "Hide" : "Show"} past events (${past.length})</button>${showPast ? past.map(card).join("") : ""}` : ""}`;
    fillStaffThumbs(v);
  };
  v.onclick = guard(async e => {
    if (e.target.closest("#ev-add")) return eventSheet(null, [], async () => { await load(); draw(); });
    if (e.target.closest("#ev-cal")) return eventSheet({ kind: "calendar" }, [], async () => { await load(); draw(); });
    if (e.target.closest("#ev-past")) { showPast = !showPast; return draw(); }
    const o = e.target.closest("[data-open]"); if (o) return openFile(files.find(f => f.id === o.dataset.open));
    const ed = e.target.closest("[data-ev-edit]"); if (ed) { const ev = events.find(x => x.id === ed.dataset.evEdit); return eventSheet(ev, files.filter(f => f.event_id === ev.id), async () => { await load(); draw(); }); }
    const po = e.target.closest("[data-ev-post]"); if (po) { const ev = events.find(x => x.id === po.dataset.evPost); return postEvent(ev); }
    const cv = e.target.closest("[data-ev-csv]"); if (cv) {
      const ev = events.find(x => x.id === cv.dataset.evCsv), rows = interest.filter(i => i.event_id === ev.id);
      download(`${safeName(ev.title)}-interested.csv`, ["Student", "Note", "Date"], rows.map(i => ({ Student: nameOf(i.student_id), Note: i.note || "", Date: (i.created_at || "").slice(0, 10) })));
    }
  });
  draw();
}
// Photos in event cards.
async function fillStaffThumbs(el) { try { await fillThumbs(el); } catch { /* ignore */ } }

function eventSheet(ev, evFiles, after) {
  const e = ev || {}, isNew = !e.id, cal = e.kind === "calendar";
  const f = sheet(isNew ? (cal ? "Upload a calendar" : "Add an event") : `Edit ${e.title}`, `
    <label>What kind<select name="kind">${EVENT_KINDS.map(([k, l]) => opt(k, l, e.kind || "training")).join("")}</select></label>
    <label>Title<input name="title" required maxlength="120" value="${esc(e.title || "")}" placeholder="${cal ? "e.g. 2027 Competition calendar" : "e.g. Weapons seminar with John Smith"}"></label>
    <div class="ev-dated"><div class="grid2"><label>Date<input type="date" name="starts_on" value="${esc(e.starts_on || "")}"></label><label>Last day (if more than one day)<input type="date" name="ends_on" value="${esc(e.ends_on && e.ends_on !== e.starts_on ? e.ends_on : "")}"></label></div>
      <div class="grid2"><label>Start time (optional)<input type="time" name="start_time" value="${esc((e.start_time || "").slice(0, 5))}"></label><label>Finish time (optional)<input type="time" name="end_time" value="${esc((e.end_time || "").slice(0, 5))}"></label></div>
      <div class="grid2"><label>Where (optional)<input name="place" maxlength="200" value="${esc(e.place || "")}" placeholder="e.g. PCYC, 12 Main St"></label><label>Cost (optional)<input name="cost" maxlength="60" value="${esc(e.cost || "")}" placeholder="e.g. $40, or Free"></label></div></div>
    <label>Details (optional)<textarea name="details" rows="4" maxlength="3000" placeholder="What to bring, who it's for, how to enter…">${esc(e.details || "")}</textarea></label>
    <label>Link (optional)<input name="link" inputmode="url" autocapitalize="off" maxlength="500" value="${esc(e.link || "")}" placeholder="https://… (an entry form, the organiser's page)"></label>
    ${evFiles.length ? `<div class="ev-files"><p class="flabel">Files</p>${evFiles.map(x => fileRow(x, `<span class="file-actions"><button type="button" class="btn ghost small" data-rmfile="${x.id}">Remove</button></span>`)).join("")}</div>` : ""}
    <label>${evFiles.length ? "Add more files" : "File (optional): a flyer, entry form or calendar"}<input type="file" name="files" multiple accept="${FILE_ACCEPT}"></label>
    <div class="ev-int-f"><label class="inline-check"><input type="checkbox" name="interest" ${e.interest === false ? "" : "checked"}>Parents can say they're interested</label>
      <label>Stop taking interest on (optional)<input type="date" name="interest_closes" value="${esc(e.interest_closes || "")}"></label></div>
    ${isNew ? `<label class="inline-check"><input type="checkbox" name="push" checked>Send parents a phone notification</label>` : ""}
    ${isNew ? "" : `<div class="actions"><button type="button" class="btn danger small" data-rm>Delete event</button></div>`}
    <p class="up-prog" hidden></p>`, async f => {
    const k = f.kind.value, isCal = k === "calendar";
    const r = { kind: k, title: f.title.value.trim(), details: nullIfEmpty(f.details.value.trim()), link: nullIfEmpty(f.link.value.trim()),
      starts_on: isCal ? nullIfEmpty(f.starts_on.value) : f.starts_on.value || null, ends_on: nullIfEmpty(f.ends_on.value),
      start_time: nullIfEmpty(f.start_time.value), end_time: nullIfEmpty(f.end_time.value), place: nullIfEmpty(f.place.value.trim()), cost: nullIfEmpty(f.cost.value.trim()),
      interest: !isCal && f.interest.checked, interest_closes: isCal ? null : nullIfEmpty(f.interest_closes.value) };
    if (!isCal && !r.starts_on) throw new Error("Choose the date");
    if (r.ends_on && r.starts_on && r.ends_on < r.starts_on) throw new Error("The last day must be after the first day");
    if (r.ends_on === r.starts_on) r.ends_on = null;
    if (r.start_time && r.end_time && r.end_time <= r.start_time) throw new Error("Finish time must be after the start time");
    if (r.link && !/^https?:\/\//i.test(r.link)) r.link = "https://" + r.link;
    if (r.link && !/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(r.link)) throw new Error("That link doesn't look right. Copy it from the web page's address bar.");
    const list = [...(f.files.files || [])];
    if (isCal && isNew && !list.length && !r.link) throw new Error("Choose the calendar file, or add a link to it");
    for (const x of list) { const big = tooBig(x); if (big) throw new Error(big); }
    let id = e.id;
    if (isNew) id = (await q(sb.from("events").insert(r).select("id").single())).id;
    else await q(sb.from("events").update(r).eq("id", id));
    const prog = f.querySelector(".up-prog");
    for (let i = 0; i < list.length; i++) {
      prog.hidden = false; prog.textContent = `Uploading ${list[i].name}${list.length > 1 ? ` (${i + 1} of ${list.length})` : ""}…`;
      await staffUpload(list[i], { kind: "event", event_id: id, category: "Events", title: list.length === 1 && isCal ? r.title : undefined });
    }
    if (isNew && f.push?.checked) pushParents(null, "announcements", `${eventKind(k)[2]} ${r.title}`, isCal ? "A new calendar is on the members page" : eventWhen(r) || "New event", "#/p/events");
    toast(isNew ? (isCal ? "Calendar added" : "Event added") : "Saved"); await after?.();
  }, isNew ? (cal ? "Upload" : "Add event") : "Save");
  const sync = () => { const isCal = f.kind.value === "calendar";
    f.querySelector(".ev-int-f").hidden = isCal; f.starts_on.required = !isCal;
    f.querySelector(".ev-dated label").firstChild.textContent = isCal ? "Date (optional)" : "Date"; };
  f.kind.addEventListener("change", sync); sync();
  f.addEventListener("click", guard(async x => {
    const rf = x.target.closest("[data-rmfile]");
    if (rf) { if (!confirm("Remove this file?")) return; const r = await filesFn({ action: "delete", file_id: rf.dataset.rmfile }); if (r.error) throw new Error(r.error); rf.closest(".filerow").remove(); toast("File removed"); await after?.(); return; }
    const o = x.target.closest("[data-open]"); if (o) { x.preventDefault(); openFile(evFiles.find(y => y.id === o.dataset.open)); return; }
    if (x.target.closest("[data-rm]")) {
      if (!confirm(`Delete ${e.title}? Parents won't see it any more.`)) return;
      for (const y of evFiles) await filesFn({ action: "delete", file_id: y.id });
      await q(sb.from("events").delete().eq("id", e.id)); f.closest(".sheet-wrap").remove(); toast("Event deleted"); await after?.();
    }
  }));
}
function postEvent(e) {
  const [, kl, ic] = eventKind(e.kind);
  socialSheet({ title: `Post ${e.title}`, file: e.title,
    text: `${ic} ${e.title}${e.kind !== "calendar" ? ` (${kl})` : ""}${eventWhen(e) ? `\n📅 ${eventWhen(e)}` : ""}${e.place ? `\n📍 ${e.place}` : ""}${e.cost ? `\n💲 ${e.cost}` : ""}${e.details ? `\n\n${e.details}` : ""}${safeLink(e.link) ? `\n\n${e.link}` : ""}`,
    image: () => textCardImage(e.title, [eventWhen(e), e.place || ""].filter(Boolean)) });
}

// ---------- members page › Events ----------
async function loadParentEvents() {
  const { data, error } = await sb.rpc("guardian_events");
  return error ? [] : (data || []);
}
async function pEvents(main, data, { schools }) {
  main.innerHTML = `<p class="muted">Loading…</p>`;
  let events = [], files = [];
  const load = async () => { [events, files] = await Promise.all([loadParentEvents(), loadParentFiles(true)]); };
  await load();
  const draw = () => {
    const cals = events.filter(e => e.kind === "calendar"), up = events.filter(e => e.kind !== "calendar");
    const card = e => { const [, kl, ic] = eventKind(e.kind), fs = files.filter(f => f.event_id === e.id), kids = e.kids || [];
      const mine = id => (e.mine || []).find(m => m.student_id === id);
      return `<section class="card ev-card" id="ev-${e.id}"><p class="eyebrow">${ic} ${esc(e.kind === "calendar" ? "Calendar" : kl)}${schools.length > 1 ? " · " + esc(e.school) : ""}</p>
        <h2>${esc(e.title)}</h2>${eventWhen(e) ? `<p class="ev-when">📅 ${esc(eventWhen(e))}</p>` : ""}${eventBody(e, fs)}
        ${e.interest ? `<div class="ev-eoi">${kids.map(k => mine(k.id)
          ? `<p class="tt-mine">✓ ${esc(k.first_name)} is interested${mine(k.id).note ? `: <i>${esc(mine(k.id).note)}</i>` : ""} <button type="button" class="linkbtn" data-eoi="${e.id}|${k.id}|off">Not any more</button></p>`
          : `<form class="ev-eoi-f" data-eoi-f="${e.id}|${k.id}"><input name="note" maxlength="300" placeholder="Note for the ${clubWord()} (optional)" aria-label="Note for ${esc(k.first_name)}"><button class="btn small" type="submit">${kids.length > 1 ? `${esc(k.first_name)} is interested` : "I'm interested"}</button></form>`).join("")}
          <p class="note">This isn't an entry or a booking. It lets the ${clubWord()} know, and they'll be in touch.${e.interest_closes ? ` Closes ${esc(fmtDate(e.interest_closes))}.` : ""}</p></div>` : ""}</section>`; };
    main.innerHTML = `<a class="link backlink" href="${location.hash.startsWith("#/members") ? "#/members/home" : "#/p/home"}">‹ Home</a><h1 class="ptitle">Events</h1>
      ${cals.length ? `<h2>Calendars</h2>${cals.map(card).join("")}` : ""}
      ${up.length ? `${cals.length ? "<h2>Coming up</h2>" : ""}${up.map(card).join("")}` : `<p class="muted">No events coming up. The ${clubWord()} will add special trainings, seminars and competitions here.</p>`}`;
    fillThumbs(main);
  };
  main.onclick = guard(async x => {
    const o = x.target.closest("[data-open]"); if (o) { x.preventDefault(); return openFile(files.find(f => f.id === o.dataset.open)); }
    const b = x.target.closest("[data-eoi]"); if (!b) return;
    const [eid, sid] = b.dataset.eoi.split("|");
    await q(sb.rpc("guardian_event_interest", { p_event: eid, p_student: sid, p_on: false, p_note: null }));
    toast("Done"); await load(); draw();
  });
  main.onsubmit = guard(async x => {
    const f = x.target.closest("[data-eoi-f]"); if (!f) return; x.preventDefault();
    const [eid, sid] = f.dataset.eoiF.split("|"), ev = events.find(y => y.id === eid), k = (ev?.kids || []).find(y => y.id === sid);
    const r = await q(sb.rpc("guardian_event_interest", { p_event: eid, p_student: sid, p_on: true, p_note: f.note.value.trim() || null }));
    pushStaff(r.school_id, "general", `${k?.first_name || "A student"} is interested in ${r.title}`, f.note.value.trim().slice(0, 140) || "Tap to see who's interested", "#/events");
    toast(`Thanks! The ${clubWord()} knows ${k?.first_name || "you"} ${k ? "is" : "are"} interested.`); await load(); draw();
  });
  draw();
}

/* =====================================================================
   Build 21: organisations. A head club links other clubs (or its own
   branches), lists every club and location, and posts announcements to
   all of them.
   ===================================================================== */
const ORG_AUD = [["everyone", "Everyone (parents and staff)"], ["parents", "Parents only"], ["staff", "Staff only (owners and instructors)"]];
const orgAudLabel = a => ({ everyone: "Everyone", parents: "Parents", staff: "Staff" }[a] || "Everyone");
const orgAnnCard = (a, del) => `<div class="ann org-ann"><div class="inv-top"><strong>${esc(a.title)}</strong>${del ? `<span><button type="button" class="btn ghost small" data-org-del="${a.id}">Delete</button></span>` : ""}</div>
  ${a.body ? `<p class="ann-body">${esc(a.body)}</p>` : ""}<p class="note">${esc(fmtDate(a.created_at))} · for ${esc(orgAudLabel(a.audience))}${a.expires_on ? ` · until ${esc(fmtDate(a.expires_on))}` : ""}</p></div>`;

async function viewOrg() {
  shell("settings"); const v = document.getElementById("view"); v.innerHTML = `<p class="muted">Loading…</p>`;
  const owner = isOwner();
  let stdState = null;
  const draw = async () => {
    const org = await q(sb.rpc("org_overview"));
    if (!org) {
      v.innerHTML = `<a class="link backlink" href="#/settings/org">‹ Settings</a><h1>Organisation</h1>
        ${desc(`Link clubs under one head ${clubWord()}: branches of your own, or affiliated clubs. The head ${clubWord()} sees every club and location, and can post announcements to all of them at once.`)}
        ${owner ? `<section class="card"><h2>Start an organisation</h2><p class="note">You'll be the head ${clubWord()}. You'll get a code to give the other clubs.</p>
            <form id="org-new" class="bar"><input name="name" required maxlength="80" placeholder="e.g. Kyokushin Karate NSW" aria-label="Organisation name" style="margin-top:0"><button class="btn small" type="submit">Start</button></form></section>
          <section class="card"><h2>Join an organisation</h2><p class="note">Ask the head ${clubWord()} for their code. They'll see your ${clubWord()}'s name and locations, and their announcements will reach your staff and parents. They can't see your students or money.</p>
            <form id="org-join" class="bar"><input name="code" required maxlength="12" placeholder="e.g. ABCD-2345" aria-label="Join code" autocapitalize="characters" style="margin-top:0"><button class="btn small" type="submit">Join</button></form></section>`
          : `<p class="muted">Your ${clubWord()} isn't part of an organisation. The owner can set one up here.</p>`}`;
      return;
    }
    const [anns, stds, myPlans, myCerts, sessions] = await Promise.all([
      q(sb.from("org_announcements").select("*").order("created_at", { ascending: false }).limit(50)),
      sb.from("org_standards").select("id,kind,name,note,source_id,created_at,updated_at").order("kind").order("name").then(r => r.data || []),
      sb.from("plans").select("id,name,org_standard_id,org_copied_at").eq("active", true).then(r => r.data || []),
      sb.from("cert_designs").select("id,name,org_standard_id,org_copied_at").then(r => r.data || []),
      sb.from("org_sessions").select("*").gte("on_date", addDays(todayIso(), -120)).order("on_date").order("start_time").then(r => r.data || [])]);
    sb.rpc("org_sync_my_sessions").then(() => null, () => null);
    stdState = { org, stds, myPlans, myCerts, sessions };
    const live = anns.filter(a => !a.expires_on || a.expires_on >= todayIso()), old = anns.filter(a => a.expires_on && a.expires_on < todayIso());
    const others = org.clubs.filter(c => !c.is_head).length;
    v.innerHTML = `<a class="link backlink" href="#/settings/org">‹ Settings</a><h1>${esc(org.name)}</h1>
      <p class="muted">${org.is_head ? `Your ${clubWord()} is the head ${clubWord()}.` : `Head ${clubWord()}: ${esc(org.head)}`} · ${org.clubs.length} club${org.clubs.length === 1 ? "" : "s"}</p>
      <section class="card"><h2>Announcements</h2>
        ${org.is_head ? desc(`Goes to the members page of every club in ${org.name}${others ? "" : " (once other clubs have joined)"}, and to phones with notifications on.`) : desc(`From ${org.head}. Your parents see the ones meant for them on their members page.`)}
        ${live.map(a => orgAnnCard(a, org.is_head)).join("") || `<p class="muted">Nothing posted right now.</p>`}
        ${old.length ? `<details><summary class="note">Ended (${old.length})</summary>${old.map(a => orgAnnCard(a, org.is_head)).join("")}</details>` : ""}
        ${org.is_head ? `<button type="button" class="btn small" id="org-ann-new" style="margin-top:12px">New announcement to all clubs</button>` : ""}</section>
      ${orgSessionsHtml(org, sessions, owner)}
      ${orgStandardsHtml(org, stds, myPlans, myCerts, owner)}
      ${org.join_code ? `<section class="card"><h2>Add a club</h2><p class="note">Give the other club's owner this code. They enter it in Settings › Organisation › Join.</p>
        <div class="code-box"><b class="org-code">${esc(org.join_code)}</b><button type="button" class="btn ghost small" data-copy="${esc(org.join_code)}">Copy</button><button type="button" class="btn ghost small" id="org-code-new">New code</button></div>
        <p class="note">A new code stops the old one working. Clubs already in stay in.</p></section>` : ""}
      <section class="card"><h2>Clubs and locations</h2><div class="list">${org.clubs.map(c => `<div class="row org-club"><span><strong>${esc(c.name)}</strong>${c.is_head ? ` <span class="tag">Head</span>` : ""}
          <span class="sub">${[c.state, c.joined_at && !c.is_head ? "joined " + fmtDate(c.joined_at) : ""].filter(Boolean).map(esc).join(" · ")}</span>
          ${(c.locations || []).length ? c.locations.map(l => `<span class="sub">📍 ${esc(l.name)}${l.address ? `, ${esc(l.address)}` : ""}</span>`).join("") : `<span class="sub muted">No locations added</span>`}</span>
          ${org.is_head && owner && !c.is_head ? `<button type="button" class="btn ghost small" data-org-rm="${c.id}" data-name="${esc(c.name)}">Remove</button>` : ""}</div>`).join("")}</div>
        <p class="note">Each club adds its own locations in Settings › Locations.</p></section>
      ${owner ? `<section class="card"><h2>${org.is_head ? "Organisation settings" : `Leave ${esc(org.name)}`}</h2>
        ${org.is_head ? `<form id="org-rename" class="bar"><input name="name" required maxlength="80" value="${esc(org.name)}" aria-label="Organisation name" style="margin-top:0"><button class="btn small" type="submit">Rename</button></form>
          <div class="actions"><button type="button" class="btn danger small" id="org-close">Close the organisation</button></div><p class="note">Closing unlinks every club and deletes the organisation's announcements. Each club keeps all its own records.</p>`
        : `<p class="note">Your staff and parents will stop getting ${esc(org.head)}'s announcements.</p><div class="actions"><button type="button" class="btn danger small" id="org-leave">Leave</button></div>`}</section>` : ""}`;
  };
  const done = async (msg) => { toast(msg); ctx.school = (await q(sb.from("schools").select("*").eq("id", ctx.school.id).single())) || ctx.school; await draw(); };
  v.onchange = e => { if (e.target.name === "share" && e.target.form?.id === "os-share") e.target.form.requestSubmit(); };
  v.onsubmit = guard(async e => {
    const f = e.target; e.preventDefault();
    if (f.id === "org-new") { await q(sb.rpc("org_create", { p_name: f.name.value.trim() })); return done(`${f.name.value.trim()} is set up. Give the other clubs your code.`); }
    if (f.id === "org-join") { const r = await q(sb.rpc("org_join", { p_code: f.code.value })); return done(`You've joined ${r.name}`); }
    if (f.id === "os-share") { await q(sb.from("schools").update({ org_share_roster: f.share.checked }).eq("id", ctx.school.id)); ctx.school.org_share_roster = f.share.checked;
      return toast(f.share.checked ? "Other clubs can now check in your members at combined sessions" : "Only your staff can check in your members"); }
    if (f.id === "org-rename") { await q(sb.rpc("org_manage", { p_action: "rename", p_name: f.name.value.trim() })); return done("Renamed"); }
  });
  v.onclick = guard(async e => {
    const t = e.target;
    const cp = t.closest("[data-copy]"); if (cp) return copy(cp.dataset.copy);
    if (t.closest("#org-ann-new")) return orgAnnouncementSheet(draw);
    if (t.closest("#os-new")) return orgSessionSheet(null, draw);
    const ose = t.closest("[data-os-edit]"); if (ose) return orgSessionSheet(stdState.sessions.find(x => x.id === ose.dataset.osEdit), draw);
    const sh = t.closest("[data-std-share]"); if (sh) return orgShareSheet(sh.dataset.stdShare, stdState, draw);
    const su = t.closest("[data-std-refresh]"); if (su) { const st = stdState.stds.find(x => x.id === su.dataset.stdRefresh);
      if (!confirm(`Update "${st.name}" to match your ${st.kind === "ranks" ? "belt ranks" : st.kind === "plan" ? "plan" : "certificate design"} as it is now? Clubs see that there's a new version and choose whether to use it.`)) return;
      await q(sb.from("org_standards").update({ data: await orgStdData(st.kind, st.source_id), updated_at: new Date().toISOString() }).eq("id", st.id)); return done("Updated for every club"); }
    const sr = t.closest("[data-std-rm]"); if (sr) { if (!confirm("Stop sharing this? Clubs that already use it keep their own copy.")) return;
      await q(sb.from("org_standards").delete().eq("id", sr.dataset.stdRm)); return done("No longer shared"); }
    const ua = t.closest("[data-std-use]"); if (ua) { const st = stdState.stds.find(x => x.id === ua.dataset.stdUse); if (await orgUseStandard(st, stdState)) return done(`${st.name} is now in your ${clubWord()}. Change it however you like.`); return; }
    if (t.closest("#org-code-new")) { if (!confirm("Make a new code? The old one will stop working.")) return; await q(sb.rpc("org_manage", { p_action: "new_code" })); return done("New code ready"); }
    const rm = t.closest("[data-org-rm]"); if (rm) { if (!confirm(`Remove ${rm.dataset.name} from the organisation? Their staff and parents stop getting your announcements.`)) return; await q(sb.rpc("org_manage", { p_action: "remove", p_school: rm.dataset.orgRm })); return done(`${rm.dataset.name} removed`); }
    const del = t.closest("[data-org-del]"); if (del) { if (!confirm("Delete this announcement? It disappears for every club.")) return; await q(sb.from("org_announcements").delete().eq("id", del.dataset.orgDel)); return done("Announcement deleted"); }
    if (t.closest("#org-leave")) { if (!confirm("Leave the organisation?")) return; await q(sb.rpc("org_leave")); return done("You've left the organisation"); }
    if (t.closest("#org-close")) { if (!confirm("Close the organisation? Every club is unlinked and its announcements are deleted.")) return; await q(sb.rpc("org_manage", { p_action: "close" })); return done("Organisation closed"); }
  });
  await draw();
}

/* ---------- combined sessions: seminars and combined trainings for the whole organisation ---------- */
const osWhen = x => `${fmtTime(x.start_time)}${x.end_time ? "–" + fmtTime(x.end_time) : ""}`;
function orgSessionsHtml(org, sessions, owner) {
  const today = todayIso(), up = sessions.filter(x => x.on_date >= today), past = sessions.filter(x => x.on_date < today).reverse();
  const byDay = list => { const days = [...new Set(list.map(x => x.on_date))];
    return days.map(d => `<p class="os-day">${esc(new Date(d + "T00:00:00").toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long" }))}</p>
      <div class="list">${list.filter(x => x.on_date === d).map(x => `<div class="row os-row"><a href="#/org-session/${x.id}"><strong>${esc(x.name)}</strong>
        <span class="sub">${esc(osWhen(x))}${x.place ? " · " + esc(x.place) : ""}</span></a>
        <span class="file-actions"><a class="btn small" href="#/org-session/${x.id}">Check in</a>${org.is_head && owner ? `<button type="button" class="btn ghost small" data-os-edit="${x.id}">Edit</button>` : ""}</span></div>`).join("")}</div>`).join(""); };
  return `<section class="card" id="org-sessions"><h2>Combined sessions</h2>
    ${desc(`Seminars and combined trainings for every club in ${org.name}. Each one shows on every club's timetable and check-in, and counts as a class for everyone checked in.`)}
    ${up.length ? byDay(up) : `<p class="muted">No combined sessions coming up.</p>`}
    ${past.length ? `<details><summary class="note">Past sessions (${past.length})</summary>${byDay(past)}</details>` : ""}
    ${org.is_head && owner ? `<button type="button" class="btn small" id="os-new" style="margin-top:12px">Add a combined session</button>` : ""}
    ${owner ? `<form id="os-share" class="os-share"><label class="inline-check"><input type="checkbox" name="share" ${ctx.school.org_share_roster ? "checked" : ""}>
      Let the other clubs check in our members at combined sessions</label><p class="note">Then one person at the door can check everyone in. They see the names and belts of your active members on a combined session's check-in screen only.</p></form>` : ""}
  </section>`;
}
function orgSessionSheet(x, after) {
  const e = x || {};
  sheet(x ? "Change combined session" : "New combined session", `
    <label>Name<input name="name" required maxlength="80" value="${esc(e.name || "")}" placeholder="e.g. Summer seminar: kids"></label>
    <div class="grid2"><label>Date<input type="date" name="on_date" required value="${esc(e.on_date || addDays(todayIso(), 7))}"></label><label>Place<input name="place" maxlength="120" value="${esc(e.place || "")}" placeholder="e.g. Coffs Harbour PCYC"></label></div>
    <div class="grid2"><label>Starts<input type="time" name="start_time" required value="${esc((e.start_time || "").slice(0, 5))}"></label><label>Ends<input type="time" name="end_time" value="${esc((e.end_time || "").slice(0, 5))}"></label></div>
    <label>Note (optional)<input name="notes" maxlength="200" value="${esc(e.notes || "")}" placeholder="e.g. Bring your gi and a water bottle"></label>
    <p class="note">For a seminar with several sessions (kids, then adults), add each one separately. It appears on every club's timetable straight away.</p>
    ${x ? `<button type="button" class="btn danger small" id="os-del">Delete this session</button>` : ""}`, async f => {
    const org = await q(sb.rpc("org_overview"));
    const r = { name: f.name.value.trim(), on_date: f.on_date.value, start_time: f.start_time.value, end_time: nullIfEmpty(f.end_time.value), place: nullIfEmpty(f.place.value.trim()), notes: nullIfEmpty(f.notes.value.trim()) };
    if (r.end_time && r.end_time <= r.start_time) throw new Error("The end time needs to be after the start time");
    if (x) await q(sb.from("org_sessions").update(r).eq("id", x.id)); else await q(sb.from("org_sessions").insert({ ...r, org_id: org.id }));
    toast(x ? "Changed for every club" : "Added to every club's timetable"); await after?.();
  }, x ? "Save" : "Add");
  document.getElementById("os-del")?.addEventListener("click", guard(async () => {
    if (!confirm(`Delete ${x.name}? It comes off every club's timetable. Anyone already checked in keeps it in their attendance.`)) return;
    await q(sb.from("org_sessions").delete().eq("id", x.id)); document.querySelector(".sheet-wrap")?.remove();
    toast("Deleted"); location.hash = "#/org"; route();
  }));
}
// Check-in for a combined session: everyone checked in from every club, and the people this club can check in.
async function viewOrgSession(id) {
  const v = loading();
  let data;
  const load = async () => { data = await q(sb.rpc("org_session_people", { p_session: id })); };
  try { await load(); } catch (e) { v.innerHTML = `<h1>Combined session</h1><p class="muted">${esc(e.message || "This session isn't available.")}</p>`; return; }
  const s = data.session, clubName = new Map(data.clubs.map(c => [c.id, c.name])), multi = data.clubs.length > 1;
  let term = "", club = "";
  v.innerHTML = `<h1 style="margin-bottom:2px">${esc(s.name)}</h1>
    <p class="muted" style="margin-top:0">${esc(new Date(s.on_date + "T00:00:00").toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long" }))} · ${esc(osWhen(s))}${s.place ? " · " + esc(s.place) : ""}</p>
    ${s.notes ? `<p class="note">${esc(s.notes)}</p>` : ""}
    <div class="os-tally" id="os-tally"></div>
    <div class="bar" style="margin-top:12px"><input type="search" id="os-q" placeholder="Search names" aria-label="Search names" style="margin-top:0">
      ${multi ? `<select id="os-club" aria-label="Club" style="margin-top:0;max-width:45%"><option value="">All clubs</option>${data.clubs.filter(c => c.shares).map(c => opt(c.id, c.name, "")).join("")}</select>` : ""}</div>
    <div class="list" id="os-list"></div>
    ${data.clubs.some(c => !c.shares) ? `<p class="note">${esc(data.clubs.filter(c => !c.shares).map(c => c.name).join(", "))} check${data.clubs.filter(c => !c.shares).length === 1 ? "s" : ""} in ${data.clubs.filter(c => !c.shares).length === 1 ? "its" : "their"} own members (in ${esc(APP)} on their phone). They show here as they're checked in.</p>` : ""}
    <h3 class="sec-h" id="os-here-h"></h3><div class="list" id="os-here"></div>`;
  const draw = () => {
    const here = new Set(data.present.map(p => p.id)), t = term.toLowerCase();
    document.getElementById("os-tally").innerHTML = `<span class="os-chip total"><b>${data.present.length}</b> here</span>` + (multi ? data.clubs.map(c => `<span class="os-chip"><b>${c.here}</b> ${esc(c.name)}</span>`).join("") : "");
    const rows = data.roster.filter(p => (!club || p.school_id === club) && (!t || p.name.toLowerCase().includes(t))).slice(0, t ? 80 : 300);
    document.getElementById("os-list").innerHTML = rows.map(p => `<button type="button" class="row checkin os-p${here.has(p.id) ? " in" : ""}" data-os-p="${p.id}" aria-pressed="${here.has(p.id)}">
      <span><strong>${esc(p.name)}</strong><span class="sub">${[p.belt, multi ? clubName.get(p.school_id) : ""].filter(Boolean).map(esc).join(" · ")}</span></span><span class="tick">${here.has(p.id) ? "✓" : ""}</span></button>`).join("")
      || `<p class="muted">${t ? "Nobody matches that." : "Nobody to check in."}</p>`;
    document.getElementById("os-here-h").textContent = `Checked in (${data.present.length})`;
    document.getElementById("os-here").innerHTML = data.present.map(p => `<div class="row"><span><strong>${esc(p.name)}</strong><span class="sub">${[p.belt, multi ? clubName.get(p.school_id) : ""].filter(Boolean).map(esc).join(" · ")}</span></span></div>`).join("") || `<p class="muted">Nobody yet.</p>`;
  };
  draw();
  document.getElementById("os-q").oninput = e => { term = e.target.value; draw(); };
  document.getElementById("os-club")?.addEventListener("change", e => { club = e.target.value; draw(); });
  document.getElementById("os-list").onclick = guard(async e => {
    const b = e.target.closest("[data-os-p]"); if (!b) return;
    const on = b.getAttribute("aria-pressed") !== "true"; b.disabled = true;
    await q(sb.rpc("org_session_checkin", { p_session: id, p_student: b.dataset.osP, p_on: on }));
    await load(); draw();
  });
}

/* ---------- organisation standards: belts, plans and certificates the head club shares ---------- */
const STD_KINDS = { ranks: ["🥋", "Belt ranks"], plan: ["💳", "Membership plan"], certificate: ["🏅", "Certificate design"] };
function orgStandardsHtml(org, stds, myPlans, myCerts, owner) {
  const copyOf = st => st.kind === "plan" ? myPlans.find(p => p.org_standard_id === st.id) : st.kind === "certificate" ? myCerts.find(c => c.org_standard_id === st.id)
    : ctx.school.ranks_standard_id === st.id ? { org_copied_at: ctx.school.ranks_copied_at } : null;
  const row = st => { const [ic, kind] = STD_KINDS[st.kind] || ["📄", ""], mine = !org.is_head && copyOf(st);
    const newer = !!(mine && mine.org_copied_at && st.updated_at && st.updated_at > mine.org_copied_at);
    return `<div class="row std-row"><span><strong>${ic} ${esc(st.name)}</strong> <span class="muted">· ${esc(kind)}</span>
      ${st.note ? `<span class="sub">${esc(st.note)}</span>` : ""}<span class="sub">Updated ${fmtDate(String(st.updated_at || st.created_at || todayIso()).slice(0, 10))}${mine ? ` · ✓ Your ${clubWord()} uses a copy${newer ? ` · <b>${esc(org.head)} has updated it</b>` : ""}` : ""}</span></span>
      <span class="std-btns">${org.is_head ? (owner ? `<button type="button" class="btn ghost small" data-std-refresh="${st.id}">Update</button><button type="button" class="btn ghost small" data-std-rm="${st.id}">Stop sharing</button>` : "")
        : owner ? `<button type="button" class="btn ${mine && !newer ? "ghost " : ""}small" data-std-use="${st.id}">${mine ? (newer ? "Use the new version" : "Copy again") : "Use this"}</button>` : ""}</span></div>`; };
  if (!org.is_head && !stds.length) return "";
  return `<section class="card"><h2>Shared standards</h2>
    ${org.is_head ? desc(`Share your belt ranks, membership plans and certificate designs. Each club can copy one into their own ${clubWord()} and then change their copy to suit them. Changing a club's copy never changes yours, or anyone else's.`)
      : desc(`${esc(org.head)} shares these with every club. Tap <b>Use this</b> to copy one into your ${clubWord()}, then change it however you like in Settings.`)}
    <div class="list">${stds.map(row).join("") || `<p class="muted">Nothing shared yet.</p>`}</div>
    ${org.is_head && owner ? `<div class="actions" style="margin-top:12px"><button type="button" class="btn small" data-std-share="ranks">+ Share our belt ranks</button><button type="button" class="btn small" data-std-share="plan">+ Share a plan</button><button type="button" class="btn small" data-std-share="certificate">+ Share a certificate design</button></div>` : ""}</section>`;
}
// What gets shared, read from the head club's own records as they are now.
async function orgStdData(kind, sourceId) {
  if (kind === "ranks") { const sc = await q(sb.from("schools").select("ranks,belts,max_stripes").eq("id", ctx.school.id).single()); if (!sc.ranks) throw new Error("Set up your belt ranks first (Settings › Grading)"); return { ranks: sc.ranks, belts: sc.belts, max_stripes: sc.max_stripes }; }
  if (kind === "plan") { const p = await q(sb.from("plans").select("name,amount,per_family,class_limit,limit_period,holiday_classes,billing_period,billing_days").eq("id", sourceId).maybeSingle()); if (!p) throw new Error("That plan has been removed"); return p; }
  const d = await q(sb.from("cert_designs").select("name,layout,image").eq("id", sourceId).maybeSingle()); if (!d) throw new Error("That design has been deleted"); return d;
}
async function orgShareSheet(kind, st, after) {
  const plans = kind === "plan" ? await loadPlans() : [], certs = kind === "certificate" ? await q(sb.from("cert_designs").select("id,name").order("name")) : [];
  if (kind === "plan" && !plans.length) return toast("Add a membership plan first (Settings › Fees and payments)", true);
  if (kind === "certificate" && !certs.length) return toast("Make a certificate design first (Training › Certificates › Design)", true);
  const label = kind === "ranks" ? "Belt ranks" : kind === "plan" ? "Plan" : "Certificate design";
  sheet(`Share ${kind === "ranks" ? "your belt ranks" : kind === "plan" ? "a plan" : "a certificate design"}`, `
    ${kind === "plan" ? `<label>${label}<select name="src">${plans.map(p => opt(p.id, planLabel(p))).join("")}</select></label>` : ""}
    ${kind === "certificate" ? `<label>${label}<select name="src">${certs.map(c => opt(c.id, c.name)).join("")}</select></label>` : ""}
    <label>Name clubs will see<input name="name" maxlength="80" required value="${esc(kind === "ranks" ? `${st.org.name} belt ranks` : "")}" placeholder="${kind === "ranks" ? "" : "Leave empty to use its own name"}"></label>
    <label>Note for clubs (optional)<input name="note" maxlength="300" placeholder="e.g. The standard grading syllabus from 2027"></label>
    <p class="note">Every club in ${esc(st.org.name)} can copy it and change their copy. ${kind === "plan" ? "Each club sets its own price after copying, if it's different." : ""}</p>`, async f => {
    const data = await orgStdData(kind, f.src?.value);
    const name = f.name.value.trim() || data.name || label;
    await q(sb.from("org_standards").insert({ org_id: st.org.id, kind, name, note: nullIfEmpty(f.note.value.trim()), data, source_id: f.src?.value || null }));
    toast("Shared with every club"); await after();
  }, "Share");
  const sel = document.querySelector(".sheet [name=src]"), nm = document.querySelector(".sheet [name=name]");
  if (sel && nm) { nm.required = false; }
}
// A club copies a standard into its own records.
async function orgUseStandard(st, state) {
  const full = await q(sb.from("org_standards").select("*").eq("id", st.id).single()), d = full.data || {}, now = new Date().toISOString();
  if (st.kind === "ranks") {
    const names = new Set([...(d.ranks?.kids_on ? d.ranks.kids || [] : []), ...(d.ranks?.adults || [])].map(r => r.n));
    const studs = await fetchAll(() => sb.from("students").select("id,belt").eq("active", true).order("id"));
    const lost = studs.filter(x => x.belt && !names.has(x.belt)).length;
    if (!confirm(`Replace your belt ranks with "${st.name}"?${lost ? `\n\n${lost} student${lost === 1 ? " has a belt" : "s have belts"} that isn't in the new list. Check them in People afterwards.` : ""}\n\nYou can change the belts afterwards in Settings › Grading.`)) return false;
    const patch = { ranks: d.ranks, belts: d.belts || [...names], ranks_standard_id: st.id, ranks_copied_at: now, ...(d.max_stripes != null ? { max_stripes: d.max_stripes } : {}) };
    await q(sb.from("schools").update(patch).eq("id", ctx.school.id)); Object.assign(ctx.school, patch);
    return true;
  }
  if (st.kind === "plan") {
    const have = state.myPlans.find(p => p.org_standard_id === st.id);
    const rec = { name: d.name || st.name, amount: Number(d.amount) || 0, per_family: !!d.per_family, class_limit: d.class_limit ?? null, limit_period: d.limit_period ?? null,
      holiday_classes: d.holiday_classes || "free", billing_period: d.billing_period || null, billing_days: d.billing_days || null, org_standard_id: st.id, org_copied_at: now };
    if (have) { if (!confirm(`Replace your copy of "${have.name}" with ${st.name} as it is now? Any changes you made to your copy (like its price) are overwritten.`)) return false;
      await q(sb.from("plans").update(rec).eq("id", have.id)); }
    else await q(sb.from("plans").insert(rec));
    return true;
  }
  const have = state.myCerts.find(c => c.org_standard_id === st.id);
  const rec = { name: (d.name || st.name).slice(0, 80), layout: d.layout || {}, image: d.image || null, org_standard_id: st.id, org_copied_at: now };
  if (have) { if (!confirm(`Replace your copy of "${have.name}" with the latest version? Changes you made to your copy are overwritten.`)) return false;
    await q(sb.from("cert_designs").update({ ...rec, updated_at: now }).eq("id", have.id)); }
  else await q(sb.from("cert_designs").insert(rec));
  certDesignsCache = null;
  return true;
}

function orgAnnouncementSheet(after) {
  sheet("Announcement to all clubs", `
    <label>Title<input name="title" required maxlength="120" placeholder="e.g. State titles entries now open"></label>
    <label>Message<textarea name="body" rows="5" maxlength="4000" placeholder="e.g. Entries close 1 March. Ask your instructor for the form."></textarea></label>
    <label>Who it's for<select name="audience">${ORG_AUD.map(([k, l]) => opt(k, l, "everyone")).join("")}</select></label>
    <label>Show until<input type="date" name="expires_on" value="${addDays(todayIso(), 14)}"></label>
    <label class="inline-check"><input type="checkbox" name="push" checked>Send a phone notification</label>
    <p class="note">Goes to every club in your organisation, including yours. Emails aren't sent.</p>`, async f => {
    const org = await q(sb.rpc("org_overview"));
    if (!org?.is_head) throw new Error("Only the head club can post to all clubs");
    const r = { org_id: org.id, title: f.title.value.trim(), body: f.body.value.trim(), audience: f.audience.value, expires_on: nullIfEmpty(f.expires_on.value) };
    await q(sb.from("org_announcements").insert(r));
    if (f.push.checked) pushFn({ action: "send_org", audience: r.audience, title: `📣 ${org.name}: ${r.title}`, body: r.body.slice(0, 160), url: "#/home" });
    toast("Posted to every club"); await after?.();
  }, "Post");
}

// Staff home: the latest from the organisation (for every club in it).
async function fillOrgHome(el) {
  if (!el || !ctx?.school?.org_id) return;
  const [org, anns] = await Promise.all([sb.rpc("org_overview").then(r => r.data), sb.from("org_announcements").select("*").order("created_at", { ascending: false }).limit(5).then(r => r.data || [])]);
  const live = anns.filter(a => (!a.expires_on || a.expires_on >= todayIso()) && daysAgo(a.created_at) <= 30);
  if (!org || (!live.length && !org.is_head)) return;
  el.innerHTML = `<section class="card"><h3 style="margin-top:0">🏢 ${esc(org.name)}</h3>
    ${live.map(a => orgAnnCard(a, false)).join("") || `<p class="muted">No announcements to your clubs right now.</p>`}
    <div class="actions"><a class="btn ghost small" href="#/org">${org.is_head ? "Post to all clubs" : "See the organisation"}</a></div></section>`;
}
// Members page home: announcements from the organisation the club belongs to.
async function loadParentOrgAnns() {
  const { data, error } = await sb.rpc("guardian_org_announcements");
  return error ? [] : (data || []);
}

init();
})();
