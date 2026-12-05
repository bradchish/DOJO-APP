(() => {
"use strict";

const cfg = window.APP_CONFIG || {};
const root = document.getElementById("app");
const DAYS = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];

/* ---------- helpers ---------- */
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const iso = d => d.getFullYear() + "-" + String(d.getMonth()+1).padStart(2,"0") + "-" + String(d.getDate()).padStart(2,"0");
const todayIso = () => iso(new Date());
const nullIfEmpty = v => (v === undefined || v === null || String(v).trim() === "") ? null : String(v).trim();
const view = () => document.getElementById("view");
const fmtTime = t => { const [h,m] = String(t).split(":").map(Number); return ((h % 12) || 12) + ":" + String(m).padStart(2,"0") + (h < 12 ? "am" : "pm"); };
const fmtDate = d => d ? new Date(d + "T00:00:00").toLocaleDateString(undefined, {day:"numeric", month:"short", year:"numeric"}) : "";
const daysAgo = d => Math.floor((new Date(todayIso() + "T00:00:00") - new Date(d + "T00:00:00")) / 864e5);
const fullName = s => (s.first_name + " " + (s.last_name || "")).trim();
const beltText = s => (s.belt || "No belt") + (s.stripes ? ` (${s.stripes} stripe${s.stripes > 1 ? "s" : ""})` : "");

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

/* ---------- state ---------- */
let sb = null, ctx = null, uid = null;
const ci = { classId: null, date: null };

/* ---------- start ---------- */
function init() {
  const bad = !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY || /PASTE_/.test(cfg.SUPABASE_URL + cfg.SUPABASE_ANON_KEY);
  if (bad || !window.supabase) {
    root.innerHTML = `<div class="auth"><h1>Almost there</h1><p class="muted">Open <b>config.js</b> and paste in your Supabase project URL and anon key, then upload it again.</p></div>`;
    return;
  }
  sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
  sb.auth.onAuthStateChange((_e, session) => {
    const id = session?.user?.id || null;
    if (id !== uid) { uid = id; ctx = null; setTimeout(route, 0); }
  });
  window.addEventListener("hashchange", route);
  route();
}

async function route() {
  try {
    const { data: { session } } = await sb.auth.getSession();
    uid = session?.user?.id || null;
    if (!session) return viewAuth();
    if (!ctx || ctx.uid !== uid) {
      const { data, error } = await sb.from("staff").select("school_id, schools(id,name,belts)").maybeSingle();
      if (error) { toast(error.message, true); return viewAuth("Could not load your school. Did you run schema.sql?"); }
      if (!data || !data.schools) return viewSetup();
      ctx = { uid, school: data.schools };
    }
    const [page, id] = (location.hash || "#/checkin").slice(2).split("/");
    shell(page === "student" ? "students" : page);
    ({ checkin: viewCheckin, students: viewStudents, student: () => viewStudent(id), classes: viewClasses, settings: viewSettings }[page] || viewCheckin)();
  } catch (e) {
    console.error(e);
    root.innerHTML = `<div class="auth"><h1>Something went wrong</h1><p class="muted">${esc(e.message || e)}</p><p style="margin-top:14px"><button class="btn ghost" onclick="location.reload()">Reload</button></p></div>`;
  }
}

function shell(active) {
  const tabs = [["checkin","Check-in"],["students","Students"],["classes","Classes"],["settings","Settings"]];
  root.innerHTML = `<header class="top"><strong>${esc(ctx.school.name)}</strong></header>
    <main id="view"></main>
    <nav class="tabs" aria-label="Main">${tabs.map(([k,l]) => `<a href="#/${k}" class="${k===active?"on":""}" ${k===active?'aria-current="page"':""}>${l}</a>`).join("")}</nav>`;
}

/* ---------- sign in / set up ---------- */
function viewAuth(msg) {
  root.innerHTML = `<div class="auth"><h1>Dojo Tracker</h1><p class="muted" style="margin-bottom:18px">Sign in to manage your school.</p>
    <form id="f"><label>Email<input type="email" name="email" required autocomplete="email"></label>
    <label>Password<input type="password" name="password" required minlength="8" autocomplete="current-password"></label>
    <div class="actions"><button class="btn" type="submit">Sign in</button><button class="btn ghost" type="button" id="up">Create account</button></div>
    <p id="msg" style="margin-top:14px;color:#ff8a93;font-weight:700">${esc(msg || "")}</p></form><p class="muted" style="margin-top:24px;font-size:13px">Build 3</p></div>`;
  const f = document.getElementById("f"), m = document.getElementById("msg");
  f.onsubmit = guard(async e => {
    e.preventDefault();
    const { error } = await sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.password.value });
    if (error) m.textContent = error.message;
    else { m.textContent = "Signed in. Loading…"; await route(); }
  });
  document.getElementById("up").onclick = guard(async () => {
    if (!f.reportValidity()) return;
    const { data, error } = await sb.auth.signUp({ email: f.email.value.trim(), password: f.password.value });
    if (error) m.textContent = error.message;
    else if (!data.session) m.textContent = "Account created, but Supabase still wants email confirmation. Turn off Confirm email in Supabase, delete this user, and try again.";
    else { m.textContent = "Account created. Loading…"; await route(); }
  });
}

