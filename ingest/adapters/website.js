// Generic brand page: fetch it, strip to text, hand each line with a date to the extractor.
import { htmlToLines, metaContent, httpUrl } from "../lib/html.js";
import { findDates, refDate } from "../lib/extract.js";
import { tzFor } from "../lib/tz.js";

// A page has no post date, so a relative day on it ("this weekend", "this Saturday & Sunday", "tomorrow") cannot be placed: read against
// today it turns an old card into a new event every week. On 2026-12-01 the Village District's August card ("Saiko Matcha will be having a
// pop-up ... this Saturday & Sunday") had put Saiko on the map for Nov 29, Dec 5 and Dec 6, dates neither its page nor Saiko's own site printed.
// So only a line with an explicit date (a month and day, or a numeric date) is read, and every item carries noRelative for the extractor.
const RELATIVE = new Set(["rel", "weekday", "weekend"]);
export const explicitDate = (line, ref) => findDates(line, ref).some((g) => !RELATIVE.has(g.kind));

// Lines of a page that mention an explicit date; short lines borrow the line before as context.
export function dateLines(html, now, source) {
  const tz = tzFor({ city: source.home_city, state: source.home_state }) || "America/New_York";
  const ref = refDate(now, tz);
  const lines = htmlToLines(html);
  const out = [];
  const seen = new Set();
  lines.forEach((l, i) => {
    if (l.length > 700 || !explicitDate(l, ref)) return;
    const text = l.length < 40 && i > 0 ? `${lines[i - 1]} ${l}` : l;
    if (seen.has(text)) return;
    seen.add(text);
    out.push(text);
  });
  return out.slice(0, 40);
}

export default {
  name: "website",
  matches: (source) => source.schedule_kind === "website" && !!(source.schedule_url || source.website),
  async fetch(source, ctx) {
    const url = source.schedule_url || source.website;
    const r = await ctx.fetcher.get(url);
    if (!r.ok) throw new Error(r.blocked ? "blocked by robots.txt" : `HTTP ${r.status || "error"}`);
    const lines = dateLines(r.text, ctx.now, source);
    // The page photo belongs to the event only when the page is about one or two dates; a long schedule has no single picture.
    const og = lines.length && lines.length <= 2 ? metaContent(r.text, "og:image") : null;
    const image_url = httpUrl(og);
    return lines.map((text) => ({ source_url: url, text, maxAheadDays: 60, image_url, noRelative: true }));
  },
};
