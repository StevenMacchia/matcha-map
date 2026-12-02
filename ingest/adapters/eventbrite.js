// Eventbrite organizer pages (https://www.eventbrite.com/o/<slug>-<id>).
// How Eventbrite exposes dates: the organizer page is Next.js server-rendered and embeds __NEXT_DATA__ with
// the organizer's `upcomingEvents` (12 per page; `hasMoreUpcoming` and `upcomingEventsTotal` say there are more):
// each {name, url, start_date, start_time (local), end_date, end_time, timezone, is_online_event, is_cancelled,
// summary, image{url}, primary_venue{name, address{address_1, city, region, postal_code}}}. Public, no login or API;
// robots.txt allows /o/. Events at a source of kind venue or organizer are kept only when they say matcha.
import { zonedIso } from "../lib/tz.js";
import { rawHasMatcha, needsMatchaFilter } from "./mato.js";
import { httpUrl } from "../lib/html.js";

// html -> the object that holds upcomingEvents, or null.
export function readOrganizer(html) {
  const m = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(html);
  if (!m) return null;
  let j; try { j = JSON.parse(m[1]); } catch { return null; }
  const find = (o, d = 0) => {
    if (!o || typeof o !== "object" || d > 8) return null;
    if (Array.isArray(o.upcomingEvents)) return o;
    for (const v of Object.values(o)) { const r = find(v, d + 1); if (r) return r; }
    return null;
  };
  return find(j);
}

const local = (date, time, tz) => {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || "");
  if (!d) return null;
  const t = /^(\d{2}):(\d{2})/.exec(time || "") || [null, "0", "0"];
  return zonedIso(tz, +d[1], +d[2], +d[3], +t[1], +t[2]);
};

// Event pages, paced: Eventbrite answers 429 after about 40 fetches at the fetcher's one a second (2026-12-01), and at one every 4 to 5
// seconds 119 pages read in a row. get(url) waits gapMs after the previous page came over the network (a cached page or a test fetcher
// does not wait), reads at most `cap` pages a run, and stops for the run after a 429. -> {get, st}
export const PAGE_GAP_MS = 4000;
export const PAGES_PER_RUN = 40;
export function pacedPages(fetcher, { gapMs = +(process.env.EVENTBRITE_PAGE_GAP_MS ?? PAGE_GAP_MS), cap = +(process.env.EVENTBRITE_PAGES_PER_RUN ?? PAGES_PER_RUN) } = {}) {
  const st = { used: 0, stopped: false, lastNetwork: false };
  return {
    st,
    async get(url) {
      if (st.stopped || st.used >= cap) return { ok: false, status: 0, text: "", skipped: true };
      if (st.lastNetwork && gapMs > 0) await new Promise((r) => setTimeout(r, gapMs));
      st.used++;
      const r = await fetcher.get(url);
      st.lastNetwork = r.fromCache === false;
      if (r.status === 429) st.stopped = true;
      return r;
    },
  };
}

// Start and end with their offsets from an event page's JSON-LD, or null when it gives no time (a date-only startDate).
// The organizer blob gives end_time equal to start_time for some organizers (Dream Tea NYC: 11:00 to 11:00; the page says 11:00 to 13:00)
// and the city listing gives a date only, so the page is the source of the times.
export function ldTimes(html) {
  for (const m of String(html || "").matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let j; try { j = JSON.parse(m[1]); } catch { continue; }
    for (const x of [].concat(j, j?.["@graph"] || [])) {
      const s = String(x?.startDate || "");
      if (!/T\d{2}:\d{2}/.test(s)) continue;
      const clean = (v) => (v ? String(v).replace(/\.\d+(?=[+-]\d\d:\d\d$|Z$)/, "") : null);
      const end = /T\d{2}:\d{2}/.test(String(x.endDate || "")) ? clean(x.endDate) : null;
      return { start: clean(s), end: end && end !== clean(s) ? end : null };
    }
  }
  return null;
}

// Does a blob entry need its page for the times? No start time, no end time, or an end equal to the start.
export const needsPage = (e) => !e.start_time || !e.end_time || (e.end_date === e.start_date && e.end_time === e.start_time);

// One upcomingEvents entry -> RawItem (null for online, cancelled or undated ones).
export function eventToItem(e) {
  if (!e || e.is_online_event || e.is_cancelled || !e.start_date) return null;
  const tz = e.timezone || "America/New_York";
  const a = e.primary_venue?.address || {};
  const street = a.address_1 && /^\d/.test(a.address_1) ? [a.address_1, a.city, [a.region, a.postal_code].filter(Boolean).join(" ")].filter(Boolean).join(", ") : null;
  return {
    source_url: e.url,
    text: `${e.name || ""}. ${e.summary || ""}`.trim(),
    description: e.summary || null,
    image_url: httpUrl(e.image?.url),
    hints: {
      // an end equal to the start is no end (the blob's placeholder), so it stays empty unless the event page gives one
      start: local(e.start_date, e.start_time, tz), end: e.end_date && !(e.end_date === e.start_date && e.end_time === e.start_time) ? local(e.end_date, e.end_time, tz) : null, tz,
      venue: e.primary_venue?.name || null, address: street, city: a.city || null, state: /^[A-Z]{2}$/.test(a.region || "") ? a.region : null, title: e.name,
    },
  };
}

export default {
  name: "eventbrite",
  matches(source) {
    try { const u = new URL(source.schedule_url); return /(^|\.)eventbrite\.com$/.test(u.host) && /^\/o\//.test(u.pathname); } catch { return false; }
  },
  async fetch(source, ctx) {
    const page = await ctx.fetcher.get(source.schedule_url);
    if (!page.ok) throw new Error(page.blocked ? "blocked by robots.txt" : `HTTP ${page.status || "error"}`);
    const data = readOrganizer(page.text);
    if (!data) throw new Error("no embedded organizer data");
    const cutoff = ctx.now.getTime() - 86400000;
    const items = [];
    // one paced page reader a run, shared by every Eventbrite source of the run (ctx lives for the run)
    const pages = ctx.ebPages || (ctx.ebPages = pacedPages(ctx.fetcher));
    for (const e of data.upcomingEvents) {
      const raw = eventToItem(e);
      if (!raw || !raw.hints.start || Date.parse(raw.hints.start) < cutoff) continue;
      if (needsMatchaFilter(source) && !rawHasMatcha(raw, {})) continue;
      if (needsPage(e) && e.url) {
        const p = await pages.get(e.url);
        const t = p.ok ? ldTimes(p.text) : null;
        // a recurring event's page shows one date of the series (Dream Tea's Columbus Circle page moved on from Dec 1 to Dec 3): its times
        // count only for the same day as the blob's date
        if (t && t.start.slice(0, 10) === String(e.start_date)) { raw.hints.start = t.start; raw.hints.end = t.end; }
      }
      raw.validation = "finder"; // the organizer page prints the date: validated by the finder (validation-gate lane)
      items.push(raw);
    }
    return items;
  },
};
