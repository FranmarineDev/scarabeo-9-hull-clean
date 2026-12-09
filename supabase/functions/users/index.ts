import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { linkEmail, mailReady, sendMail } from "./mail.ts";

// User administration for Hull Clean Progress.
// verify_jwt is off because first-time setup and "forgot password" are called before anyone is signed in;
// every other action checks the caller's session and manager role below.
// New users get a welcome email with a one-time link to set their own password.
// Secrets for email: SMTP_USER, SMTP_PASS (required); SMTP_HOST, SMTP_PORT, SMTP_FROM, APP_URL (optional).

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const ROLES = ["manager", "crew", "client"];
const emailOk = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const APP_URL = () => Deno.env.get("APP_URL") ?? "https://franmarinedev.github.io/scarabeo-9-hull-clean/";

async function sha256(text: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
function tempPassword() {
  const a = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const r = crypto.getRandomValues(new Uint8Array(14));
  return Array.from(r).map((b) => a[b % a.length]).join("");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Emails a one-time link that opens the app on its "set your password" screen. Returns null when sent, or why not.
  async function emailLink(kind: "welcome" | "reset", p: { id: string; email: string; full_name: string; role: string }, jobId: string): Promise<string | null> {
    if (!mailReady()) return "Email is not set up yet.";
    try {
      const { data, error } = await admin.auth.admin.generateLink({ type: "recovery", email: p.email });
      const hash = data?.properties?.hashed_token;
      if (error || !hash) return error?.message || "Could not create the link.";
      let title = "Franmarine hull clean";
      const q = admin.from("jobs").select("title");
      const { data: job } = jobId ? await q.eq("id", jobId).maybeSingle() : await q.order("id").limit(1).maybeSingle();
      if (job?.title) title = job.title;
      const link = `${APP_URL()}?token_hash=${encodeURIComponent(hash)}&type=recovery${kind === "welcome" ? "&welcome=1" : ""}`;
      await sendMail(p.email, linkEmail(kind, { title, name: p.full_name, email: p.email, role: p.role, link }));
      await admin.from("profiles").update({ link_sent_at: new Date().toISOString() }).eq("id", p.id);
      return null;
    } catch (e) {
      return String((e as Error)?.message ?? e);
    }
  }

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "Invalid request" }, 400); }
  const action = String(body.action || "");

  try {
    // ---- first-time setup: creates the first manager, once, with the setup code ----
    if (action === "setup_status") {
      const { count } = await admin.from("profiles").select("id", { count: "exact", head: true }).eq("role", "manager");
      return json({ needs_setup: (count ?? 0) === 0 });
    }
    if (action === "bootstrap") {
      const { count } = await admin.from("profiles").select("id", { count: "exact", head: true }).eq("role", "manager");
      if ((count ?? 0) > 0) return json({ error: "Setup has already been completed." }, 403);
      const { data: cfg } = await admin.from("app_config").select("value").eq("key", "setup_code_hash").maybeSingle();
      const code = String(body.code || "").trim().toUpperCase();
      if (!cfg || !code || (await sha256(code)) !== cfg.value) return json({ error: "Setup code is not correct." }, 403);
      const email = String(body.email || "").trim().toLowerCase();
      const name = String(body.full_name || "").trim();
      const password = String(body.password || "");
      if (!emailOk(email) || !name || password.length < 10) return json({ error: "Enter a name, a valid email and a password of at least 10 characters." }, 400);
      const { data: created, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: name } });
      if (error || !created.user) return json({ error: error?.message || "Could not create the account." }, 400);
      const { error: pe } = await admin.from("profiles").insert({ id: created.user.id, email, full_name: name, role: "manager" });
      if (pe) { await admin.auth.admin.deleteUser(created.user.id); return json({ error: pe.message }, 400); }
      await admin.from("app_config").delete().eq("key", "setup_code_hash");
      return json({ ok: true });
    }

    // ---- forgot password: anyone may ask; the reply never says whether the address has an account ----
    if (action === "request_link") {
      const email = String(body.email || "").trim().toLowerCase();
      if (emailOk(email)) {
        const { data: p } = await admin.from("profiles").select("id,email,full_name,role,link_sent_at").eq("email", email).maybeSingle();
        const recent = p?.link_sent_at && Date.now() - new Date(p.link_sent_at).getTime() < 2 * 60 * 1000;
        if (p && !recent) await emailLink("reset", p, String(body.job_id || ""));
      }
      return json({ ok: true });
    }

    // ---- everything else: signed-in managers only ----
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const { data: who, error: authErr } = await admin.auth.getUser(token);
    if (authErr || !who?.user) return json({ error: "Please sign in again." }, 401);
    const { data: me } = await admin.from("profiles").select("role").eq("id", who.user.id).maybeSingle();
    if (!me || me.role !== "manager") return json({ error: "Managers only." }, 403);

    if (action === "list") {
      const job = String(body.job_id || "");
      const { data: profiles, error } = await admin.from("profiles").select("id,email,full_name,role,created_at").order("created_at");
      if (error) return json({ error: error.message }, 400);
      const { data: members } = await admin.from("job_members").select("user_id").eq("job_id", job);
      const set = new Set((members || []).map((m) => m.user_id));
      return json({ users: (profiles || []).map((p) => ({ ...p, on_job: p.role === "manager" || set.has(p.id) })) });
    }

    if (action === "create") {
      const email = String(body.email || "").trim().toLowerCase();
      const name = String(body.full_name || "").trim();
      const role = String(body.role || "");
      const job = String(body.job_id || "");
      if (!emailOk(email) || !name || !ROLES.includes(role)) return json({ error: "Enter a name, a valid email and a role." }, 400);
      const password = tempPassword();
      const { data: created, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: name } });
      if (error || !created.user) return json({ error: error?.message || "Could not create the user." }, 400);
      const { error: pe } = await admin.from("profiles").insert({ id: created.user.id, email, full_name: name, role });
      if (pe) { await admin.auth.admin.deleteUser(created.user.id); return json({ error: pe.message }, 400); }
      if (job && role !== "manager") await admin.from("job_members").insert({ job_id: job, user_id: created.user.id });
      // Welcome email with a link to set their own password. If it cannot be sent, fall back to a temporary password.
      const why = await emailLink("welcome", { id: created.user.id, email, full_name: name, role }, job);
      if (!why) return json({ ok: true, emailed: true });
      return json({ ok: true, emailed: false, mail_error: why, temp_password: password });
    }

    const target = String(body.user_id || "");
    if (!target) return json({ error: "No user given." }, 400);

    if (action === "set_role") {
      const role = String(body.role || "");
      if (!ROLES.includes(role)) return json({ error: "Unknown role." }, 400);
      if (target === who.user.id) return json({ error: "You cannot change your own role." }, 400);
      const { error } = await admin.from("profiles").update({ role }).eq("id", target);
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }
    if (action === "set_member") {
      const job = String(body.job_id || "");
      if (!job) return json({ error: "No job given." }, 400);
      const { error } = body.on
        ? await admin.from("job_members").upsert({ job_id: job, user_id: target })
        : await admin.from("job_members").delete().eq("job_id", job).eq("user_id", target);
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }
    if (action === "reset_password") {
      // Email a link first; only if that fails, set and return a temporary password for the manager to pass on.
      const { data: p } = await admin.from("profiles").select("id,email,full_name,role").eq("id", target).maybeSingle();
      if (!p) return json({ error: "User not found." }, 404);
      const why = await emailLink(body.welcome ? "welcome" : "reset", p, String(body.job_id || ""));
      if (!why) return json({ ok: true, emailed: true });
      const password = tempPassword();
      const { error } = await admin.auth.admin.updateUserById(target, { password });
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true, emailed: false, mail_error: why, temp_password: password });
    }
    if (action === "delete") {
      if (target === who.user.id) return json({ error: "You cannot remove your own account." }, 400);
      const { error } = await admin.auth.admin.deleteUser(target);
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }
    return json({ error: "Unknown action." }, 400);
  } catch (e) {
    return json({ error: (e as Error).message || "Server error" }, 500);
  }
});
