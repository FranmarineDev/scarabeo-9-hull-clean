import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// Clears everything recorded against one job: cleaning status and log, findings, shift hours, day notes, daily updates and photos.
// Users, the job itself and its settings are kept. Managers only, and the caller must send the job number back as confirmation.
// verify_jwt is off to match the other functions; the caller's session and manager role are checked below.

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  try {
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const { data: who, error: authErr } = await admin.auth.getUser(token);
    if (authErr || !who?.user) return json({ error: "Please sign in again." }, 401);
    const { data: me } = await admin.from("profiles").select("role").eq("id", who.user.id).maybeSingle();
    if (!me || me.role !== "manager") return json({ error: "Managers only." }, 403);

    let body: Record<string, unknown>;
    try { body = await req.json(); } catch { return json({ error: "Invalid request" }, 400); }
    const job = String(body.job_id || "").trim();
    const confirm = String(body.confirm || "").trim().toUpperCase();
    if (!job) return json({ error: "No job given." }, 400);
    if (confirm !== job.toUpperCase()) return json({ error: "Type the job number exactly to confirm." }, 400);
    const { data: row } = await admin.from("jobs").select("id").eq("id", job).maybeSingle();
    if (!row) return json({ error: "Job not found." }, 404);

    const removed: Record<string, number> = {};
    for (const table of ["daily_updates", "findings", "shift_events", "day_notes", "updates", "cell_status"]) {
      const { error, count } = await admin.from(table).delete({ count: "exact" }).eq("job_id", job);
      if (error) return json({ error: `Could not clear ${table}: ${error.message}`, removed }, 500);
      removed[table] = count ?? 0;
    }

    // photos live in one folder per job
    let photos = 0;
    for (let i = 0; i < 50; i++) {
      const { data: files, error } = await admin.storage.from("photos").list(job, { limit: 1000 });
      if (error) return json({ error: "Records cleared, but photos could not be listed: " + error.message, removed }, 500);
      if (!files || !files.length) break;
      const { error: rmErr } = await admin.storage.from("photos").remove(files.map((f) => `${job}/${f.name}`));
      if (rmErr) return json({ error: "Records cleared, but photos could not be removed: " + rmErr.message, removed }, 500);
      photos += files.length;
    }
    removed.photos = photos;
    return json({ ok: true, removed });
  } catch (e) {
    return json({ error: (e as Error).message || "Server error" }, 500);
  }
});