function viewSetup() {
  root.innerHTML = `<div class="auth"><h1>Name your school</h1><p class="muted" style="margin-bottom:18px">You can change this later in Settings.</p>
    <form id="f"><label>School name<input name="name" required maxlength="100" placeholder="e.g. Northside Martial Arts"></label>
    <button class="btn" type="submit">Create school</button> <button class="btn ghost" type="button" id="out">Sign out</button></form></div>`;
  document.getElementById("f").onsubmit = guard(async e => {
    e.preventDefault();
    await q(sb.rpc("create_school", { school_name: e.target.name.value }));
    ctx = null; route();
  });
  document.getElementById("out").onclick = () => sb.auth.signOut();
}

/* ---------- check-in ---------- */
async function viewCheckin() {
  const v = view();
  v.innerHTML = `<p class="muted">Loading…</p>`;
  const [classes, students] = await Promise.all([
    q(sb.from("classes").select("*").eq("active", true)),
    q(sb.from("students").select("id,first_name,last_name,belt,stripes").eq("active", true).order("first_name"))
  ]);
  if (!classes.length) {
    v.innerHTML = `<div class="empty"><h2>Add your classes first</h2><p>Check-in works one class at a time.</p><a class="btn" href="#/classes">Add classes</a></div>`;
    return;
  }
  const dow = new Date().getDay();
  const sorted = [...classes].sort((a, b) =>
    (a.weekday === dow ? 0 : 1) - (b.weekday === dow ? 0 : 1) || a.weekday - b.weekday || a.start_time.localeCompare(b.start_time));
  if (!sorted.some(c => c.id === ci.classId)) ci.classId = sorted[0].id;
  if (!ci.date) ci.date = todayIso();
  const present = new Map();
  let search = "";

  v.innerHTML = `<div class="card controls">
      <label>Class<select id="ci-class">${sorted.map(c => `<option value="${c.id}" ${c.id===ci.classId?"selected":""}>${c.weekday===dow?"Today: ":""}${DAYS[c.weekday].slice(0,3)} ${fmtTime(c.start_time)} ${esc(c.name)}</option>`).join("")}</select></label>
      <label>Date<input type="date" id="ci-date" value="${ci.date}"></label></div>
    <div class="bar"><input type="search" id="ci-q" placeholder="Search students" aria-label="Search students"><span class="pill" id="ci-count">0</span></div>
    <div class="list" id="ci-list"></div>
    <a class="link" href="#/student/new">+ New student</a>`;

  const list = document.getElementById("ci-list");
  function draw() {
    const term = search.toLowerCase();
    const rows = students.filter(s => fullName(s).toLowerCase().includes(term));
    document.getElementById("ci-count").textContent = `${present.size} in class`;
    if (!students.length) { list.innerHTML = `<div class="empty"><h2>No students yet</h2><p>Add your first student to start checking people in.</p><a class="btn" href="#/student/new">Add student</a></div>`; return; }
    list.innerHTML = rows.map(s => `<button class="row checkin ${present.has(s.id)?"on":""}" data-id="${s.id}" aria-pressed="${present.has(s.id)}">
      <span><strong>${esc(fullName(s))}</strong><span class="sub">${esc(beltText(s))}</span></span><span class="tick">${present.has(s.id)?"✓":""}</span></button>`).join("")
      || `<p class="muted">No match.</p>`;
  }
  async function loadAtt() {
    present.clear();
    const rows = await q(sb.from("attendance").select("id,student_id").eq("class_id", ci.classId).eq("class_date", ci.date));
    rows.forEach(r => present.set(r.student_id, r.id));
    draw();
  }
  list.onclick = guard(async e => {
    const b = e.target.closest(".row.checkin"); if (!b) return;
    const sid = b.dataset.id, cur = present.get(sid);
    if (cur === "pending") return;
    if (cur) {
      present.delete(sid); draw();
      const { error } = await sb.from("attendance").delete().eq("id", cur);
      if (error) { toast(error.message, true); await loadAtt(); }
    } else {
      present.set(sid, "pending"); draw();
      const { data, error } = await sb.from("attendance").insert({ student_id: sid, class_id: ci.classId, class_date: ci.date }).select("id").single();
      if (error) { present.delete(sid); draw(); toast(error.message, true); }
      else { present.set(sid, data.id); draw(); }
    }
  });
  document.getElementById("ci-class").onchange = guard(async e => { ci.classId = e.target.value; await loadAtt(); });
  document.getElementById("ci-date").onchange = guard(async e => { if (e.target.value) { ci.date = e.target.value; await loadAtt(); } });
  document.getElementById("ci-q").oninput = e => { search = e.target.value; draw(); };
  draw(); await loadAtt();
}

