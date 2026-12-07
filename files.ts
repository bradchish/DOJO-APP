// KyuConnect: private files (Supabase Edge Function named "files")
//
// Photos, videos and documents live in a private Storage bucket ("dojo-files"). Nobody can open
// them directly: the app asks this function, which checks the person may see (or upload) the file
// using the database's own rules, then hands back a link that works for one hour.
// Leave "Verify JWT" ON for this function. No extra secrets are needed.
//
// POST { action: "upload", file_id }          -> { path, token }   (then the app uploads to that path)
// POST { action: "done", file_id }            -> { ok }            (after uploading: marks it ready)
// POST { action: "urls", file_ids, download } -> { urls: { id: url } }
// POST { action: "delete", file_id }          -> { ok }

import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const BUCKET = "dojo-files";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const auth = req.headers.get("Authorization") ?? "";
    // "me" runs the database's permission checks as the signed-in person; "admin" handles the storage.
    const me = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: { user } } = await admin.auth.getUser(auth.replace(/^Bearer\s+/i, ""));
    if (!user) return reply({ error: "Please sign in again" }, 401);

    const body = await req.json().catch(() => ({}));
    const one = String(body.file_id ?? "");
    const row = async (id: string) => (await admin.from("files").select("*").eq("id", id).maybeSingle()).data;
    const may = async (id: string, del = false) => {
      const { data, error } = await me.rpc("kc_writable_file", { p_id: id, p_delete: del });
      if (error) throw error;
      return data === true;
    };

    if (body.action === "upload") {
      if (!UUID.test(one) || !(await may(one))) return reply({ error: "You can't upload this file" }, 403);
      const f = await row(one);
      if (!f?.path || f.uploaded) return reply({ error: "This file has already been uploaded" }, 400);
      const { data, error } = await admin.storage.from(BUCKET).createSignedUploadUrl(f.path);
      if (error) return reply({ error: "Storage: " + error.message }, 500);
      return reply({ path: f.path, token: data.token });
    }

    if (body.action === "done") {
      if (!UUID.test(one) || !(await may(one))) return reply({ error: "Not allowed" }, 403);
      const f = await row(one);
      if (!f?.path) return reply({ error: "Unknown file" }, 404);
      const dir = f.path.slice(0, f.path.lastIndexOf("/")), name = f.path.slice(f.path.lastIndexOf("/") + 1);
      const { data: list } = await admin.storage.from(BUCKET).list(dir, { search: name });
      const obj = (list ?? []).find((o) => o.name === name);
      if (!obj) return reply({ error: "The upload didn't arrive. Please try again." }, 400);
      // deno-lint-ignore no-explicit-any
      const size = (obj.metadata as any)?.size ?? f.size;
      await admin.from("files").update({ uploaded: true, size }).eq("id", one);
      return reply({ ok: true });
    }

    if (body.action === "urls") {
      const ids = (Array.isArray(body.file_ids) ? body.file_ids : []).filter((x: unknown) => typeof x === "string" && UUID.test(x)).slice(0, 200);
      if (!ids.length) return reply({ urls: {} });
      const { data: ok, error } = await me.rpc("kc_readable_files", { p_ids: ids });
      if (error) return reply({ error: "Database error: " + error.message }, 500);
      const allowed = (ok ?? []).map((x: unknown) => (typeof x === "string" ? x : Object.values(x as Record<string, string>)[0]));
      if (!allowed.length) return reply({ urls: {} });
      const { data: rows } = await admin.from("files").select("id, path, url, title, uploaded").in("id", allowed);
      const urls: Record<string, string> = {};
      await Promise.all((rows ?? []).map(async (f) => {
        if (f.url) { urls[f.id] = f.url; return; }
        if (!f.path || !f.uploaded) return;
        const { data } = await admin.storage.from(BUCKET).createSignedUrl(f.path, 3600, body.download ? { download: f.title } : undefined);
        if (data?.signedUrl) urls[f.id] = data.signedUrl;
      }));
      return reply({ urls });
    }

    if (body.action === "delete") {
      if (!UUID.test(one) || !(await may(one, true))) return reply({ error: "You can't delete this file" }, 403);
      const f = await row(one);
      if (!f) return reply({ ok: true });
      if (f.path) await admin.storage.from(BUCKET).remove([f.path]);
      await admin.from("files").delete().eq("id", one);
      return reply({ ok: true });
    }

    return reply({ error: "Unknown action" }, 400);
  } catch (e) {
    console.error(e);
    return reply({ error: e instanceof Error ? e.message : "Something went wrong" }, 500);
  }
});
