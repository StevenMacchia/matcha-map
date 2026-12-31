// MATO (ma.to) venue pages.
// How MATO exposes dates: the venue page is server-rendered Next.js. Its HTML lists
// links like /event/<slug>-<dd>-<mon>-<yyyy> for upcoming and recent events (there is no
// JSON blob of events, and /api/ is disallowed in robots.txt, so we do not use it). Each
// event page carries a schema.org Event in JSON-LD with startDate (with offset), name,
// description and location.name ("@venue, City, ST"). So: venue page -> event links ->
// keep the ones dated from yesterday on -> read the JSON-LD on each event page.
// Public, no login.
import { jsonLd, metaContent, ldImage } from "../lib/html.js";
import { debug } from "../lib/log.js";

const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

// Date in a slug like "holiday-cookie-buffet-14-dec-2026" -> ms (UTC midnight) or null.
export function slugDate(slug) {
  const iso = /-(\d{4})-(\d{2})-(\d{2})$/.exec(slug);
  if (iso) return Date.UTC(+iso[1], +iso[2] - 1, +iso[3]);
  const m = /-(\d{1,2})-([a-z]{3})-(\d{4})$/.exec(slug);
  return m && MON[m[2]] ? Date.UTC(+m[3], MON[m[2]] - 1, +m[1]) : null;
}

// A venue with nothing of its own coming up gets other places' events under "Also happening in New York" (and "Similar places"): a dance party
// at Brooklyn Art Haus was listed four times as a pop-up of four matcha brands (2026-12-31). Those sections are cut before the links are read.
const OTHERS = /<h2[^>]*>\s*(?:Also happening|Similar places|Nearby|More (?:events )?in|Events in)\b[\s\S]*?(?=<h2\b|$)/gi;
// Event links on a venue page that are the venue's own, deduped, in page order.
export function eventLinks(html) {
  const seen = new Set();
  for (const m of String(html).replace(OTHERS, "").matchAll(/href="\/event\/([a-z0-9-]+)"/g)) seen.add(m[1]);
  return [...seen];
}

// schema.org offers -> "free", "$12", "$8-12" or null (the extractor reads it as price text).
export function offerPrice(offers) {
  const o = [].concat(offers || []).filter(Boolean);
  const nums = o.flatMap((x) => [x.price, x.lowPrice, x.highPrice]).map((v) => (v === undefined || v === null || v === "" ? NaN : Number(v))).filter((n) => Number.isFinite(n));
  if (!nums.length || (o[0]?.priceCurrency && o[0].priceCurrency !== "USD")) return null;
  const lo = Math.min(...nums), hi = Math.max(...nums);
  if (hi === 0) return "free";
  return lo === hi ? `$${lo}` : `$${lo}-${hi}`;
}

// What counts as matcha (shared with the city crawler, the filter below and the writer cleanup). A number may touch the word: "333Matcha".
const MATCHA_WORDS = /(?<![a-z_])(matcha|hojicha|genmaicha|usucha|koicha)\b|ceremonial[\s-]grade|ceremonial matcha/i;
export function hasMatcha(...parts) { return MATCHA_WORDS.test(parts.filter(Boolean).join(" | ")); }
export const slugHasMatcha = (s) => /matcha|hojicha|genmaicha|usucha|koicha/i.test(s);