/* ---------- students list ---------- */
async function viewStudents() {
  const v = view();
  v.innerHTML = `<p class="muted">Loading…</p>`;
  const [students, att] = await Promise.all([
    q(sb.from("students").select("id,first_name,last_name,belt,stripes,active,joined").order("first_name")),
    q(sb.from("attendance").select("student_id,class_date").order("class_date", { ascending: false }).limit(5000))
  ]);
  const last = new Map();
  att.forEach(a => { if (!last.has(a.student_id)) last.set(a.student_id, a.class_date); });
  let term = "", showOff = false;
  v.innerHTML = `<div class="bar"><input type="search" id="s-q" placeholder="Search students" aria-label="Search students"><a class="btn" href="#/student/new">Add</a></div>
    <label style="margin-bottom:10px"><input type="checkbox" id="s-off">Show archived</label>
    <div class="stat" id="s-stat"></div><div class="list" id="s-list"></div>`;
  const list = document.getElementById("s-list");
  function draw() {
    const rows = students.filter(s => (showOff || s.active) && fullName(s).toLowerCase().includes(term.toLowerCase()));
    const act = students.filter(s => s.active);
    const lapsed = act.filter(s => { const l = last.get(s.id); return (l ? daysAgo(l) : daysAgo(s.joined)) > 14; }).length;
    document.getElementById("s-stat").innerHTML = `<b>${act.length}</b> active, <b>${lapsed}</b> not seen in 14+ days`;
    if (!students.length) { list.innerHTML = `<div class="empty"><h2>No students yet</h2><p>Add your first student.</p><a class="btn" href="#/student/new">Add student</a></div>`; return; }
    list.innerHTML = rows.map(s => {
      const l = last.get(s.id);
      const seen = l ? (daysAgo(l) === 0 ? "Today" : daysAgo(l) + " days ago") : "Never attended";
      const flag = s.active && (l ? daysAgo(l) : daysAgo(s.joined)) > 14 ? ` <span class="tag warn">Lapsed</span>` : "";
      return `<a class="row" href="#/student/${s.id}"><span><strong>${esc(fullName(s))}</strong>${s.active ? "" : ' <span class="tag off">Archived</span>'}${flag}
        <span class="sub">${esc(beltText(s))}, last seen: ${seen}</span></span><span aria-hidden="true">›</span></a>`;
    }).join("") || `<p class="muted">No match.</p>`;
  }
  document.getElementById("s-q").oninput = e => { term = e.target.value; draw(); };
  document.getElementById("s-off").onchange = e => { showOff = e.target.checked; draw(); };
  draw();
}

