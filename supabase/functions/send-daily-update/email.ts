// Daily update email. Tables and inline styles so it holds up in Outlook and reads on a phone.
// No imports, so it can be previewed outside Deno.

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const num = (n: unknown) => Math.round(Number(n) || 0).toLocaleString("en-AU");
const hrs = (n: unknown) => (Math.round((Number(n) || 0) * 10) / 10).toLocaleString("en-AU") + " h";

const NAVY = "#131F66", ROYAL = "#2140C8", TINT = "#EDF1FB", SOFT = "#F6F8FC", LINE = "#D9DEE9", MUTED = "#5C6577", INK = "#1C2434";
const FONT = "Calibri, Carlito, Arial, Helvetica, sans-serif";

const h2 = (t: string) =>
  `<tr><td style="padding:22px 0 6px;font-family:${FONT};font-size:14px;font-weight:700;color:${NAVY};text-transform:uppercase;letter-spacing:.8px;border-bottom:2px solid ${ROYAL}">${esc(t)}</td></tr>`;
const para = (t: unknown) =>
  `<tr><td style="padding:9px 0 0;font-family:${FONT};font-size:16px;line-height:1.5;color:${INK};white-space:pre-line">${esc(String(t ?? "").trim())}</td></tr>`;
const block = (html: string) => `<tr><td style="padding:9px 0 0">${html}</td></tr>`;
const kpi = (label: string, value: string, sub: string) =>
  `<td valign="top" width="50%" style="padding:12px 14px;background:${SOFT};border:1px solid ${LINE};border-top:3px solid ${ROYAL};font-family:${FONT}">` +
  `<div style="font-size:12px;color:${MUTED};text-transform:uppercase;letter-spacing:.6px">${esc(label)}</div>` +
  `<div style="font-size:24px;font-weight:700;color:${NAVY};margin-top:3px">${esc(value)}</div>` +
  `<div style="font-size:13px;color:${MUTED};margin-top:2px">${esc(sub)}</div></td>`;
const img = (cid: string, alt: string) =>
  `<img src="cid:${cid}" alt="${esc(alt)}" width="544" style="display:block;width:100%;max-width:544px;height:auto;border:1px solid ${LINE};margin:0 0 8px">`;
const cell = (t: string, extra = "") => `<td valign="top" style="padding:7px 8px;border-bottom:1px solid ${LINE};font-family:${FONT};font-size:14px;line-height:1.4;color:${INK};${extra}">${t}</td>`;
const head = (t: string, extra = "") => `<td style="padding:7px 8px;background:${NAVY};font-family:${FONT};font-size:12px;font-weight:700;color:#ffffff;text-transform:uppercase;letter-spacing:.4px;${extra}">${t}</td>`;

export function dayLabel(day: string) {
  const [y, m, d] = String(day).split("-").map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1)).toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}
export function dayShort(day: string) {
  const [y, m, d] = String(day).split("-").map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1)).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

