// A brand's own site that draws its schedule from a public JSON of Google Calendar events: {events: [{summary, location, start:
// {dateTime | date, timeZone}, end}]}. Used by a source row with adapter "gcaljson".
// Hami Cafe, Nashville (read 2026-12-24): https://thehamicafe.com/.netlify/functions/calendar-events, allowed by the site's robots.txt.
// Each row prints the stop's name, street address, start and end. calendar.google.com itself is never read (its robots.txt shuts it).
import { zonedIso, tzFor } from "../lib/tz.js";
import { parseAddress } from "../lib/extract.js";

export const WINDOW_DAYS = 45;

export function calendarToRaw(json, source, now = new Date()) {
  const out = [];
  for (const e of json?.events || []) {
    const st = e.start || {}, day = /^\d{4}-\d{2}-\d{2}$/.test(st.date || "") ? st.date : null;
    const from = Date.parse(st.dateTime || (day ? `${day}T12:00:00Z` : ""));
    if (!Number.isFinite(from) || !e.location || e.status === "cancelled") continue;
    if (from < now.getTime() - 86400000 || from > now.getTime() + WINDOW_DAYS * 86400000) continue;
    const a = parseAddress(e.location), city = a?.city || source.home_city, state = a?.state || source.home_state;
    const tz = st.timeZone || tzFor({ city, state }) || "America/New_York";
    // "Madelow, 2009 Belmont Blvd, Nashville, TN 37212, USA": what stands before the street is the place's name.
    const lead = /^([^,\d][^,]*),/.exec(e.location)?.[1]?.trim() || null;
    // "Midnight Lady x Hami" is a stop at Midnight Lady: the brand's own name is not part of the place.
    const own = source.brand.split(" ")[0].replace(/[^\p{L}\d]/gu, ""), stop = String(e.summary || "").replace(new RegExp(`\\s+x\\s+${own}\\b.*$`, "i"), "").trim();
    const venue = lead || stop || null;
    const [y, mo, d] = (day || "").split("-").map(Number);
    out.push({
      source_url: source.website || source.schedule_url, text: `${source.brand}${source.category === "matcha" ? " matcha" : ""} pop-up: ${e.summary || lead || ""}. ${e.location}`, handle: source.instagram || null,
      hints: {
        start: day ? zonedIso(tz, y, mo, d, 0, 0) : st.dateTime, end: day ? null : e.end?.dateTime || null, all_day: !!day, tz,
        venue, address: a?.address || null, city, state, title: `${source.brand} at ${venue}`,
      },
    });
  }
  return out;
}

export default {
  name: "gcaljson",
  matches: (source) => source.adapter === "gcaljson" && !!source.schedule_url,
  async fetch(source, ctx) {
    const r = await ctx.fetcher.get(source.schedule_url);
    if (!r.ok) throw new Error(r.blocked ? "blocked by robots.txt" : `HTTP ${r.status || "error"}`);
    return calendarToRaw(JSON.parse(r.text), source, new Date(ctx.now || Date.now()));
  },
};