/* ---------- one student ---------- */
async function viewStudent(id) {
  const v = view(), isNew = !id || id === "new", belts = ctx.school.belts || [];
  v.innerHTML = `<p class="muted">Loading…</p>`;
  let s = { first_name:"", last_name:"", email:"", phone:"", dob:"", emergency_name:"", emergency_phone:"", belt: belts[0] || "", stripes:0, notes:"", active:true, joined: todayIso() };
  let att = [], grades = [], classMap = new Map();
  if (!isNew) {
    const [row, a, g, cl] = await Promise.all([
      q(sb.from("students").select("*").eq("id", id).maybeSingle()),
      q(sb.from("attendance").select("id,class_id,class_date").eq("student_id", id).order("class_date", { ascending: false }).limit(1000)),
      q(sb.from("gradings").select("*").eq("student_id", id).order("graded_on", { ascending: false })),
      q(sb.from("classes").select("id,name"))
    ]);
    if (!row) { v.innerHTML = `<div class="empty"><h2>Student not found</h2><a class="btn" href="#/students">Back</a></div>`; return; }
    s = row; att = a; grades = g; cl.forEach(c => classMap.set(c.id, c.name));
  }
  const beltOpts = (sel) => { const list = [...belts]; if (sel && !list.includes(sel)) list.unshift(sel);
    return list.map(b => `<option ${b===sel?"selected":""}>${esc(b)}</option>`).join(""); };
  const since = grades[0]?.graded_on || s.joined;
  const sinceCount = att.filter(a => a.class_date >= since).length;

  v.innerHTML = `<a class="link" href="#/students" style="margin-top:0">‹ All students</a>
    <h2>${isNew ? "New student" : esc(fullName(s))}</h2>
    <form id="sf" class="card">
      <div class="grid2"><label>First name<input name="first_name" required value="${esc(s.first_name)}"></label>
      <label>Last name<input name="last_name" value="${esc(s.last_name)}"></label></div>
      <div class="grid2"><label>Email<input type="email" name="email" value="${esc(s.email)}"></label>
      <label>Phone<input type="tel" name="phone" value="${esc(s.phone)}"></label></div>
      <div class="grid2"><label>Date of birth<input type="date" name="dob" value="${esc(s.dob)}"></label>
      <label>Joined<input type="date" name="joined" required value="${esc(s.joined)}"></label></div>
      <div class="grid2"><label>Emergency contact<input name="emergency_name" value="${esc(s.emergency_name)}"></label>
      <label>Emergency phone<input type="tel" name="emergency_phone" value="${esc(s.emergency_phone)}"></label></div>
      ${isNew ? `<div class="grid2"><label>Belt<select name="belt">${beltOpts(s.belt)}</select></label>
      <label>Stripes<select name="stripes">${[0,1,2,3,4].map(n=>`<option ${n===s.stripes?"selected":""}>${n}</option>`).join("")}</select></label></div>` : ""}
      <label>Notes (injuries, goals, anything useful)<textarea name="notes">${esc(s.notes)}</textarea></label>
      <div class="actions"><button class="btn" type="submit">${isNew ? "Add student" : "Save changes"}</button></div>
    </form>
    ${isNew ? "" : `
    <h3>Belt and grading</h3>
    <div class="card"><p><strong>${esc(beltText(s))}</strong></p>
      <p class="stat">Classes since ${grades[0] ? "last grading" : "joining"} (${fmtDate(since)}): <b>${sinceCount}</b></p>
      <form id="gf"><div class="grid2"><label>New belt<select name="belt">${beltOpts(s.belt)}</select></label>
        <label>Stripes<select name="stripes">${[0,1,2,3,4].map(n=>`<option ${n===s.stripes?"selected":""}>${n}</option>`).join("")}</select></label></div>
        <div class="grid2"><label>Date<input type="date" name="graded_on" value="${todayIso()}" required></label>
        <label>Note<input name="notes" placeholder="optional"></label></div>
        <button class="btn small" type="submit">Record grading</button></form>
      ${grades.length ? `<h3>History</h3>${grades.map(g => `<div class="hist"><span>${esc(g.belt)}${g.stripes ? ` (${g.stripes} stripe${g.stripes>1?"s":""})` : ""}${g.notes ? ` – ${esc(g.notes)}` : ""}</span><span class="muted">${fmtDate(g.graded_on)}</span></div>`).join("")}` : ""}
    </div>
    <h3>Attendance (${att.length} total)</h3>
    <div class="card">${att.length ? att.slice(0, 40).map(a => `<div class="hist"><span>${esc(classMap.get(a.class_id) || "Class")}</span><span class="muted">${fmtDate(a.class_date)}</span></div>`).join("") + (att.length > 40 ? `<p class="muted" style="margin-top:8px">Showing the latest 40.</p>` : "") : `<p class="muted">No classes attended yet.</p>`}</div>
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
      emergency_phone: nullIfEmpty(f.emergency_phone.value), notes: nullIfEmpty(f.notes.value)
    };
    if (isNew) {
      rec.belt = f.belt.value; rec.stripes = Number(f.stripes.value);
      const row = await q(sb.from("students").insert(rec).select("id").single());
      toast("Student added"); location.hash = "#/student/" + row.id;
    } else {
      await q(sb.from("students").update(rec).eq("id", id));
      toast("Saved"); route();
    }
  });
  if (isNew) return;
  document.getElementById("gf").onsubmit = guard(async e => {
    e.preventDefault();
    const f = e.target, belt = f.belt.value, stripes = Number(f.stripes.value);
    await q(sb.from("gradings").insert({ student_id: id, belt, stripes, graded_on: f.graded_on.value, notes: nullIfEmpty(f.notes.value) }));
    await q(sb.from("students").update({ belt, stripes }).eq("id", id));
    toast("Grading recorded"); route();
  });
  document.getElementById("arch").onclick = guard(async () => {
    await q(sb.from("students").update({ active: !s.active }).eq("id", id));
    toast(s.active ? "Archived" : "Restored"); route();
  });
  document.getElementById("del").onclick = guard(async () => {
    if (!confirm(`Permanently delete ${fullName(s)} and all their attendance and grading history? This cannot be undone.`)) return;
    await q(sb.from("students").delete().eq("id", id));
    toast("Deleted"); location.hash = "#/students";
  });
}

