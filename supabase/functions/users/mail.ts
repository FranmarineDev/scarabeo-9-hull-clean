// Welcome and password emails. Tables and inline styles so they hold up in Outlook and on a phone.
import nodemailer from "npm:nodemailer@6.9.16";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const NAVY = "#131F66", ROYAL = "#2140C8", TINT = "#EDF1FB", MUTED = "#5C6577", INK = "#1C2434";
const FONT = "Calibri, Carlito, Arial, Helvetica, sans-serif";

const ROLE_LINE: Record<string, string> = {
  client: "You can follow cleaning progress on the 3D hull model, see the ratings and photos for each area, and read the daily updates. Your access is read only.",
  crew: "You will use it on site to log cleaning on the 3D hull model, record findings and keep the shift and standby log.",
  manager: "You can log and sign off cleaning, share findings, approve the daily update and manage users.",
};

const DEVICES = "It opens in the web browser on a phone, tablet, iPad or laptop. There is nothing to install.";

export function mailReady() { return !!(Deno.env.get("SMTP_USER") && Deno.env.get("SMTP_PASS")); }

export function linkEmail(kind: "welcome" | "reset", o: { title: string; name: string; email: string; role: string; link: string }) {
  const first = String(o.name || "").trim().split(/\s+/)[0] || "there";
  const welcome = kind === "welcome";
  const heading = welcome ? `Welcome to the ${o.title} progress app` : "Reset your password";
  const lead = welcome
    ? `Franmarine has set you up with access to the ${o.title} progress app. Create your account by setting your password with the button below.`
    : `We received a request to reset the password for your ${o.title} progress app account. Set a new one with the button below. If you did not ask for this, you can ignore this email.`;
  const p = (t: string, extra = "") => `<div style="font-family:${FONT};font-size:16px;line-height:1.5;color:${INK};margin:0 0 14px;${extra}">${t}</div>`;
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting"><title>${esc(heading)}</title>
<style>@media (max-width:620px){.fm-pad{padding-left:16px!important;padding-right:16px!important}.fm-outer{padding:0!important}}</style></head>
<body style="margin:0;padding:0;background:${TINT}">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${esc(welcome ? "Set your password to get started." : "Set a new password.")}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="${TINT}" style="background:${TINT}"><tr><td align="center" class="fm-outer" style="padding:24px 12px">
<!--[if mso]><table role="presentation" width="560" cellspacing="0" cellpadding="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff">
<tr><td class="fm-pad" style="background:${NAVY};padding:16px 28px;font-family:${FONT};font-size:16px;font-weight:700;letter-spacing:2px;color:#ffffff">FRANMARINE</td></tr>
<tr><td class="fm-pad" style="padding:26px 28px 8px">
<div style="font-family:${FONT};font-size:24px;line-height:1.25;font-weight:700;color:${NAVY};margin:0 0 16px">${esc(heading)}</div>
${p(`Hi ${esc(first)},`)}
${p(esc(lead))}
${welcome && ROLE_LINE[o.role] ? p(esc(ROLE_LINE[o.role])) : ""}
${welcome ? p(esc(DEVICES)) : ""}
<table role="presentation" cellspacing="0" cellpadding="0" style="margin:6px 0 18px"><tr><td bgcolor="${ROYAL}" style="border-radius:6px"><a href="${esc(o.link)}" style="display:inline-block;padding:14px 24px;font-family:${FONT};font-size:17px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:6px">${welcome ? "Set your password" : "Set a new password"}</a></td></tr></table>
${p(`Your sign-in email is <b>${esc(o.email)}</b>.`)}
${p("The button works once and expires after a short time. If it has expired, open the app and tap <b>Forgot password</b> to get a new one.", `font-size:14px;color:${MUTED}`)}
</td></tr>
<tr><td class="fm-pad" style="padding:14px 28px;border-top:2px solid ${NAVY};font-family:${FONT};font-size:12px;line-height:1.5;color:${MUTED}">Franmarine Underwater Services — Commercial in Confidence<br>This mailbox is not monitored; reply to your Franmarine contact.</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`;
  const text = `${heading}\n\nHi ${first},\n\n${lead}\n\n${welcome && ROLE_LINE[o.role] ? ROLE_LINE[o.role] + "\n\n" : ""}${welcome ? DEVICES + "\n\n" : ""}${welcome ? "Set your password" : "Set a new password"}: ${o.link}\n\nYour sign-in email is ${o.email}.\nThe link works once and expires after a short time. If it has expired, open the app and tap Forgot password to get a new one.\n\nFranmarine Underwater Services — Commercial in Confidence`;
  return { subject: welcome ? `Welcome to the ${o.title} progress app` : `${o.title}: reset your password`, html, text };
}

export async function sendMail(to: string, m: { subject: string; html: string; text: string }) {
  const user = Deno.env.get("SMTP_USER")!, pass = Deno.env.get("SMTP_PASS")!;
  const transporter = nodemailer.createTransport({
    host: Deno.env.get("SMTP_HOST") ?? "smtp.office365.com", port: Number(Deno.env.get("SMTP_PORT") ?? 587), secure: false, requireTLS: true,
    auth: { user, pass },
  });
  await transporter.sendMail({ from: Deno.env.get("SMTP_FROM") ?? `"Franmarine" <${user}>`, to, subject: m.subject, text: m.text, html: m.html });
}
