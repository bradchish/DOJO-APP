// KyuConnect: phone notifications (Supabase Edge Function named "push")
//
// Sends "push" notifications to the phones and browsers that said yes to them.
// Leave "Verify JWT" ON for this function.
// Secrets: VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY (make them once in the app: #/push-keys), optional SUPPORT_EMAIL.
//
// POST { action: "key" }                                                -> { key }   (the public key, for subscribing)
// POST { action: "test" }                                               -> { sent }  (to your own devices)
// POST { action: "send", kind, title, body, url, student_ids? }         -> { sent }  (staff: to the parents of these students, or every parent)
// POST { action: "send_person", email, kind, title, body, url }         -> { sent }  (staff: to one parent, e.g. a message reply)
// POST { action: "send_staff", school_id, kind, title, body, url }      -> { sent }  (a parent: to the dojo's staff, e.g. a new message)
// POST { action: "promoted", class_id, class_date, student_id }         -> { sent }  (a waitlisted student just got a place)
// POST { action: "send_org", audience, title, body, url }               -> { sent }  (head club staff: to every club in their organisation)

import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import webpush from "npm:web-push@3.6.7";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
// deno-lint-ignore no-explicit-any
type Row = any;
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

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

const KINDS = ["announcements", "cancel", "messages", "bookings", "invoices", "homework", "progress", "general"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Use POST" }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    if (body.action === "key") return reply({ key: VAPID_PUBLIC || null });
    if (!VAPID_PUBLIC || !VAPID_PRIVATE) return reply({ sent: 0, note: "Phone notifications aren't set up yet (VAPID keys missing)" });

    const auth = req.headers.get("Authorization") ?? "";
    const { data: { user } } = await admin.auth.getUser(auth.replace(/^Bearer\s+/i, ""));
    if (!user) return reply({ error: "Please sign in again" }, 401);
    const me = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
    const kind = KINDS.includes(body.kind) ? body.kind : "general";
    const msg = { title: String(body.title ?? "").trim() || "KyuConnect", body: String(body.body ?? "").trim(), url: typeof body.url === "string" && body.url.startsWith("#/") ? "/" + body.url : "/", tag: body.tag ? String(body.tag).slice(0, 60) : undefined };

    if (body.action === "test") {
      const { data: subs } = await admin.from("push_subscriptions").select("endpoint,p256dh,auth").eq("user_id", user.id);
      return reply({ sent: await pushTo(subs ?? [], { title: "Notifications are on ✓", body: "This is how KyuConnect will let you know about things.", url: "/" }) });
    }

    if (body.action === "promoted") {
      // Anyone may ask, but only a booking that really was just moved off the waitlist gets a notification.
      if (![body.class_id, body.student_id].every(x => UUID.test(String(x)))) return reply({ error: "Bad request" }, 400);
      const { data: b } = await admin.from("class_bookings").select("*, classes(name, start_time, school_id), students(first_name)")
        .eq("class_id", body.class_id).eq("class_date", body.class_date).eq("student_id", body.student_id).eq("status", "booked").maybeSingle();
      if (!b?.promoted_at || Date.now() - new Date(b.promoted_at).getTime() > 5 * 60000) return reply({ sent: 0 });
      const { data: subs } = await admin.rpc("kc_push_parents", { p_school: b.classes.school_id, p_students: [b.student_id], p_kind: "bookings" });
      return reply({ sent: await pushTo(subs ?? [], { title: `${b.students.first_name} has a place! 🎉`, body: `A spot opened up in ${b.classes.name} on ${new Date(b.class_date + "T00:00:00").toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "short" })}.`, url: "/#/p/timetable" }) });
    }

    if (body.action === "send_staff") {
      if (!UUID.test(String(body.school_id))) return reply({ error: "Bad request" }, 400);
      const { data: ok } = await me.rpc("kc_parent_of_school", { p_school: body.school_id });
      if (ok !== true) return reply({ error: "Not allowed" }, 403);
      const { data: subs } = await admin.rpc("kc_push_staff", { p_school: body.school_id, p_kind: kind });
      return reply({ sent: await pushTo(subs ?? [], { ...msg, url: msg.url === "/" ? "/#/inbox" : msg.url }) });
    }

    // Staff only from here.
    const { data: staff } = await admin.from("staff").select("school_id, schools(name)").eq("user_id", user.id).maybeSingle();
    if (!staff) return reply({ error: "Only dojo staff can send notifications" }, 403);
    if (body.action === "send") {
      const ids = Array.isArray(body.student_ids) ? body.student_ids.filter((x: unknown) => typeof x === "string" && UUID.test(x)).slice(0, 3000) : null;
      const { data: subs, error } = await admin.rpc("kc_push_parents", { p_school: staff.school_id, p_students: ids, p_kind: kind });
      if (error) return reply({ error: error.message }, 500);
      return reply({ sent: await pushTo(subs ?? [], msg) });
    }
    if (body.action === "send_person") {
      const email = String(body.email ?? "").trim().toLowerCase();
      const { data: subs } = await admin.rpc("kc_push_email", { p_school: staff.school_id, p_email: email, p_kind: kind });
      return reply({ sent: await pushTo(subs ?? [], msg) });
    }
    if (body.action === "send_org") {
      const { data: org } = await admin.from("organisations").select("id").eq("head_school_id", staff.school_id).maybeSingle();
      if (!org) return reply({ error: "Only the head club can do that" }, 403);
      const audience = ["everyone", "parents", "staff"].includes(body.audience) ? body.audience : "everyone";
      const { data: subs, error } = await admin.rpc("kc_push_org", { p_org: org.id, p_audience: audience });
      if (error) return reply({ error: error.message }, 500);
      const seen = new Set<string>();
      const uniq = (subs ?? []).filter((x: { endpoint: string }) => !seen.has(x.endpoint) && !!seen.add(x.endpoint));
      return reply({ sent: await pushTo(uniq, msg) });
    }
    return reply({ error: "Unknown action" }, 400);
  } catch (e) {
    console.error(e);
    return reply({ error: e instanceof Error ? e.message : "Something went wrong" }, 500);
  }
});