/* ---------- classes ---------- */
async function viewClasses() {
  const v = view();
  v.innerHTML = `<p class="muted">Loading…</p>`;
  const classes = await q(sb.from("classes").select("*").eq("active", true));
  classes.sort((a, b) => a.weekday - b.weekday || a.start_time.localeCompare(b.start_time));
  v.innerHTML = `<h2>Weekly classes</h2>
    <div class="list" style="margin-bottom:16px">${classes.map(c => `<div class="row"><span><strong>${esc(c.name)}</strong><span class="sub">${DAYS[c.weekday]} ${fmtTime(c.start_time)}</span></span>
      <button class="btn danger small" data-rm="${c.id}" aria-label="Remove ${esc(c.name)}">Remove</button></div>`).join("") || `<p class="muted">No classes yet.</p>`}</div>
    <form id="cf" class="card"><h3 style="margin-top:0">Add a class</h3>
      <label>Name<input name="name" required maxlength="80" placeholder="e.g. Kids BJJ"></label>
      <div class="grid2"><label>Day<select name="weekday">${DAYS.map((d,i)=>`<option value="${i}">${d}</option>`).join("")}</select></label>
      <label>Start time<input type="time" name="start_time" required value="17:00"></label></div>
      <button class="btn" type="submit">Add class</button></form>`;
  document.getElementById("cf").onsubmit = guard(async e => {
    e.preventDefault(); const f = e.target;
    await q(sb.from("classes").insert({ name: f.name.value.trim(), weekday: Number(f.weekday.value), start_time: f.start_time.value }));
    toast("Class added"); route();
  });
  v.onclick = guard(async e => {
    const b = e.target.closest("[data-rm]"); if (!b) return;
    if (!confirm("Remove this class from the schedule? Past attendance is kept.")) return;
    await q(sb.from("classes").update({ active: false }).eq("id", b.dataset.rm));
    toast("Class removed"); route();
  });
}