// cids maps a storage path to the content id of the inline image carrying it; paths that could not be loaded are left out.
export function dailyEmail(c: any, opt: { title: string; jobId: string; vessel?: string; location?: string; timeZone: string; appUrl?: string; approvedBy?: string; cids: Record<string, string> }) {
  const s = c?.stats ?? {}, sh = c?.shift ?? {}, rows: any[] = Array.isArray(c?.rows) ? c.rows : [], finds: any[] = Array.isArray(c?.findings) ? c.findings : [];
  const pics = (list: unknown, alt: string) => (Array.isArray(list) ? list : []).filter((p) => opt.cids[p]).map((p) => img(opt.cids[p], alt)).join("");
  const time = (t: string) => { const d = new Date(t); return isNaN(d.getTime()) ? "" : d.toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", timeZone: opt.timeZone }); };

  let body = `<tr><td><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:separate;border-spacing:0"><tr>` +
    kpi("Cleaned today", `${num(s.dayArea)} m²`, `${num(s.dayCells)} cells`) + `<td width="10" style="width:10px;font-size:0">&nbsp;</td>` +
    kpi("Hull complete", `${num(s.pct)}%`, `${num(s.done)} of ${num(s.total)} m²`) + `</tr></table></td></tr>`;

  body += h2("Summary") + para(c?.summary);

  const snaps = pics(c?.snaps, "Hull cleaning progress");
  if (snaps) body += h2("Progress on the hull") + block(snaps + `<div style="font-family:${FONT};font-size:13px;color:${MUTED}">Grey not cleaned, blue cleaned, navy signed off.</div>`);

  if (rows.length) {
    body += h2("Areas cleaned") + block(`<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse"><tr>` +
      head("Time") + head("Area") + head("m²", "text-align:right") + head("Fouling before") + head("Coating after") + `</tr>` +
      rows.map((r) => `<tr>${cell(esc(time(r.time)), "white-space:nowrap")}${cell(esc(r.label))}${cell(num(r.area), "text-align:right;white-space:nowrap")}${cell(r.fr != null ? "FR " + esc(r.fr) : "", "white-space:nowrap")}${cell(r.pdr != null ? "PDR " + esc(r.pdr) : "", "white-space:nowrap")}</tr>`).join("") +
      `</table>`);
  }

  const photos = pics(c?.photos, "Photo from today's cleaning");
  if (photos) body += h2("Photos") + block(photos);

  const sb = (Array.isArray(sh.list) ? sh.list : []).map((x: any) => `${esc(x.reason)} ${hrs(x.hours)}`).join(", ");
  const lv = (l: string, v: string) => `<tr>${cell(`<span style="color:${MUTED}">${l}</span>`, "width:120px")}${cell(v)}</tr>`;
  body += h2("Hours") + block(`<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse">` +
    lv("On shift", hrs(sh.shift)) + lv("Standby", hrs(sh.standby) + (sb ? ` (${sb})` : "")) + lv("Working", hrs(sh.work)) + `</table>`);

  if (finds.length) {
    body += h2("Findings") + finds.map((f) => block(
      `<div style="background:${SOFT};border-left:4px solid ${ROYAL};padding:10px 14px;font-family:${FONT}">` +
      `<div style="font-size:16px;font-weight:700;color:${NAVY}">${esc(f.kind)}</div>` +
      `<div style="font-size:13px;color:${MUTED};margin-top:2px">${esc(f.where)}</div>` +
      (String(f.note ?? "").trim() ? `<div style="font-size:15px;line-height:1.45;color:${INK};margin-top:6px;white-space:pre-line">${esc(f.note)}</div>` : "") +
      `</div>` + (pics(f.photos, "Photo of the finding") ? `<div style="padding-top:8px">${pics(f.photos, "Photo of the finding")}</div>` : ""))).join("");
  }

  if (c?.showConsumables && String(c?.consumables ?? "").trim()) body += h2("CLIIN consumables used") + para(c.consumables);

  if (c?.forecast && c?.showForecast) {
    const left = Number(c.forecast.left) || 0;
    body += h2("Forecast") + para(`Cleaning rate to date is ${num(c.forecast.rate)} m² per working hour. At this rate about ${left} more working ${left === 1 ? "day is" : "days are"} needed.`);
  }
  if (String(c?.tomorrow ?? "").trim()) body += h2("Plan for tomorrow") + para(c.tomorrow);

  const button = opt.appUrl
    ? `<table role="presentation" cellspacing="0" cellpadding="0"><tr><td bgcolor="${ROYAL}" style="border-radius:6px"><a href="${esc(opt.appUrl)}" style="display:inline-block;padding:13px 22px;font-family:${FONT};font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:6px">Open the live view</a></td></tr></table>` +
      `<div style="font-family:${FONT};font-size:13px;color:${MUTED};margin-top:8px">Sign in with the account Franmarine set up for you.</div>`
    : "";
  const where = [opt.vessel, opt.location].filter((x) => String(x ?? "").trim()).map(esc).join(" · ");
  const pre = `${num(s.dayArea)} m² cleaned, hull ${num(s.pct)}% complete. ${String(c?.summary ?? "").replace(/\s+/g, " ").slice(0, 110)}`;

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="format-detection" content="telephone=no, date=no, address=no, email=no">
<meta name="x-apple-disable-message-reformatting">
<title>${esc(opt.title)} daily update</title>
<style>
a[x-apple-data-detectors]{color:inherit!important;text-decoration:none!important;font:inherit!important}
@media (max-width:620px){.fm-pad{padding-left:16px!important;padding-right:16px!important}.fm-outer{padding:0!important}.fm-title{font-size:22px!important}}
</style></head>
<body style="margin:0;padding:0;background:${TINT}">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${esc(pre)}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="${TINT}" style="background:${TINT}"><tr><td align="center" class="fm-outer" style="padding:24px 12px">
<!--[if mso]><table role="presentation" width="600" cellspacing="0" cellpadding="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff">
<tr><td class="fm-pad" style="background:${NAVY};padding:16px 28px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr>
<td style="font-family:${FONT};font-size:16px;font-weight:700;letter-spacing:2px;color:#ffffff">FRANMARINE</td>
<td align="right" style="font-family:${FONT};font-size:13px;color:#C9D2F0">Daily update</td></tr></table></td></tr>
<tr><td class="fm-pad" style="padding:24px 28px 16px">
<div class="fm-title" style="font-family:${FONT};font-size:26px;line-height:1.2;font-weight:700;color:${NAVY}">${esc(opt.title)}</div>
<div style="font-family:${FONT};font-size:15px;line-height:1.5;color:${MUTED};margin-top:4px">${esc(dayLabel(c?.day))} · ${esc(opt.jobId)}${where ? " · " + where : ""}</div>
</td></tr>
<tr><td class="fm-pad" style="padding:0 28px 8px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse">${body}</table></td></tr>
<tr><td class="fm-pad" style="padding:22px 28px 26px">${button}</td></tr>
<tr><td class="fm-pad" style="padding:14px 28px;border-top:2px solid ${NAVY};font-family:${FONT};font-size:12px;line-height:1.5;color:${MUTED}">Franmarine Underwater Services — Commercial in Confidence${opt.approvedBy ? `<br>Approved by ${esc(opt.approvedBy)}.` : ""} This mailbox is not monitored; reply to your Franmarine contact.</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body></html>`;
}

export function dailyText(c: any, opt: { title: string; jobId: string; appUrl?: string }) {
  const s = c?.stats ?? {};
  return [`${opt.title} — daily update, ${dayLabel(c?.day)} (${opt.jobId})`, "",
    `Cleaned today: ${num(s.dayArea)} m² (${num(s.dayCells)} cells). Hull complete: ${num(s.pct)}% (${num(s.done)} of ${num(s.total)} m²).`, "",
    String(c?.summary ?? "").trim(),
    String(c?.tomorrow ?? "").trim() ? `\nPlan for tomorrow:\n${String(c.tomorrow).trim()}` : "",
    opt.appUrl ? `\nLive view: ${opt.appUrl}` : "", "", "Franmarine Underwater Services — Commercial in Confidence"].join("\n");
}