// Pseudo sources from MATO discovery (id mato:<slug>) and sources whose kind is venue or organizer host many
// non-matcha events; for those only matcha events are kept. A missing kind means "popup" (keep everything).
export function needsMatchaFilter(source) {
  return String(source?.id || "").startsWith("mato:") || ["venue", "organizer"].includes(source?.kind);
}
// A brand's source can point at the page of a place that hosts it (Tenzo Matcha: ma.to/venue/gather_les). That place's events are the brand's
// only when they say matcha or name the brand. pageName: the venue page's own name ("Gather" from "Gather, New York: food and drink events | MATO").
const bare = (s) => String(s || "").normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "");
const PLAIN = /^(?:matcha|tea|cafe|coffee|bar|house|the|and|pop|popup|shop|club|studio|co|nyc|la|sf|dc|atl)$/;
const nameWords = (s) => String(s || "").normalize("NFKD").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !PLAIN.test(w));
export function hostPage(source, pageName) {
  const slug = bare(/\/venue\/([^/?#]+)/.exec(source?.schedule_url || "")?.[1]), brand = bare(source?.brand), page = bare(pageName);
  if (!pageName || !brand || slug === bare(source.instagram)) return false;
  if (page.includes(brand) || brand.includes(page) || (slug && (slug.includes(brand) || brand.includes(slug)))) return false;
  return !nameWords(source.brand).some((w) => nameWords(pageName).includes(w));
}
export const namesBrand = (raw, source) => { const b = bare(source?.brand); return b.length > 3 && bare(`${raw.text} ${raw.hints?.title || ""}`).includes(b); };
// RawItem -> true when its title, description, tags or venue name (or the source brand) has a matcha word.
export function rawHasMatcha(raw, source = {}) {
  return hasMatcha(raw.text, raw.description, raw.tags, raw.hints?.title, raw.hints?.venue, source.brand);
}

// The town a street line names: "1283 NW Maynard Rd, Cary, NC" -> {city: "Cary", state: "NC"}. MATO's addressLocality is the metro
// the listing sits under (Raleigh for Cary, Sacramento for Elk Grove), so the street line wins and the locality is only the fallback.
// Needs a street part before the town (two commas), so "Main St, CA" names no town.
export function streetPlace(street) {
  const m = /^[^,]+,(?:[^,]+,)*\s*([A-Za-z][A-Za-z .'-]*?)\s*,\s*([A-Z]{2})(?:\s+\d{5}(?:-\d{4})?)?\s*(?:,\s*(?:US|USA|United States))?\s*$/.exec(String(street || "").trim());
  return m && !/^\d/.test(m[1]) ? { city: m[1].replace(/\s+/g, " ").trim(), state: m[2] } : null;
}

// Place hints of a JSON-LD location: town from the street line, else the locality; state from the street line, else "@Venue, City, ST".
export function ldPlace(loc) {
  const a = loc?.address && typeof loc.address === "object" ? loc.address : { streetAddress: typeof loc?.address === "string" ? loc.address : "" };
  const street = String(a.streetAddress || "").trim();
  const sp = streetPlace(street);
  const named = /,\s*([^,]+),\s*([A-Z]{2})\s*$/.exec(String(loc?.name || ""));
  const first = street.split(",")[0].trim();
  return {
    city: sp?.city || (a.addressLocality ? String(a.addressLocality).trim() : null) || named?.[1]?.trim() || null,
    state: sp?.state || (/^[A-Z]{2}$/.test(a.addressRegion || "") ? a.addressRegion : null) || named?.[2] || null,
    address: /^\d/.test(first) && street ? street : null,
  };
}

// The place hints the adapter passes: the town and state only when the street line names them, and the street address. Never the metro
// locality: with no town in the street line, the extractor's own fallbacks (address, venue, source) place the event better than MATO's
// metro does (Bellevue stays Bellevue, not Seattle; Fredericksburg stays Fredericksburg, not Washington).
const placeHints = (loc) => {
  const a = loc?.address && typeof loc.address === "object" ? loc.address : { streetAddress: typeof loc?.address === "string" ? loc.address : "" };
  const sp = streetPlace(a.streetAddress);
  const p = ldPlace(loc);
  return { ...(sp ? { city: sp.city, state: sp.state } : {}), ...(p.address ? { address: p.address } : {}) };
};

// JSON-LD Event -> RawItem (or null). venueImage is the venue page avatar, used only when the event has no image.
export function eventToRaw(ld, url, venueImage = null) {
  if (!ld || ld["@type"] !== "Event" || !ld.startDate) return null;
  if (/Cancel/i.test(ld.eventStatus || "")) return null;
  const norm = (s) => (s ? String(s).replace(/\.\d+(?=[+-]\d\d:\d\d$|Z$)/, "") : null);
  return {
    source_url: url,
    text: `${ld.name || ""}. ${ld.description || ""}`.trim(),
    description: ld.description || null,
    image_url: ldImage(ld.image) || venueImage || null,
    price_hint: offerPrice(ld.offers),
    tags: [].concat(ld.keywords || []).join(" ") || null,
    hints: { start: norm(ld.startDate), end: norm(ld.endDate), venue: ld.location?.name || null, title: ld.name || null, ...placeHints(ld.location) },
  };
}

export default {
  name: "mato",
  matches(source) {
    try { return new URL(source.schedule_url).host === "ma.to"; } catch { return false; }
  },
  async fetch(source, ctx) {
    const page = await ctx.fetcher.get(source.schedule_url);
    if (!page.ok) throw new Error(page.blocked ? "blocked by robots.txt" : `HTTP ${page.status || "error"}`);
    const og = metaContent(page.text, "og:image");
    const venueImage = og && !/mato-logo/.test(og) ? og : null;
    const host = hostPage(source, String(metaContent(page.text, "og:title") || "").split(/, |: | \| /)[0]);
    const cutoff = ctx.now.getTime() - 86400000;
    const slugs = eventLinks(page.text).filter((s) => { const d = slugDate(s); return d === null || d >= cutoff; });
    const items = [];
    for (const s of slugs) {
      const url = `https://ma.to/event/${s}`;
      const r = await ctx.fetcher.get(url);
      if (!r.ok) { debug("mato event failed", url, r.status); continue; }
      const raw = eventToRaw(jsonLd(r.text).find((x) => x["@type"] === "Event"), url, venueImage);
      // The event page's JSON-LD prints the date: validated by the finder (validation-gate lane).
      if (raw && host && !rawHasMatcha(raw) && !namesBrand(raw, source)) continue;
      if (raw && (!needsMatchaFilter(source) || rawHasMatcha(raw, source))) items.push({ ...raw, validation: "finder" });
    }
    return items;
  },
};