/* ---------- settings ---------- */
function viewSettings() {
  const v = view();
  v.innerHTML = `<h2>Settings</h2>
    <form id="sf" class="card"><label>School name<input name="name" required maxlength="100" value="${esc(ctx.school.name)}"></label>
      <label>Belt ranks, one per line, lowest first<textarea name="belts" rows="7">${esc((ctx.school.belts || []).join("\n"))}</textarea></label>
      <button class="btn" type="submit">Save settings</button></form>
    <h3>Back up your data</h3>
    <div class="card"><p class="muted" style="margin-bottom:12px">Download spreadsheets you can open in Excel or Google Sheets. Do this regularly.</p>
      <div class="actions"><button class="btn ghost" id="ex-s">Download students</button><button class="btn ghost" id="ex-a">Download attendance</button></div></div>
    <h3>Account</h3><button class="btn ghost" id="out">Sign out</button>`;
  document.getElementById("sf").onsubmit = guard(async e => {
    e.preventDefault(); const f = e.target;
    const belts = f.belts.value.split("\n").map(b => b.trim()).filter(Boolean);
    if (!belts.length) { toast("Add at least one belt rank", true); return; }
    await q(sb.from("schools").update({ name: f.name.value.trim(), belts }).eq("id", ctx.school.id));
    ctx = null; toast("Settings saved"); route();
  });
  document.getElementById("out").onclick = () => sb.auth.signOut();
  document.getElementById("ex-s").onclick = guard(async () => {
    const rows = await q(sb.from("students").select("*").order("first_name"));
    download("students.csv", ["first_name","last_name","email","phone","dob","joined","belt","stripes","emergency_name","emergency_phone","active","notes"], rows);
  });
  document.getElementById("ex-a").onclick = guard(async () => {
    const rows = await q(sb.from("attendance").select("class_date, students(first_name,last_name), classes(name)").order("class_date", { ascending: false }).limit(50000));
    download("attendance.csv", ["date","student","class"], rows.map(r => ({ date: r.class_date, student: r.students ? fullName(r.students) : "", class: r.classes?.name || "" })));
  });
}

function download(name, cols, rows) {
  const cell = v => { v = String(v ?? ""); if (/^[=+\-@]/.test(v)) v = "'" + v; return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const csv = [cols.join(","), ...rows.map(r => cols.map(c => cell(r[c])).join(","))].join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
}

init();
})();
