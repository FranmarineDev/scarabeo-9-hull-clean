import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6.9.16";
import { dailyEmail, dailyText, dayShort } from "./email.ts";

// Emails an approved daily update to the client users on the job, copying the manager who sent it.
// If the job has no client users yet, the manager alone gets a test copy and the update stays unsent.
// Same mail route as the Franmarine Daily Worksheet: Office 365 SMTP from the no-reply mailbox.
// Secrets: SMTP_USER, SMTP_PASS (required); SMTP_HOST, SMTP_PORT, SMTP_FROM, APP_URL (optional).
// verify_jwt is off to match the users function; the caller's session and manager role are checked below.

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const MAX_IMAGES = 12;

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
    const { data: me } = await admin.from("profiles").select("role,email,full_name").eq("id", who.user.id).maybeSingle();
    if (!me || me.role !== "manager") return json({ error: "Managers only." }, 403);

    let body: Record<string, unknown>;
    try { body = await req.json(); } catch { return json({ error: "Invalid request" }, 400); }
    const id = Number(body.id);
    if (!Number.isFinite(id)) return json({ error: "No update given." }, 400);

    const { data: du } = await admin.from("daily_updates").select("id,job_id,day,status,content,emailed_at,emailed_to").eq("id", id).maybeSingle();
    if (!du) return json({ error: "Update not found." }, 404);
    if (du.status !== "sent") return json({ error: "Approve the update before emailing it." }, 400);
    if (du.emailed_at) return json({ ok: true, already: true, to: du.emailed_to ?? [] });

    const fail = async (msg: string, status = 500) => {
      await admin.from("daily_updates").update({ email_error: msg.slice(0, 500) }).eq("id", id);
      return json({ error: msg }, status);
    };

    const { data: job } = await admin.from("jobs").select("id,title,vessel,location,timezone").eq("id", du.job_id).maybeSingle();
    if (!job) return fail("Job not found.", 404);

    const { data: members } = await admin.from("job_members").select("user_id").eq("job_id", du.job_id);
    const ids = (members ?? []).map((m) => m.user_id);
    const { data: clients } = ids.length
      ? await admin.from("profiles").select("email").eq("role", "client").in("id", ids)
      : { data: [] as { email: string }[] };
    const ok = (e: unknown) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e ?? ""));
    const to = [...new Set((clients ?? []).map((c) => String(c.email).trim().toLowerCase()).filter(ok))];
    // With no client on the job yet, the manager gets a test copy and the update stays "not emailed".
    const test = !to.length;
    if (test) {
      if (!ok(me.email)) return fail("No client users are on this job yet. Add the client under Users, then send the email again.", 400);
      to.push(String(me.email).trim().toLowerCase());
    }
    const cc = !test && ok(me.email) && !to.includes(String(me.email).toLowerCase()) ? [me.email] : [];

    const user = Deno.env.get("SMTP_USER"), pass = Deno.env.get("SMTP_PASS");
    if (!user || !pass) return fail("Email is not set up yet: the mailbox sign-in has not been entered in Supabase.", 503);

    // Model pictures and photos travel inside the email, so they show without the reader signing in.
    const c = du.content ?? {};
    const wanted: string[] = [];
    const add = (list: unknown) => (Array.isArray(list) ? list : []).forEach((p) => {
      if (typeof p === "string" && p.startsWith(du.job_id + "/") && !wanted.includes(p) && wanted.length < MAX_IMAGES) wanted.push(p);
    });
    add(c.snaps); add(c.photos); (Array.isArray(c.findings) ? c.findings : []).forEach((f: any) => add(f?.photos));
    const cids: Record<string, string> = {};
    const attachments: { filename: string; content: Uint8Array; contentType: string; cid: string }[] = [];
    await Promise.all(wanted.map(async (path, i) => {
      const { data: file } = await admin.storage.from("photos").download(path);
      if (!file) return;
      const cid = `img${i}@hull-clean`;
      cids[path] = cid;
      attachments.push({ filename: `image-${i + 1}.jpg`, content: new Uint8Array(await file.arrayBuffer()), contentType: file.type || "image/jpeg", cid });
    }));

    const appUrl = Deno.env.get("APP_URL") ?? "https://franmarinedev.github.io/scarabeo-9-hull-clean/";
    const opt = { title: job.title, jobId: job.id, vessel: job.vessel, location: job.location, timeZone: job.timezone || "UTC", appUrl, approvedBy: me.full_name, cids };
    const subject = `${test ? "TEST: " : ""}${job.title} — daily update — ${dayShort(du.day)}`;

    const transporter = nodemailer.createTransport({
      host: Deno.env.get("SMTP_HOST") ?? "smtp.office365.com", port: Number(Deno.env.get("SMTP_PORT") ?? 587), secure: false, requireTLS: true,
      auth: { user, pass },
    });
    try {
      await transporter.sendMail({ from: Deno.env.get("SMTP_FROM") ?? `"Franmarine" <${user}>`, to, cc, subject,
        text: dailyText(c, opt), html: dailyEmail(c, opt), attachments });
    } catch (e) {
      return fail("The email did not send: " + String((e as Error)?.message ?? e));
    }
    if (test) {
      await admin.from("daily_updates").update({ email_error: "A test copy went to " + to[0] + " because no client users are on this job yet." }).eq("id", id);
      return json({ ok: true, test: true, to, cc, images: attachments.length });
    }
    const { error: upErr } = await admin.from("daily_updates").update({ emailed_at: new Date().toISOString(), emailed_to: to, email_error: null }).eq("id", id);
    return json({ ok: true, to, cc, images: attachments.length, recorded: !upErr });
  } catch (e) {
    return json({ error: (e as Error).message || "Server error" }, 500);
  }
});
