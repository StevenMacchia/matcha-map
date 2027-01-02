// "Usually here, not confirmed" on city and brand pages: brands that say they are at a place every week (data/regulars.json, read from their
// own bios and posts). A standing day is not a dated pop-up, so a row here is never an event, never a map pin, never in a count, a feed, the
// sitemap or a page's markup, and it never makes a page indexable. Pure: no network, no clock of its own.
import fs from "node:fs";
import path from "node:path";

export const FRESH_DAYS = 45;
const DAY = 864e5;
const NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const slug = (h) => String(h || "").toLowerCase();

export function loadRegulars(root) {
  try { return JSON.parse(fs.readFileSync(path.join(root, "data/regulars.json"), "utf8")).regulars || []; } catch { return []; }
}

// Shown: read in the last FRESH_DAYS, and not past its own last day.
export function liveRegulars(rows, now) {
  const t = +new Date(now), today = new Date(t).toISOString().slice(0, 10);
  return (rows || []).filter((r) => {
    const age = (t - Date.parse(`${r.read}T00:00:00Z`)) / DAY;
    return age <= FRESH_DAYS && (!r.until || r.until >= today);
  });
}

// "Thursdays and Fridays", "Tuesdays to Saturdays" (three or more in a row), "Saturdays".
export function daysText(weekdays) {
  const d = [...weekdays].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)), n = d.map((x) => NAMES[x] + "s");
  if (d.length > 2 && d.every((x, i) => !i || (d[i - 1] + 1) % 7 === x)) return `${n[0]} to ${n[n.length - 1]}`;
  return n.length < 2 ? n.join("") : `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}`;
}
const clock = (t) => { const [h, m] = t.split(":").map(Number); return `${h % 12 || 12}${m ? ":" + String(m).padStart(2, "0") : ""} ${h < 12 ? "AM" : "PM"}`; };
const monthDay = (k) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" }).format(new Date(`${k}T12:00:00Z`));
export function whenText(r, today = "") {
  const span = r.from && r.from > today ? `, ${monthDay(r.from)}${r.until ? ` to ${monthDay(r.until)}` : " on"}` : r.until ? `, until ${monthDay(r.until)}` : "";
  return daysText(r.weekdays) + (r.start_time ? ` · ${clock(r.start_time)}${r.end_time ? ` to ${clock(r.end_time)}` : ""}` : "") + span;
}

export const regularsOfCity = (rows, c) => rows.filter((r) => r.state === c.state && (r.page || r.city) === c.name);
export const regularsOfBrand = (rows, handle) => rows.filter((r) => slug(r.handle) === slug(handle));

// A regular whose next date is already confirmed is on the page as that pop-up; it is not listed a second time. events: the upcoming ones.
const near = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 10);
export function notYetDated(rows, events, now) {
  const end = +new Date(now) + 8 * DAY, soon = (events || []).filter((e) => e.validated && Date.parse(e.start) < end);
  return rows.filter((r) => !soon.some((e) => e.city === r.city && e.state === r.state && r.weekdays.includes(new Date(`${String(e.start).slice(0, 10)}T12:00:00Z`).getUTCDay())
    && (slug(e.handle) === slug(r.handle) || (near(e.venue) && near(e.venue) === near(r.venue)))));
}

// The section, or "" with no rows. brandHref(handle) -> the brand's page or ""; on a brand's own page pass own: true (no name to repeat).
export function regularsHtml(rows, { now, brandHref = () => "", own = false, cls = "" } = {}) {
  if (!rows.length) return "";
  const today = new Date(now).toISOString().slice(0, 10);
  const li = rows.map((r) => {
    const href = own ? "" : brandHref(r.handle), name = href ? `<a href="${esc(href)}">${esc(r.brand)}</a>` : esc(r.brand);
    const where = [r.venue, r.address, `${r.city}, ${r.state}`].filter(Boolean).join(" · ");
    return `<li><strong>${own ? esc(whenText(r, today)) : name}</strong>${own ? "" : ` <span>${esc(whenText(r, today))}</span>`}<br><span class="pg-dim">${esc(where)}</span> · <a href="${esc(r.source_url)}" rel="noopener">${/\/p\//.test(r.source_url) ? "See the post" : "Check their Instagram"}</a></li>`;
  }).join("\n");
  return `<section class="pg-reg${cls}"><h2>Usually here, not confirmed</h2>\n<p class="pg-dim">${own ? "The brand says it is here" : "These brands say they are here"} every week. We have not seen a post for the next date, so check before you go.</p>\n<ul>\n${li}\n</ul></section>\n`;
}
