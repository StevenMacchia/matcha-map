// npm run pages: write the static, indexable layer into site/: one page per city (site/city/<st>/<slug>/), one per brand
// (site/brand/<handle>/), sitemap.xml, robots.txt, and the SEO head of the home page. Runs at the end of `npm run ingest`
// (never from watch). The pages load no map; they link into the app with ?city=, ?event= and ?brand=.
import { loadRegulars, liveRegulars, notYetDated, regularsOfCity, regularsOfBrand, regularsHtml } from "./regulars.js";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { SITE_URL, INSTAGRAM_HANDLE, INSTAGRAM_URL } from "./site-url.js";
import { readSiteShops } from "../ingest/lib/site-shops.js";
import { shopImageRefs } from "../ingest/lib/shops/image-refs.js";
import { brandOf as cleanBrand, placeOf } from "../ingest/lib/names.js";
import { tzForPlace } from "../ingest/lib/tz.js";
import { skylineFile, skylineHtml, SKY_KEYS } from "./city-v2.js";
import { cityBodyEditorial, moreShopsHtml, notChain } from "./city-editorial.js";
import { mattieInline } from "./city-assets.js";
import { drinkSvg, whatTheyPour, cleanDrink } from "./social/drinks.js";
import { sitemapFiles, writeSitemaps, readState, patchState, updateRegistry, writeRedirects, dirsWithIndex, UPDATED, WIN, hashInput, hashInputLegacy, unsign, hash12, dayText, subHash, wordsOutside, MIN_WORDS } from "./seo-lib.js";
// a brand's follower count beside its name on a city page ("12.3k followers"): it changes by the day and is not the page's content
const FOLLOWERS_SPAN = / <span class="pg-dim">[0-9.]+[km]? followers<\/span>/g;
import { pagedNow } from "../ingest/lib/classday.js"; // what the pages publish: every event, an unvalidated one marked unconfirmed, a class only on its day (owner 2026-12-03; data/KINDS.md)
import { staticHref, writeStatic } from "./gen-static-css.js"; // the static pages' own stylesheet (speed pass 3), not the map app's style.css

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// 2026-11-27: the new city look weighs 29.6 MB for all pages (was 24.0); Cloudflare Pages caps files, not total bytes.
// 2026-12-05: 60 MB. The brand About sections and every verified place on the city pages took the set to about 40.6 MB, past 90% of
// the old 45 MB, where the guard starts dropping brand pages with no events and no city (1,682 noindex pages would have gone to 301s).
export const LIMITS = { files: 20000, bytes: 60 * 1024 * 1024 };
export const NEAR_KM = 25; // a pop-up or shop this close belongs to the city
export const NEARBY_KM = 64; // 40 miles: the Nearby section and the index rule reach this far
export const NEAR_CITY_KM = 161; // 100 miles: how far an indexed page looks for an indexed city to name under "Nearby cities"
export const NEARBY_MAX = 12;
export const STATE_NAMES = { AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "Washington, DC", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming" };
export const stateHref = (st) => `state/${String(st).toLowerCase()}/`;
const KM_PER_MI = 1.609344;

export const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const norm = (s) => String(s || "").toLowerCase().replace(/\./g, "").replace(/[^a-z0-9]+/g, " ").trim();
export const handleSlug = (h, fallback) => String(h || "").replace(/^@/, "").toLowerCase().replace(/[^a-z0-9._-]/g, "") || String(fallback || "").toLowerCase().replace(/[^a-z0-9._-]/g, "");
export const cityPath = (c) => `city/${c.state.toLowerCase()}/${c.slug}/`;
const safeUrl = (u) => (typeof u === "string" && /^https?:\/\//i.test(u) ? u : "");
const cityKey = (c) => c.state + "/" + c.slug;

export function km(a, b) {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

// ---- time ----
export function dayKey(ms, tz) {
  try { return new Intl.DateTimeFormat("en-CA", { timeZone: tz || "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).format(ms); }
  catch { return new Date(ms).toISOString().slice(0, 10); }
}
const keyDate = (k) => new Date(k + "T12:00:00Z");
const addKey = (k, n) => new Date(keyDate(k).getTime() + n * 864e5).toISOString().slice(0, 10);
export function dayLabel(k) { return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "short", day: "numeric" }).format(keyDate(k)); }
function clock(ms, tz) {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: tz || "UTC", hour: "numeric", minute: "2-digit", hour12: true }).formatToParts(ms);
  const g = (t) => (p.find((x) => x.type === t) || {}).value || "";
  const period = g("dayPeriod").replace(/\s/g, "");
  return { hour: g("hour"), minute: g("minute"), period, text: g("minute") === "00" ? `${g("hour")} ${period}` : `${g("hour")}:${g("minute")} ${period}`, zero: g("hour") === "12" && g("minute") === "00" && period === "AM" };
}
export function timeText(e, tz) {
  const zone = e.tz || tz;
  const st = Date.parse(e.start);
  if (e.all_day || isNaN(st)) return "All day";
  const a = clock(st, zone);
  if (a.zero) return "Time not posted";
  if (!e.end || isNaN(Date.parse(e.end))) return a.text;
  const en = Date.parse(e.end);
  if (en <= st) return a.text; // zero-length or backwards range: one time, never "11-11 AM"
  const b = clock(en, zone);
  if (b.text === a.text) return a.text;
  const left = a.period === b.period ? (a.minute === "00" ? a.hour : `${a.hour}:${a.minute}`) : a.text;
  return `${left}\u2013${b.text}`;
}
// Saturday and Sunday of the current weekend as day keys (the coming one on a weekday; the rest of it on a weekend day).
export function weekendKeys(todayKey) {
  const dow = keyDate(todayKey).getUTCDay();
  if (dow === 0) return [addKey(todayKey, -1), todayKey];
  const sat = addKey(todayKey, 6 - dow);
  return [sat, addKey(sat, 1)];
}

// ---- the weekend window (gen-weekend.js re-exports these) ----
export const SUNDAY_CUTOFF_HOUR = 20; // from 8 pm Sunday local time, "this weekend" means the next one
export const addDays = addKey;
function localHour(ms, tz) {
  try { return Number(new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hour12: false }).format(ms)) % 24; } catch { return 12; }
}
// Friday, Saturday and Sunday (day keys, venue-local) of the weekend to show. Mon-Thu: the coming one. Fri-Sun: the one under way,
// until 8 pm Sunday, then the next.
export function weekendWindow(nowMs, tz = "America/New_York") {
  const today = dayKey(nowMs, tz);
  const dow = keyDate(today).getUTCDay(); // 0 = Sunday
  let fri;
  if (dow >= 1 && dow <= 4) fri = addDays(today, 5 - dow);
  else if (dow === 5) fri = today;
  else if (dow === 6) fri = addDays(today, -1);
  else fri = addDays(today, -2);
  const next = dow === 0 && localHour(nowMs, tz) >= SUNDAY_CUTOFF_HOUR;
  if (next) fri = addDays(fri, 7);
  return { today, keys: [fri, addDays(fri, 1), addDays(fri, 2)], next };
}
// Does the event fall in the window: it starts on one of the days, or began earlier and runs into the first.
export function inWindow(e, keys, tz) {
  const zone = e.tz || tz;
  const st = Date.parse(e.start);
  if (isNaN(st)) return false;
  const k = dayKey(st, zone);
  if (keys.includes(k)) return true;
  const en = e.end && !isNaN(Date.parse(e.end)) ? Date.parse(e.end) : NaN;
  return k < keys[0] && !isNaN(en) && dayKey(en, zone) >= keys[0];
}
const shortMonthDay = (k) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" }).format(keyDate(k));
export const windowText = (keys) => `${shortMonthDay(keys[0])} to ${shortMonthDay(keys[2])}`;

// ---- events ----
export function isUpcoming(e, nowMs) {
  if (e.status === "cancelled") return false;
  const st = Date.parse(e.start);
  if (isNaN(st)) return false;
  const en = e.end && !isNaN(Date.parse(e.end)) ? Date.parse(e.end) : st + (e.all_day ? 864e5 : 3 * 36e5);
  return en >= nowMs;
}
export const isApprox = (e) => e.approx === true || (e.geocode_source === "none" && !e.address);

// The city an event belongs to: the listed city of that name in that state, else the nearest listed city in the state within 25 km.
export function makeCityLocator(cities) {
  const byName = new Map();
  for (const c of cities) byName.set(`${c.state}|${norm(c.name)}`, c);
  return (e) => {
    const hit = byName.get(`${e.state}|${norm(e.city)}`);
    if (hit) return hit;
    if (e.lat == null || e.lng == null || !isFinite(e.lat) || !isFinite(e.lng)) return null;
    let best = null, bd = NEAR_KM;
    for (const c of cities) {
      if (c.state !== e.state) continue;
      const d = km(c, e);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  };
}

export function eventLink(e) {
  const p = e.posts || {};
  return safeUrl(p.instagram) || safeUrl(p.tiktok) || safeUrl(p.other) || safeUrl(e.source_url);
}
const imgUrl = (e) => (e.image && (e.image.local ? `${SITE_URL}/${e.image.local}` : safeUrl(e.image.url))) || safeUrl(e.image_url) || "";

// A brand's name as a title carries it (2026-12-10, audit item 6): the part before any "|" of an Instagram bio, no emoji or symbols, no
// "@handle", no trailing "Pop-Up", and a name set all in capitals in title case. The name itself, never a new word.
export function titleName(raw) {
  const orig = String(raw || "").trim();
  let s = orig.split(/\s+[|•·]\s+/)[0];
  s = s.replace(/\(\s*@[\w.]+\s*\)/g, " ").replace(/(^|\s)@[\w.]+/g, " ");
  s = s.replace(/[\p{Extended_Pictographic}\p{So}\p{Sk}\p{Co}\u200d\ufe0e\ufe0f\u20e3]/gu, " ");
  s = s.replace(/\s+/g, " ").trim().replace(/[\s\-–—:,]*\bpop[\s-]?ups?$/i, "");
  s = s.replace(/^[\s\-–—:,.!*~_+]+|[\s\-–—:,!*~_+]+$/g, "").replace(/\s+/g, " ").trim();
  if (/\s/.test(s) && s === s.toUpperCase() && s.replace(/[^\p{L}]/gu, "").length > 6) s = s.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (m, a, c) => a + c.toUpperCase());
  return s; // "" when nothing but emoji and handles was left: the caller falls back
}
// "<name> matcha pop-ups", without "matcha" twice when the name already ends in it ("Glimpse Matcha pop-ups")
export const withMatcha = (name, rest) => `${name}${/matcha$/i.test(name) ? "" : " matcha"} ${rest}`;
export function brandNameOf(e, srcById) { return e.brand || (srcById.get(e.source_id) || {}).brand || "A matcha brand"; }
export function eventHandle(e, srcById) {
  const s = srcById.get(e.source_id);
  return handleSlug(e.handle || (s && s.instagram), s && s.id);
}

// ---- JSON-LD ----
const FREE = /^\s*(free|free entry|free admission|no cover|no charge)\s*[.!]?\s*$/i;
export const isFree = (e) => typeof e.price === "string" && FREE.test(e.price);
// A price as the post states it in dollars, for an event in the US (2026-12-10): "$8" -> { price }, "$5–10" -> { low, high },
// "from $18" -> { low }. Anything else ("$10 + tax", "pay what you can") gives nothing: no offer is written from a guess.
const AMT = "(\\d{1,4}(?:\\.\\d{1,2})?)";
export function priceOf(e) {
  const p = typeof e.price === "string" ? e.price.replace(/\s+/g, " ").trim().replace(/\.$/, "") : "";
  if (!p || (e.country && e.country !== "US")) return null;
  let m = new RegExp(`^\\$ ?${AMT}$`).exec(p);
  if (m) return { price: m[1] };
  m = new RegExp(`^\\$ ?${AMT} ?[–—-] ?\\$? ?${AMT}$`).exec(p);
  if (m && +m[2] > +m[1]) return { low: m[1], high: m[2] };
  m = new RegExp(`^from \\$ ?${AMT}$`, "i").exec(p);
  return m ? { low: m[1] } : null;
}
const imgObj = (url, size) => {
  const o = { "@type": "ImageObject", url };
  if (size && Number(size.width) > 0 && Number(size.height) > 0) { o.width = Number(size.width); o.height = Number(size.height); }
  return o.width ? o : url;
};
// The one picture an Event carries: its drawn scene (site/art/events/<id>.svg, with the size the SVG declares), else the
// drawn site card. Never a photo: only events without a downloaded photo get a scene (tools/illustrate/run.js needsArt). artOf(id) -> { width, height } | true | falsy.
export function eventImage(e, artOf) {
  const a = artOf ? artOf(e.id) : null;
  if (a) return imgObj(`${SITE_URL}/art/events/${e.id}.svg`, a);
  return imgObj(`${SITE_URL}/og.png`, { width: 1200, height: 630 });
}
// One plain sentence from held fields only: "<Brand> matcha pop-up at <venue>, <city>, <day>, <time>."
export function eventSentence(e, brand) {
  const approx = isApprox(e);
  const city = e.city || e.state || "";
  const st = Date.parse(e.start);
  const day = isNaN(st) ? "" : dayLabel(dayKey(st, e.tz || "America/New_York"));
  const t = e.all_day ? "all day" : timeText(e, e.tz);
  const bits = [approx || !e.venue ? "" : e.venue, city, day, /^time not posted$/i.test(t) ? "" : t].filter(Boolean);
  return `${brand} matcha pop-up ${approx || !e.venue ? "in" : "at"} ${bits.join(", ")}.`.replace(/\s+/g, " ");
}
// ctx: { brand, insta, website, brandPage, art } (website and brandPage are absolute URLs when held; art is artOf for eventImage).
// id -> { width, height } as the SVG declares them (true when it declares none), for every drawn scene on disk.
export function eventArtSizes(dir) {
  const m = new Map();
  if (!fs.existsSync(dir)) return m;
  for (const n of fs.readdirSync(dir)) {
    if (!n.endsWith(".svg")) continue;
    const head = fs.readFileSync(path.join(dir, n), "utf8").slice(0, 600);
    const w = /<svg[^>]*\swidth="(\d+)"/.exec(head), h = /<svg[^>]*\sheight="(\d+)"/.exec(head);
    m.set(n.slice(0, -4), w && h ? { width: +w[1], height: +h[1] } : true);
  }
  return m;
}
export function eventLd(e, ctx) {
  const approx = isApprox(e);
  const place = { "@type": "Place", name: approx || !e.venue ? [e.city, e.state].filter(Boolean).join(", ") : e.venue };
  const cc = /^[A-Z]{2}$/.test(String(e.country || "")) ? e.country : "US"; // an event abroad names its own country (international lane, rung 4)
  const addr = { "@type": "PostalAddress", addressCountry: cc };
  if (e.city) addr.addressLocality = e.city;
  if (e.state) addr.addressRegion = e.state;
  if (!approx && e.address) addr.streetAddress = e.address;
  if (!approx && (cc === "US" ? /^\d{5}(-\d{4})?$/.test(String(e.zip || "")) : /^[A-Za-z0-9][A-Za-z0-9 -]{1,9}$/.test(String(e.zip || "").trim()))) addr.postalCode = String(e.zip).trim();
  place.address = addr;
  if (!approx && typeof e.lat === "number" && typeof e.lng === "number" && isFinite(e.lat) && isFinite(e.lng)) place.geo = { "@type": "GeoCoordinates", latitude: e.lat, longitude: e.lng };
  // the pop-up brand: its own site, else its page here, else its Instagram; sameAs its Instagram when held
  const insta = safeUrl(ctx.insta) || safeUrl(e.links && e.links.instagram);
  const orgUrl = safeUrl(ctx.website) || safeUrl(e.links && e.links.website) || safeUrl(ctx.brandPage) || insta;
  const org = () => { const o = { "@type": "Organization", name: ctx.brand }; if (orgUrl) o.url = orgUrl; if (insta && insta !== orgUrl) o.sameAs = [insta]; return o; };
  const ld = {
    "@type": "Event",
    name: e.title || `${ctx.brand} matcha pop-up`,
    startDate: e.all_day ? String(e.start).slice(0, 10) : e.start,
    eventStatus: e.status === "cancelled" ? "https://schema.org/EventCancelled" : "https://schema.org/EventScheduled",
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    location: place,
    performer: org(),
    organizer: org(),
  };
  // endDate: the end we hold; an all-day pop-up with none ends on its own calendar day; a timed one with none gets no made-up hour
  if (e.end && (e.all_day || Date.parse(e.end) > Date.parse(e.start))) ld.endDate = e.all_day ? String(e.end).slice(0, 10) : e.end;
  else if (e.all_day) ld.endDate = ld.startDate;
  if (isFree(e)) {
    ld.isAccessibleForFree = true;
    ld.offers = { "@type": "Offer", price: "0", priceCurrency: "USD", availability: "https://schema.org/InStock" };
    if (eventPageId(e)) ld.offers.url = `${SITE_URL}/e/${e.id}/`;
    const seen = /^\d{4}-\d{2}-\d{2}/.exec(String(e.first_seen || ""));
    if (seen) ld.offers.validFrom = seen[0];
  } else {
    // a posted price (2026-12-10): the amount, the currency and the event page; no availability, which the post does not state
    const pr = priceOf(e);
    if (pr) {
      ld.offers = pr.price ? { "@type": "Offer", price: pr.price, priceCurrency: "USD" } : { "@type": "AggregateOffer", lowPrice: pr.low, priceCurrency: "USD", ...(pr.high ? { highPrice: pr.high } : {}) };
      if (eventPageId(e)) ld.offers.url = `${SITE_URL}/e/${e.id}/`;
    }
  }
  // the event page's share card first when it has one (ctx.png, 1200x630, tools/og-events.js), then the scene or the site card
  ld.image = ctx.png ? [imgObj(ctx.png, { width: 1200, height: 630 }), eventImage(e, ctx.art)] : [eventImage(e, ctx.art)];
  ld.description = eventSentence(e, ctx.brand);
  return ld;
}
// A page's lastmod: the newest day any of its events was seen, capped at the data's own date (never in the future).
export const seenDay = (e) => { const d = String(e.last_seen || e.first_seen || "").slice(0, 10); return /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(d) ? d : ""; };
export const newestDay = (events, cap) => events.map(seenDay).filter((d) => d && d <= cap).sort().pop() || cap;
export const eventPageId = (e) => (e.id && /^[a-z0-9]{6,32}$/i.test(e.id) ? e.id : "");
// Which pop-ups have a page at /e/<id>/ (tools/gen-event-pages.js keepsPage, docs/SEO-RULES.md rule 3): upcoming, or ended within
// PAST_DAYS, never cancelled. Lives here so the city, brand and weekend pages link exactly the event pages that exist.
export const PAST_DAYS = 120;
export function keepsEventPage(e, nowMs) {
  if (!e || e.status === "cancelled" || !eventPageId(e)) return false;
  const st = Date.parse(e.start);
  if (isNaN(st)) return false;
  return isUpcoming(e, nowMs) || st >= nowMs - PAST_DAYS * 864e5;
}
// A link to a pop-up's own page that says what it is: the brand and the day ("Glimpse Matcha, Sat Dec 13"), never "Details".
export const eventPageLink = (e, brand, tz) => `<a href="/e/${esc(e.id)}/">${esc(`${brand}, ${shortDayOf(e, tz)}`)}</a>`;
export const ldScript = (obj) => `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, "\\u003c")}</script>`;

// ---- html ----
// The follow line under every page's footer: our own Instagram, a few words, a plain link (seo-lib hashes plain pages without it, so adding it moved no lastmod).
export const FOLLOW_HTML = `<p class="pg-follow">Follow <a href="${INSTAGRAM_URL}" rel="noopener">@${INSTAGRAM_HANDLE}</a> on Instagram for <span>new pop-ups.</span></p>`;
export const CITY_CSS_V = 4; // bump when site/city.css changes (the file is cached)
export const EDITORIAL_V = 6; // bump when site/city-assets/editorial.css, motion.css or reveal.js change (cached a day, site/_headers)
const CSP = "default-src 'none'; script-src 'self' https://static.cloudflareinsights.com; style-src 'self'; font-src 'self'; img-src 'self' https: data:; base-uri 'self'; form-action 'none'; manifest-src 'self'; connect-src 'self' https://cloudflareinsights.com";

// image: a page's own share card (a city card from `npm run weekend`); the site card otherwise.
// seo: the page's data summary for the gate ("u1 s0 b2 n3"), written on <html> as data-seo (docs/SEO-RULES.md, rule 1).
// mapHref: where the header's "Open the map" goes; "/" unless a page says (a city page sends it to its own city, tagged, docs/METRICS.md).
// look "editorial": a city page in direction A (tools/city-editorial.js): its own fonts, stylesheet and motion from /city-assets/, no
// map-app CSS, light only; hero: the map crop to preload (the page's largest picture).
export function shell({ title, desc, canonical, ld = [], body, image, noindex = false, seo = "", tpl2 = false, foot = "", mapHref = "/", look = "", hero = "" }) {
  const og = image || `${SITE_URL}/og.png`;
  const ed = look === "editorial";
  return `<!doctype html>
<html lang="en" class="pg"${seo ? ` data-seo="${esc(seo)}"` : ""}${tpl2 ? ' data-tpl="2"' : ""}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<script defer src="/metrics.js"></script>
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(canonical)}">
${noindex ? '<meta name="robots" content="noindex,follow">\n' : ""}<meta name="color-scheme" content="light">
${noindex ? "" : `<meta name="theme-color" content="#FBF6EA">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
`}<link rel="icon" type="image/png" sizes="32x32" href="/icons/favicon-32.png">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Matcha Map">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:image" content="${esc(og)}">
${noindex ? "" : `<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
`}<meta name="twitter:card" content="summary_large_image">
${noindex ? "" : `<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${esc(og)}">
`}${ed ? `<link rel="preload" href="/city-assets/fonts/instrument-sans.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/city-assets/fonts/fraunces-italic.woff2" as="font" type="font/woff2" crossorigin>
${hero ? `<link rel="preload" href="${hero}" as="image" fetchpriority="high">\n` : ""}<link rel="stylesheet" href="/city-assets/editorial.css?v=${EDITORIAL_V}">
<link rel="stylesheet" href="/city-assets/motion.css?v=${EDITORIAL_V}">
<script src="/city-assets/reveal.js?v=${EDITORIAL_V}" defer></script>
` : `<script src="/theme.js"></script>
<link rel="preload" href="/fonts/mplus-rounded-1c-latin-500.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/mplus-rounded-1c-latin-700.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/mplus-rounded-1c-latin-800.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${staticHref()}">
${tpl2 ? `<link rel="stylesheet" href="/city.css?v=${CITY_CSS_V}">\n` : ""}`}${ld.map(ldScript).join("\n")}
</head>
${ed ? `<body class="ed">
<header class="top" data-boiler><a class="sig" href="/"><svg viewBox="0 0 64 64" aria-hidden="true"><use href="/city-assets/mattie.svg#m-happy"/></svg><span>Matcha Map</span></a><a class="topmap" href="${mapHref}">Open the map</a></header>
<main>` : `<body class="pg">
<header class="pg-top" data-boiler><a class="pg-home" href="/"><svg class="pg-mark" viewBox="0 0 64 64" aria-hidden="true"><use href="/characters.svg#m-base"/></svg><span>Matcha Map</span></a><a class="pg-map" href="${mapHref}">Open the map</a></header>
<main class="pg-main">`}
${body}
</main>
<footer class="${ed ? "foot" : "pg-foot"}" data-boiler><p>${foot ? esc(foot) : "Matcha Map is a free map of matcha pop-ups across America. Map data \u00a9 OpenStreetMap contributors."}</p>${FOLLOW_HTML}</footer>
</body>
</html>
`;
}

const mapLink = (q, text) => `<a class="pg-btn" href="/?${q}">${esc(text || "See on the map")}</a>`;

// ctx: { tz, heading, brandHandle, day, brand, nowMs, pageOnly }. With nowMs, a pop-up that has its own page links it by brand and day
// (2026-12-10: 860 of 1,290 event pages had no link from any page). pageOnly (brand pages): the page link replaces "See on the map"
// (/?event= is the home page under another address); a pop-up without a page keeps the map link.
function eventCard(e, ctx) {
  const place = isApprox(e) || !e.venue ? "Place not posted yet" : e.venue + (e.address ? ` \u00b7 ${e.address}` : "");
  const menu = Array.isArray(e.menu) && e.menu.length ? `<p class="pg-menu">Menu: ${esc(e.menu.slice(0, 8).join(", "))}</p>` : "";
  const link = eventLink(e);
  // UX audit 2026-12-10, item 9: "check the post" is said once in the section's subtitle; an unconfirmed row keeps three quiet words
  const note = e.confidence === "unsure" ? `<p class="pg-note">Date not confirmed</p>` : "";
  const head = ctx.brandHandle ? `<a href="/brand/${esc(ctx.brandHandle)}/">${esc(ctx.heading)}</a>` : esc(ctx.heading);
  const page = ctx.nowMs != null && keepsEventPage(e, ctx.nowMs) ? eventPageLink(e, ctx.brand || ctx.heading, ctx.tz) : "";
  // ctx.thumb(e) (brand pages, design round 2026-12-13, D2): the row's picture; the row then reads as the app's list row
  const th = ctx.thumb ? ctx.thumb(e) : "";
  return `<li class="pg-ev${ctx.row ? " pg-row" : ""}">${th}
<h3>${head}</h3>
<p class="pg-when">${ctx.day ? esc(ctx.day) + " \u00b7 " : ""}${esc(timeText(e, ctx.tz))}</p>
<p class="pg-where">${esc(place)}</p>
${menu}${note}
<p class="pg-links">${page ? page + " " : ""}${link ? `<a href="${esc(link)}" rel="noopener">See the post</a>` : ""}${page && ctx.pageOnly ? "" : mapLink("event=" + encodeURIComponent(e.id))}</p>
</li>`;
}

function groupByDay(items, tzOf, todayKey) {
  const groups = [];
  for (const it of items) {
    let k = dayKey(Date.parse(it.e.start), it.e.tz || tzOf);
    // No "Today" in a static page: it is wrong after midnight. Weekday and date only; relative words belong to client code.
    const label = k < todayKey ? "Started earlier, still on" : dayLabel(k);
    if (k < todayKey) k = "0";
    const g = groups[groups.length - 1];
    if (g && g.k === k) g.items.push(it); else groups.push({ k, label, items: [it] });
  }
  return groups;
}

const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const andList = (a) => (a.length < 3 ? a.join(" and ") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]);
const NEARBY_MI = Math.round(NEARBY_KM / KM_PER_MI); // 40
const NEAR_MI = Math.floor(NEAR_KM / KM_PER_MI); // 15
const miText = (kmv) => { const m = Math.max(1, Math.round(kmv / KM_PER_MI)); return `${m} ${m === 1 ? "mile" : "miles"}`; };
const followersText = (n) => { n = Number(n); if (!isFinite(n) || n <= 0) return ""; const r = (v) => String(Math.round(v * 10) / 10).replace(/\.0$/, ""); return `${n >= 1e6 ? r(n / 1e6) + "m" : n >= 1e3 ? r(n / 1e3) + "k" : String(Math.round(n))} followers`; };
const clip = (s, n) => (s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, "").replace(/[,;:\s]+$/, "") + "…");
// UPDATED stands in for the "Updated" date while a page is hashed, so the date alone never moves a lastmod; WIN is the same for the
// rolling weekend window ("Nov 27 to Nov 29"), a date that moves every week on every page (both in seo-lib.js).

const shortDay = (k) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" }).format(keyDate(k)).replace(",", "");
export const shortDayOf = (e, tz) => shortDay(dayKey(Date.parse(e.start), e.tz || tz));
const listJoin = (a) => (a.length < 2 ? a.join("") : a.join(" and "));

// The sentence under the lead. The counts live in the lead; this names the next pop-up.
export function cityIntro(c, ups, tz) {
  if (!ups.length) return "";
  const next = ups[0];
  const where = next.e.venue && !isApprox(next.e) ? " at " + next.e.venue : "";
  return `The next one is ${next.brand} on ${shortDayOf(next.e, tz)}${where}.`;
}

// ---- index or noindex (docs/SEO-CITY-PAGES.md section 4) ----
// (docs/SEO-RULES.md, rule 1). A city page is indexable when it has at least one upcoming pop-up matched to the city, OR at least three
// verified shops within 25 km. Until 2026-12-06 one shop, two brands based there with a picture, or pop-ups within 64 km in three other
// cities earned an index too: 984 of 2,420 city pages were indexable, about 880 of them on shops alone (244 on a single shop that the
// neighbouring cities' pages named as well), and Search Console held most of the set as discovered-not-indexed (docs/SEO-2026-12.md).
// The brand and nearby-city counts stay in data-seo for the gate and the report; they earn nothing. Each field is a count or a list.
// Pure: re-evaluated every run from the data, and again by tools/seo-gate.js from the counts the page carries in data-seo.
export const SEO_RULE = { ups: 1, shops: 3 };
export function cityIndexable({ ups = 0, shops = 0 } = {}) {
  const n = (x) => (Array.isArray(x) ? x.length : Number(x) || 0);
  const reasons = [];
  if (n(ups) >= SEO_RULE.ups) reasons.push("popup");
  if (n(shops) >= SEO_RULE.shops) reasons.push("shop");
  return { indexable: reasons.length > 0, reasons };
}
// A state hub is indexable with at least one pop-up or verified shop in the state and at least 5 cities with a page: a hub of one or two
// cities (DC, Hawaii) only repeats those city pages.
export const STATE_MIN_CITIES = 5;
export const stateIndexable = ({ ups = 0, shops = 0, cities = 0 } = {}) => (ups > 0 || shops > 0) && cities >= STATE_MIN_CITIES;
// The thin floor (rule 5): a hub that earns an index by its counts but has fewer than MIN_WORDS words outside the boilerplate stays
// noindex and out of the sitemap, with " t" after its counts in data-seo so the gate knows why; it comes back on the run it earns them.
export const stateThin = (html) => wordsOutside(html) < MIN_WORDS;
// A page waiting in the pace queue (below) carries " q" after its counts, so the gate knows its noindex is the queue's, not the data's.
export const seoAttr = (c, queued = false) => `u${c.ups} s${c.shops} b${c.brandsWithPicture} n${c.nearbyCities}${queued ? " q" : ""}`;

// ---- publishing pace (docs/SEO-RULES.md, rule 9) ----
// A city page that earns an index for the first time waits its turn: at most PACE_ADMIT of them become indexable per run, the richest
// first; the rest stay noindex,follow and out of the sitemap until a later run. A page the last passing gate run already indexed
// (data/seo-state.json, "indexable") is never queued or demoted here; rule 1 alone can take its index away when the data no longer earns it.
export const PACE_ADMIT = 100;
// Richness, compared position by position: upcoming pop-ups, shops with hours or a menu, shops, brands with a picture, population.
export const richness = ({ ups = 0, richShops = 0, shops = 0, brandsWithPicture = 0, pop = 0 } = {}) => [ups, richShops, shops, brandsWithPicture, pop];
// earned: [{ key: "city/nc/raleigh", score: richness(...) }] for every page whose data earns an index. prior: Set of keys the last passing
// run indexed, or null when there is no state yet (every earned page is admitted: the first run is the baseline).
export function admitPace(earned, prior, cap = PACE_ADMIT) {
  if (!prior) return { admitted: new Set(earned.map((e) => e.key)), queued: [], fresh: earned.length, kept: earned.length };
  const kept = earned.filter((e) => prior.has(e.key)), fresh = earned.filter((e) => !prior.has(e.key));
  fresh.sort((a, b) => { for (let i = 0; i < Math.max(a.score.length, b.score.length); i++) { const d = (b.score[i] || 0) - (a.score[i] || 0); if (d) return d; } return a.key < b.key ? -1 : a.key > b.key ? 1 : 0; });
  const admit = fresh.slice(0, Math.max(0, Number(cap) || 0));
  return { admitted: new Set([...kept, ...admit].map((e) => e.key)), queued: fresh.slice(admit.length).map((e) => e.key), fresh: admit.length, kept: kept.length };
}

// ---- shops: opening hours (OSM syntax) and LocalBusiness ----
const OSM_DAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const HM = "(?:[01]\\d|2[0-3]):[0-5]\\d";
const RULE_RE = new RegExp(`^([A-Z][a-z](?:\\s*-\\s*[A-Z][a-z])?(?:\\s*,\\s*[A-Z][a-z](?:\\s*-\\s*[A-Z][a-z])?)*)\\s+(off|${HM}\\s*-\\s*(?:${HM}|24:00)(?:\\s*,\\s*${HM}\\s*-\\s*(?:${HM}|24:00))*)$`);
const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
// "Mo-Fr 08:00-17:00; Sa 09:00-15:00" -> [{ days: [0..6, Monday = 0], times: [["08:00","17:00"]] }] (times empty for "off"), or null for
// anything else: no days, 24/7, holidays, months, overnight ranges, a day named twice, "closed" notes. Null means text only, no schema.
export function parseOpeningHours(raw) {
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  if (!s || s.length > 200) return null;
  const rules = [], used = new Set();
  for (const part of s.split(";")) {
    const p = part.trim();
    if (!p) continue;
    const m = RULE_RE.exec(p);
    if (!m) return null;
    const days = [];
    for (const tok of m[1].split(",")) {
      const [a, b = a] = tok.split("-").map((x) => OSM_DAYS.indexOf(x.trim()));
      if (a < 0 || b < 0) return null;
      for (let i = a; ; i = (i + 1) % 7) { days.push(i); if (i === b) break; }
    }
    if (days.some((d) => used.has(d)) || new Set(days).size !== days.length) return null;
    days.forEach((d) => used.add(d));
    const times = [];
    if (m[2] !== "off") {
      let last = -1;
      for (const r of m[2].split(",")) {
        const [o, c] = r.split("-").map((x) => x.trim());
        if (minutes(o) <= last || minutes(c) <= minutes(o)) return null;
        last = minutes(c);
        times.push([o, c]);
      }
    }
    rules.push({ days, times });
  }
  return rules.length ? rules : null;
}
export function openingHoursSpec(rules) {
  const out = [];
  for (const r of rules) for (const [o, c] of r.times) out.push({ "@type": "OpeningHoursSpecification", dayOfWeek: r.days.map((d) => `https://schema.org/${DAY_NAMES[d]}`), opens: o, closes: c === "24:00" ? "23:59" : c });
  return out;
}
const h12 = (t) => { const h = Number(t.slice(0, 2)) % 24, mi = t.slice(3, 5); return `${h % 12 || 12}${mi === "00" ? "" : ":" + mi} ${h < 12 ? "AM" : "PM"}`; };
export function hoursText(rules) {
  const dayText = (days) => {
    const sorted = [...days].sort((a, b) => a - b);
    const run = sorted.length > 2 && sorted.every((d, i) => i === 0 || d === sorted[i - 1] + 1);
    return run ? `${DAY_NAMES[sorted[0]].slice(0, 3)}-${DAY_NAMES[sorted[sorted.length - 1]].slice(0, 3)}` : sorted.map((d) => DAY_NAMES[d].slice(0, 3)).join(", ");
  };
  return rules.map((r) => `${dayText(r.days)} ${r.times.length ? r.times.map(([o, c]) => `${h12(o)}-${h12(c)}`).join(", ") : "closed"}`).join("; ");
}
// One CafeOrCoffeeShop per verified shop that has a street address and a place; never a rating or review field (docs/YELP-TERMS.md).
export function shopLd(s) {
  if (!s || !s.verified || !s.name || !s.address || !s.city || !s.state || !isFinite(s.lat) || !isFinite(s.lng)) return null;
  const address = { "@type": "PostalAddress", streetAddress: s.address, addressLocality: s.city, addressRegion: s.state, addressCountry: "US" };
  if (/^\d{5}(-\d{4})?$/.test(String(s.zip || ""))) address.postalCode = String(s.zip);
  const ld = { "@type": "CafeOrCoffeeShop", name: s.name, address, geo: { "@type": "GeoCoordinates", latitude: s.lat, longitude: s.lng } };
  const url = safeUrl(s.website);
  if (url) ld.url = url;
  const ig = handleSlug(s.instagram);
  if (ig) ld.sameAs = [`https://www.instagram.com/${ig}/`];
  const rules = parseOpeningHours(s.opening_hours);
  const spec = rules ? openingHoursSpec(rules) : [];
  if (spec.length) ld.openingHoursSpecification = spec;
  return ld;
}

// ---- shop-only city pages (SEO 2026-12-10, audit item 2) ----
// A page with no upcoming pop-up that earns its index on shops (three or more verified, rule 1) says what it has: its title, H1, lead and
// description name the shops instead of the pop-up it lacks. names: the shops' names nearest first, chain cafés left out, each once.
export const shopOnly = (ups, shops) => !ups && shops >= SEO_RULE.shops;
export const shopNamesOf = (sh) => [...new Set(sh.filter((r) => String(r.s.tier || "") === "shop" || !r.s.chain).map((r) => String(r.s.name || "").trim()).filter(Boolean))];
// Neighbouring city pages listed the same shops (2026-12-10, audit item 3: 653 pairs of indexable pages had identical shop lists). A
// page now tells its own shops from its neighbours': in the city when the shop's own town is the city or it sits within IN_TOWN_KM,
// nearby for the rest within 25 km. Counts, data-seo and the index rule still read every shop within 25 km.
export const IN_TOWN_KM = 5;
export function splitShops(c, sh) {
  const isIn = (r) => (r.s.state === c.state && norm(r.s.city) === norm(c.name)) || r.km <= IN_TOWN_KM;
  return { inTown: sh.filter(isIn), near: sh.filter((r) => !isIn(r)) };
}
// "Green Cup in Mesa": a nearby shop with its own town when the row has one
const shopTownsOf = (c, rows) => [...new Set(rows.filter((r) => String(r.s.tier || "") === "shop" || !r.s.chain).map((r) => { const n = String(r.s.name || "").trim(), t = String(r.s.city || "").trim(); return n && (t && norm(t) !== norm(c.name) ? `${n} in ${t}` : n); }).filter(Boolean))];
// "3 matcha shops in Gilbert, AZ: A, B and C. 9 more are within 15 miles." or, with none in the city itself, "No matcha shop is listed in
// Chandler itself; 4 matcha shops are within 15 miles, including A in Mesa and B in Gilbert."
export function shopsSentence(c, label, shIn, shNear, k = 3) {
  const nIn = shIn.length, nNear = shNear.length, is = (n) => (n === 1 ? "is" : "are");
  if (nIn) {
    const list = shopNamesOf(shIn).slice(0, k);
    const head = !list.length ? `${plural(nIn, "matcha shop")} ${is(nIn)} listed in ${label}.` : list.length >= nIn ? `${plural(nIn, "matcha shop")} in ${label}: ${andList(list)}.` : `${plural(nIn, "matcha shop")} in ${label}, including ${andList(list)}.`;
    return nNear ? `${head} ${nNear} more ${is(nNear)} within ${NEAR_MI} miles.` : head;
  }
  const named = shopTownsOf(c, shNear).slice(0, k);
  return `${plural(nNear, "matcha shop")} near ${label}, none in ${c.name} itself${!named.length ? "" : named.length >= nNear ? `: ${andList(named)}` : `, including ${andList(named)}`}.`; // the label keeps two Farmingtons apart (rule 4)
}
export function shopOnlyDesc(c, label, shIn, shNear) {
  for (let k = 3; k >= 0; k--) { const s = `${shopsSentence(c, label, shIn, shNear, k)} Pop-ups appear here when a brand posts one.`; if (s.length <= 158 || k === 0) return clip(s, 158); }
}
export const shopWord = (nIn) => `Matcha shops ${nIn ? "in" : "near"}`;
export const shopOnlyTitle = (label, nIn) => `${shopWord(nIn)} ${label}: hours and pop-ups`;
// The one sentence under the lead of a page with shops and no pop-up, from its own rows and its state: the towns its nearby shops are in,
// and how many cities of the state list a shop. stateShops: cities of the state with at least one shop within 25 km.
export function shopsIntro(c, shNear, stateShops, nIn = 1) {
  const towns = new Map();
  for (const r of shNear) { const t = String(r.s.city || "").trim(); if (t && norm(t) !== norm(c.name)) towns.set(t, (towns.get(t) || 0) + 1); }
  const top = [...towns].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3).map(([t, n]) => `${t} (${n})`);
  const st = STATE_NAMES[c.state] || c.state;
  const tail = stateShops > 1 ? `${c.name} is one of ${stateShops} cities in ${st} with a matcha shop listed.` : `${c.name} is the only city in ${st} with a matcha shop listed.`;
  // none of its own: the closest one, its town and its distance, which differ from every neighbour's page
  const r = shNear[0], town = r && String(r.s.city || "").trim();
  if (!nIn && r) return `The closest is ${String(r.s.name || "").trim()}${town && norm(town) !== norm(c.name) ? ` in ${town}` : ""}, ${miText(r.km)} away; ${tail}`;
  return top.length ? `The nearby shops are in ${andList(top)}; ${tail}` : tail;
}

// ---- city copy: lead, FAQ ----
// f: { ups, shops, brands, nearest: { it, km } | null }  (counts, and the nearest pop-up outside the city's own)
export function cityLead(c, f) {
  const label = f.label || `${c.name}, ${c.state}`;
  if (f.ups) {
    const rest = [];
    if (f.shops) rest.push(plural(f.shops, "matcha shop"));
    if (f.brands) rest.push(plural(f.brands, "brand") + " based here");
    return `${plural(f.ups, "upcoming matcha pop-up")} in ${label}${rest.length ? ", " + andList(rest) : ""}, updated ${UPDATED}.`;
  }
  if (shopOnly(f.ups, f.shops) && f.shIn) { // SEO 2026-12-10: the shops first, its own before its neighbours'
    const e = f.nearest && f.nearest.km <= NEARBY_KM ? f.nearest.it.e : null;
    return `${shopsSentence(c, label, f.shIn, f.shNear)} ${e ? `No pop-up is listed here right now. The nearest is in ${[e.city, e.state].filter(Boolean).join(", ")}, ${miText(f.nearest.km)} away (${f.nearest.it.brand}, ${shortDayOf(e, c.tz)}).` : `No pop-up is listed within ${NEARBY_MI} miles right now.`}`;
  }
  if (f.nearest && f.nearest.km <= NEARBY_KM) {
    const e = f.nearest.it.e;
    return `No matcha pop-up is listed in ${label} right now. The nearest is in ${[e.city, e.state].filter(Boolean).join(", ")}, ${miText(f.nearest.km)} away (${f.nearest.it.brand}, ${shortDayOf(e, c.tz)}).`;
  }
  return `No matcha pop-up is listed within ${NEARBY_MI} miles of ${label} right now. ${f.shops ? `${plural(f.shops, "matcha shop")} ${f.shops === 1 ? "is" : "are"} listed here.` : "No matcha shop is listed either."}`;
}
/// f: { label, when, win, wk, ups, nearest, shops, firstShop, nearbyN, brands, near3, indexable }. Every answer carries the city's own name and numbers,
// so no answer repeats across pages (docs/SEO-RULES.md, rule 5).
export function cityFaq(c, f) {
  const label = f.label || `${c.name}, ${c.state}`;
  const when = f.when || windowText(f.win.keys), day = (it) => shortDayOf(it.e, c.tz);
  const is = (n) => (n === 1 ? "is" : "are");
  let a1;
  if (f.wk.length) a1 = `Yes. ${plural(f.wk.length, "matcha pop-up")} ${is(f.wk.length)} listed in ${label} this weekend (${when}): ${andList(f.wk.slice(0, 3).map((it) => `${it.brand} on ${day(it)}`))}.`;
  else if (f.ups.length) a1 = `No. Nothing is listed in ${label} for this weekend (${when}) yet. The next pop-up is ${f.ups[0].brand} on ${day(f.ups[0])}, one of ${f.ups.length} listed.`;
  else if (f.nearest && f.nearest.km <= NEARBY_KM) a1 = `No. Nothing is listed in ${label} for this weekend (${when}). The nearest pop-up is ${f.nearest.it.brand} in ${[f.nearest.it.e.city, f.nearest.it.e.state].filter(Boolean).join(", ")}, ${miText(f.nearest.km)} away, on ${shortDayOf(f.nearest.it.e, c.tz)}.`;
  else a1 = `No. Nothing is listed within ${NEARBY_MI} miles of ${label} for this weekend (${when}).`;
  const a2 = f.shops
    ? `${f.shops === 1 ? "1 verified matcha cafe or shop is" : `${f.shops} verified matcha cafes and shops are`} listed within ${NEAR_MI} miles of ${label}. The closest is ${f.firstShop}${f.firstHours ? `, open ${f.firstHours}` : ""}.`
    : `No matcha shop is listed within ${NEAR_MI} miles of ${label}.`;
  const near = f.ups.length ? `${plural(f.ups.length, "upcoming pop-up")} ${is(f.ups.length)} on the map for it today.` : f.nearbyN ? `Nothing is listed there yet, and ${plural(f.nearbyN, "pop-up")} ${is(f.nearbyN)} within ${NEARBY_MI} miles.` : `Nothing is listed there or within ${NEARBY_MI} miles yet, so an alert is how you hear when one appears.`;
  const faq = [
    { q: `Is there a matcha pop-up in ${c.name} this weekend?`, a: a1 },
    { q: `How many matcha shops are in ${c.name}?`, a: a2 },
    { q: `How do I get alerts for ${c.name}?`, a: `Pick ${label} on the alerts page and add your email. ${near}` },
    { q: `How do I list my pop-up in ${c.name}?`, a: `Use the Add your pop-up page, choose ${label}, and give the brand, date and place. It is free. ${f.brands ? `${plural(f.brands, "brand")} based in ${c.name} ${is(f.brands)} already on the map.` : `No brand based in ${c.name} is on the map yet.`}` },
  ];
  // the page that is indexed answers one more question from its own geography: the closest cities and what is around
  if (f.indexable && f.near3 && f.near3.length) faq.push({ q: `Where else can I look near ${c.name}?`, a: `The closest listed cities to ${label} are ${andList(f.near3.map((n) => `${n.x.name}, ${n.x.state} (${miText(n.km)})`))}. ${f.nearbyN ? `${plural(f.nearbyN, "pop-up")} ${is(f.nearbyN)} listed within ${NEARBY_MI} miles of ${c.name}.` : `Nothing is listed within ${NEARBY_MI} miles of ${c.name} yet.`}` });
  return faq;
}
// SEO 2026-12-10: the closest shop's opening hours, when they parse, for the shop answer
const shopHours = (r) => { const rules = r && parseOpeningHours(r.s.opening_hours); return rules ? hoursText(rules) : ""; };
export const faqLd = (items) => ({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: items.map((x) => ({ "@type": "Question", name: x.q, acceptedAnswer: { "@type": "Answer", text: x.a } })) });
const faqHtml = (items, name) => `<section class="pg-faq"><h2>Questions</h2>\n${items.map((x) => `<details><summary>${esc(x.q)}</summary><p>${esc(x.a)}</p></details>`).join("\n")}\n</section>\n`;

// ---- the cities the pages are built for: data/cities.json plus the brand home cities site/cities.js carries beyond it ----
const slugOfName = (name) => String(name).toLowerCase().replace(/\./g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export function loadCities(root = ROOT) {
  const base = JSON.parse(fs.readFileSync(path.join(root, "data/cities.json"), "utf8")).cities;
  const have = new Set(base.map((c) => `${c.name}|${c.state}`));
  const slugs = new Set(base.map((c) => `${c.state}/${c.slug}`));
  const extra = [];
  try {
    const ctx = { window: {} };
    vm.runInNewContext(fs.readFileSync(path.join(root, "site/cities.js"), "utf8"), ctx);
    for (const [k, v] of Object.entries(ctx.window.CITIES || {})) {
      const [name, state] = k.split("|");
      if (have.has(k) || !STATE_NAMES[state] || !Array.isArray(v) || !isFinite(v[0]) || !isFinite(v[1])) continue;
      const slug = slugOfName(name);
      if (!slug || slugs.has(`${state}/${slug}`)) continue;
      slugs.add(`${state}/${slug}`);
      extra.push({ name, state, pop: 0, lat: v[0], lng: v[1], slug, tz: tzForPlace(state, v[0], v[1]) || "America/New_York", extra: true });
    }
  } catch { /* no site/cities.js: the listed cities only */ }
  return base.concat(extra);
}

// ---- the build ----
// The calendar feed for a city page: its own when npm run feeds wrote one, else every pop-up.
const feedOf = (d, c) => { const k = `${c.slug}-${c.state.toLowerCase()}`; return d.cityFeeds && d.cityFeeds.has(k) ? `/feeds/${k}.ics` : "/feeds/all.ics"; };
const crumbLd = (items) => ({ "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: items.map(([name, item], i) => ({ "@type": "ListItem", position: i + 1, name, item })) });
const crumbHtml = (trail, last) => `<nav class="pg-crumb" data-boiler aria-label="Breadcrumb">${trail.map(([n, h]) => `<a href="${esc(h)}">${esc(n)}</a> <span aria-hidden="true">›</span> `).join("")}<span>${esc(last)}</span></nav>`;

// "This weekend" block: only when the city has a pop-up in the window gen-weekend.js computes; links that page.
function weekendBlock(c, wk, win) {
  const names = andList(wk.slice(0, 3).map((it) => `${it.brand} on ${shortDayOf(it.e, c.tz)}`));
  return `<section class="pg-wk"><h2>This weekend in ${esc(c.name)}</h2>\n<p>${esc(plural(wk.length, "matcha pop-up"))} ${wk.length === 1 ? "is" : "are"} listed for ${WIN}: ${esc(names)}${wk.length > 3 ? " and more" : ""}. <a href="/weekend/${esc(c.slug)}-${c.state.toLowerCase()}/">See this weekend in ${esc(c.name)}</a></p></section>\n`;
}

function shopsSection(c, sh, moreShops = "", inSet = null) {
  const all = sh.slice(0, NEARBY_MAX), shown = inSet ? all.filter((r) => inSet.has(r)) : all, near = inSet ? all.filter((r) => !inSet.has(r)) : []; // SEO 2026-12-10
  const li = ({ s, km: dd }) => {
    const w = safeUrl(s.website);
    const rules = parseOpeningHours(s.opening_hours);
    const hours = rules ? hoursText(rules) : String(s.opening_hours || "").trim().slice(0, 120);
    return `<li><strong>${w ? `<a href="${esc(w)}" rel="noopener">${esc(s.name)}</a>` : esc(s.name)}</strong> <span class="pg-dim">${Math.round(dd / KM_PER_MI)} mi</span><br>${esc(s.address || "")}${hours ? `<br><span class="pg-dim">Hours: ${esc(hours)}</span>` : ""}</li>`;
  };
  // one group per tier value as it appears in the rows; rows with no tier go last under "Other"
  const tiers = [...new Set(shown.map(({ s }) => String(s.tier || "")))].sort((p, q) => (p === "") - (q === "") || p.localeCompare(q));
  const groups = tiers.map((t) => `<h3 class="pg-day">${esc(t ? t.charAt(0).toUpperCase() + t.slice(1) : "Other")}</h3>\n<ul class="pg-list pg-shops">\n${shown.filter(({ s }) => String(s.tier || "") === t).map(li).join("\n")}\n</ul>`);
  if (near.length) groups.push(`<h3 class="pg-day">Nearby</h3>\n<ul class="pg-list pg-shops">\n${near.map(li).join("\n")}\n</ul>`); // SEO 2026-12-10: the neighbours' shops after the city's own
  return `<section><h2>Matcha cafes and shops in ${esc(c.name)}</h2>\n${groups.join("\n")}${moreShops ? "\n" + moreShops : sh.length > NEARBY_MAX ? `<p class="pg-dim">The nearest ${NEARBY_MAX} of ${sh.length}.</p>` : ""}</section>\n`;
}

// Pop-ups between the city's own match and 64 km, by distance, each with its city and miles.
function nearbySection(c, nb) {
  const items = nb.map(({ it, km: dd }) => {
    const e = it.e, where = [e.city, e.state].filter(Boolean).join(", ");
    const href = eventPageId(e) ? `/e/${esc(e.id)}/` : `/?event=${encodeURIComponent(e.id)}`;
    return `<li><strong><a href="${href}">${esc(`${it.brand}, ${shortDayOf(e, c.tz)}`)}</a></strong> <span class="pg-dim">${esc(where)} · ${esc(miText(dd))}</span></li>`;
  });
  return `<section><h2>Pop-ups near ${esc(c.name)}</h2>\n<ul class="pg-list pg-shops">\n${items.join("\n")}\n</ul></section>\n`;
}

// What city-v2.js needs from this file (it imports nothing back, so the two stay apart).
// a shop's own logo file (data/shop-images.json, docs/IMAGES.md), read once
let OWN_LOGOS = null;
const ownLogo = (id) => ((OWN_LOGOS ||= shopImageRefs(".").shops).get(id) || {}).logo || "";
const H = { ownLogo, esc, timeText, isApprox, eventLink, shortDayOf, miText, plural, parseOpeningHours, hoursText, safeUrl, followersText, eventPageId, keepsEventPage, eventPageLink, KM_PER_MI, NEARBY_MI, NEAR_MI };
let IMAGE_REFS = null;
const imageRefs = () => (IMAGE_REFS ||= shopImageRefs("."));
let SHEET = null;
const sheet = () => (SHEET ||= fs.readFileSync(path.join(ROOT, "site", "characters.svg"), "utf8"));
// The editorial page's helpers for one build. drinks: the drink drawings it used, by content hash (written under /city-assets/drinks/).
export function editorialHelpers(d, drinks = new Map()) {
  // a shop row's town, when a listed city of that name in that state lies within 20 km of the row's point (a row whose town and point
  // disagree, such as an Albany mall placed in Manhattan, gets none)
  const townBy = new Map((d.cities || []).map((c) => [`${c.state}|${norm(c.name)}`, c]));
  const townOf = (s) => { const c = s && townBy.get(`${s.state}|${norm(s.city)}`); return c && isFinite(s.lat) && isFinite(s.lng) && km(c, s) <= 20 ? c.name : ""; };
  return {
    ...H,
    townOf,
    crop: (c) => { const k = `${c.state.toLowerCase()}/${c.slug}`, m = d.crops && d.crops[k]; return m ? `/city-crops/${k}.webp?v=${m.hash}` : ""; },
    ownImages: (id) => (d.images === false ? null : imageRefs().shops.get(id) || null),
    brandImages: (ig) => (d.images === false ? null : imageRefs().brands.get(ig) || null),
    // the first drink on the menu the engine reads as a drink, drawn once per look and shared by every page that names it
    drinkFor: (names) => {
      const row = whatTheyPour(names.map((name) => ({ name })), 1).items[0];
      if (!row) return "";
      const svg = drinkSvg(row.name, "d"), h = hash12(svg).slice(0, 10);
      drinks.set(h, svg);
      return `/city-assets/drinks/${h}.svg`;
    },
    mattie: (id, cls) => mattieInline(sheet(), id, cls),
    cleanDrink: (n) => cleanDrink(n),
  };
}

/// One city page: { html, lastDay, secs, win }. The date text is the UPDATED token and the weekend window the WIN token until buildSite
// hashes the page. secs: the page's sections as text, hashed apart so the gate can say which one moved (docs/SEO-RULES.md, rule 2).
// "Past pop-ups here": the ended pop-ups whose page no brand page links (buildSite pastByCity), as plain links in a closed list.
// the brand as the titles write it (no emoji, handles or bio after a "|"); a placeholder brand reads "Matcha pop-up"
const pastName = (it) => { let n = titleName(String(it.brand || "").split(/\s+[|•·]\s+/)[0]); if (!n || /^(event|a matcha brand)$/i.test(n)) n = titleName(isApprox(it.e) ? "" : it.e.venue || "") || "Matcha pop-up"; return clip(n, 48); }; // as the event page's title names it, at most 48 characters
function pastSection(c, list) {
  if (!list.length) return "";
  return `<section class="pg-past"><details><summary>Past pop-ups here (${list.length})</summary>\n<ul class="pg-list">\n${list.map((it) => `<li>${eventPageLink(it.e, pastName(it), it.e.tz || c.tz)}</li>`).join("\n")}\n</ul></details></section>\n`;
}
function cityPage(c, x) {
  const { d, ups, sh: shByKm, home, nearby, nearest, near3, indexable, label, counts } = x;
  // SEO 2026-12-10: the shops in the city first, then the nearby ones (splitShops); every count still reads all of them
  const { inTown: shIn, near: shNear } = splitShops(c, shByKm), sh = [...shIn, ...shNear], inSet = new Set(shIn);
  const introText = ups.length ? cityIntro(c, ups, c.tz) : sh.length ? shopsIntro(c, shNear, x.stateShops || 0, shIn.length) : "";
  const key = `${c.slug}-${c.state.toLowerCase()}`;
  const today = dayKey(x.nowMs, c.tz), win = weekendWindow(x.nowMs, c.tz);
  const wk = ups.filter((it) => it.e.id && inWindow(it.e, win.keys, c.tz));
  const only = shopOnly(ups.length, sh.length); // SEO 2026-12-10
  const lead = cityLead(c, { label, ups: ups.length, shops: sh.length, brands: home.length, nearest, shIn, shNear });
  const faq = cityFaq(c, { label, when: WIN, win, wk, ups, nearest, shops: sh.length, firstShop: shByKm[0] && shByKm[0].s.name, firstHours: shopHours(shByKm[0]), nearbyN: x.nearbyTotal, brands: home.length, near3, indexable });
  const credited = new Map();
  const secs = { lead: "", events: "", shops: "", brands: "", nearby: "", faq: "", rest: "" };
  const add = (k, html) => { secs[k] += html; };
  const crumb = crumbHtml([["Matcha Map", "/"], [STATE_NAMES[c.state] || c.state, "/" + stateHref(c.state)]], label);
  add("lead", `${crumb}
<h1>${only ? shopWord(shIn.length) : "Matcha pop-ups in"} ${esc(label)}</h1>
<p class="pg-lead">${esc(lead)}</p>
${introText ? `<p class="pg-intro">${esc(introText)}</p>\n` : ""}<p class="pg-sub" data-boiler>${indexable && !ups.length ? `Updated ${UPDATED}. ` : ""}${mapLink("city=" + key, "Open " + c.name + " on the map")}</p>
`);
  if (!ups.length) add("lead", `<p class="pg-dim" data-boiler>Dates come from each brand's own posts, so check the post before you go.</p>\n`);
  const weekendHtml = wk.length ? weekendBlock(c, wk, win) : "";
  add("events", weekendHtml);
  if (ups.length) {
    let b = `<section><h2>Upcoming pop-ups</h2>\n<p class="pg-dim" data-boiler>Dates come from each brand's own posts, so check the post before you go.</p>\n`;
    for (const g of groupByDay(ups, c.tz, today)) {
      b += `<h3 class="pg-day">${esc(g.label)}</h3>\n<ul class="pg-list">\n`;
      for (const it of g.items) {
        credited.set(it.brand, it.handle);
        b += eventCard(it.e, { tz: c.tz, heading: it.brand, brandHandle: it.handle, nowMs: x.nowMs }) + "\n";
      }
      b += `</ul>\n`;
    }
    add("events", b + `</section>\n`);
  }
  add("events", x.regHtml || ""); // "Usually here, not confirmed" (tools/regulars.js): never counted, no markup
  // every other verified place past the nearest twelve, by town: the same block in both templates (city-editorial.js moreShopsHtml)
  const EH = x.H || editorialHelpers(d);
  const pool = sh.filter(notChain), top = sh.length > NEARBY_MAX ? pool.slice(0, NEARBY_MAX) : pool;
  const moreShops = pool.length > top.length ? moreShopsHtml(EH, { c, key }, pool.slice(top.length), sh.length - pool.length) : "";
  if (sh.length) add("shops", shopsSection(c, sh, moreShops, inSet));
  if (home.length) {
    let b = `<section><h2>Brands based in ${esc(c.name)}</h2>\n<ul class="pg-chips">\n`;
    for (const h of home) { credited.set(h.name, h.slug); b += `<li>${h.picture && indexable ? `<img src="${esc(h.picture)}" alt="" width="32" height="32" loading="lazy"> ` : ""}<a href="/brand/${esc(h.slug)}/">${esc(h.name)}</a>${h.instagram ? ` <a class="pg-dim" href="https://www.instagram.com/${esc(h.instagram)}/" rel="noopener">@${esc(h.instagram)}</a>` : ""}${followersText(h.followers) ? ` <span class="pg-dim">${followersText(h.followers)}</span>` : ""}</li>\n`; }
    add("brands", b + `</ul></section>\n`);
  }
  add("nearby", nearby.length ? nearbySection(c, nearby) : `<section><h2>Pop-ups near ${esc(c.name)}</h2><p data-boiler>Nothing listed yet within ${NEARBY_MI} miles.</p></section>\n`);
  const faqBlock = faqHtml(faq, c.name);
  const pastHtml = pastSection(c, x.past || []);
  add("faq", pastHtml + faqBlock);
  const ctaHtml = `<p class="pg-cta" data-boiler><a class="pg-btn" href="/alerts/?city=${esc(key)}">Get alerts for ${esc(c.name)}</a> <a class="pg-btn" href="/add/">Add your pop-up</a> <a class="pg-btn" href="/add/?city=${esc(key)}">Report a pop-up we missed</a>${indexable ? ` <a class="pg-btn" href="${feedOf(d, c)}">Calendar feed</a>` : ""}</p>\n`;
  add("rest", ctaHtml);
  const nearbyCitiesHtml = `<section><h2>Nearby cities</h2>\n<ul class="pg-chips">\n${near3.map((n) => `<li><a href="/${cityPath(n.x)}">${esc(n.x.name)}, ${esc(n.x.state)}</a> <span class="pg-dim">${miText(n.km)}</span></li>`).join("\n")}\n</ul>\n<p class="pg-sub"><a href="/${stateHref(c.state)}">All matcha pop-ups in ${esc(STATE_NAMES[c.state] || c.state)}</a></p></section>\n`;
  add("rest", nearbyCitiesHtml);
  // a page with nothing listed (noindex) keeps one line, so the thin set stays under 6 KB
  const howHtml = `<section class="pg-how" data-boiler><h2>How this map works</h2>
<p>Matcha Map collects pop-ups that brands post publicly, on their own sites, in event listings and on Instagram, matches each one to a day and a place, and puts them on one map. Dates come from those posts, so check the post before you go. When a brand has not said where, the page says so instead of guessing.</p>
${credited.size ? `<p class="pg-credit">Every pop-up belongs to its brand: ${[...credited].map(([n, h]) => (h ? `<a href="/brand/${esc(h)}/">${esc(n)}</a>` : esc(n))).join(", ")}.</p>` : ""}
</section>`;
  if (indexable) add("rest", howHtml);
  const body = Object.values(secs).join("");

  const title = only ? shopOnlyTitle(label, shIn.length) : `Matcha pop-ups in ${label}: this weekend and upcoming`;
  const desc = only ? shopOnlyDesc(c, label, shIn, shNear) : clip(lead.replace(UPDATED, x.updatedText), 158).replace(x.updatedText, UPDATED);
  const canonical = `${SITE_URL}/${cityPath(c)}`;
  const ld = [crumbLd([["Matcha Map", SITE_URL + "/"], [STATE_NAMES[c.state] || c.state, `${SITE_URL}/${stateHref(c.state)}`], [label, canonical]])];
  // Standalone Event blocks carry an image, same fallback as the ItemList below: photo, drawn art, then the site card.
  // Every Event carries the fields Google recommends (performer, organizer, status, description, image); `evCtx` is the brand's side of that.
  const artOf = (id) => (d.eventArt && d.eventArt.has(id) ? (d.eventArt.get ? d.eventArt.get(id) || true : true) : false);
  const evCtx = (it) => ({ brand: it.brand, insta: it.insta, website: it.website, brandPage: it.handle ? `${SITE_URL}/brand/${it.handle}/` : "", art: artOf });
  for (const it of ups) ld.push({ "@context": "https://schema.org", ...eventLd(it.e, evCtx(it)) });
  const listed = ups.filter((it) => eventPageId(it.e));
  if (listed.length) ld.push({ "@context": "https://schema.org", "@type": "ItemList", name: `Matcha pop-ups in ${label}`, numberOfItems: listed.length, itemListElement: listed.slice(0, 50).map((it, i) => {
    const ev = eventLd(it.e, evCtx(it));
    return { "@type": "ListItem", position: i + 1, item: { ...ev, url: `${SITE_URL}/e/${it.e.id}/`, location: { ...ev.location, address: { "@type": "PostalAddress", addressLocality: c.name, addressRegion: c.state } } } };
  }) });
  for (const { s } of shIn.slice(0, NEARBY_MAX)) { const l = shopLd(s); if (l) ld.push({ "@context": "https://schema.org", ...l }); } // SEO 2026-12-10: the city's own shops only
  if (indexable) ld.push(faqLd(faq)); // a noindex page keeps the questions on the page and drops the markup, to stay under 6 KB
  const ogKey = `city-${key}`;
  const image = d.cityOg && d.cityOg.has(ogKey) ? `${SITE_URL}/og/${ogKey}.png` : undefined;
  const args = { title, desc, canonical, ld, image, noindex: !indexable, seo: seoAttr(counts, x.queued) };
  const plain = shell({ ...args, body });
  let html = plain, legacy = null;
  if (x.v2) {
    const shown = sh.slice(0, NEARBY_MAX);
    const v2 = cityBodyEditorial(EH, { regHtml: x.regHtml || "", pastHtml, inSet, h1k: only ? shopWord(shIn.length) : "Matcha pop-ups in", nowMs: x.nowMs, moreShops, c, key, label, lead, intro: introText, indexable, ups, groups: groupByDay(ups, c.tz, today), wk, sh, shown, home, nearby, near3, faqHtml: faqBlock, crumb, mapLinkHtml: mapLink("city=" + key + "&amp;from=city:" + key, "Open " + c.name + " on the map"), ctaHtml, weekendHtml, nearbyCitiesHtml, howHtml, UPDATED });
    html = shell({ ...args, body: v2, tpl2: true, mapHref: `/?city=${key}&amp;from=city:${key}`, look: "editorial", hero: EH.crop(c) });
    legacy = plain; // stamp() compares the plain page's hash once, so the new look moves no lastmod
  }
  // own: what this page itself lists, for its lastmod (docs/SEO-2026-12.md). Its own pop-ups (and this weekend's), its shops, the brands
  // based here with their pictures, its label and index state, and the lead and questions as they read with the neighbours set aside
  // (no nearest pop-up elsewhere, no count within 40 miles). A reshuffle of the Nearby list, the nearest pop-up in another town, a
  // count of pop-ups within 40 miles or a brand's follower count changes the page and leaves its lastmod where it was.
  const neutralLead = cityLead(c, { label, ups: ups.length, shops: sh.length, brands: home.length, nearest: null, shIn, shNear });
  const neutralFaq = cityFaq(c, { label, when: WIN, win, wk, ups, nearest: null, shops: sh.length, firstShop: shByKm[0] && shByKm[0].s.name, firstHours: shopHours(shByKm[0]), nearbyN: 0, brands: home.length, near3, indexable });
  const own = subHash(unsign(JSON.stringify([label, indexable, neutralLead, neutralFaq, secs.events, secs.shops, secs.brands.replace(FOLLOWERS_SPAN, "")].concat(pastHtml ? [pastHtml] : []))));
  return { html, legacy, lastDay: newestDay([...ups, ...nearby.map((n) => n.it)].map((it) => it.e), x.cap), secs: Object.values(secs).slice(0, 6), win: windowText(win.keys), own };
}

// Design wave 3 (2026-12-13, finding 8): a weekly series is one item, not ten identical cards. The same venue, weekday and hours,
// 7 or 14 days apart, three or more times: one group in date order. items: [{ e }] sorted by start; tzOf(e) gives the zone. Returns
// [{ list: [x] }] in the order of each group's first date; a group of one is an ordinary pop-up.
export function seriesGroups(items, tzOf) {
  const hm = (ms, tz) => new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short" }).format(ms);
  const keyOf = (x) => {
    const e = x.e, tz = tzOf(e), a = Date.parse(e.start), b = Date.parse(e.end);
    if (isNaN(a) || isApprox(e) || !e.venue) return "";
    return [norm(e.venue), hm(a, tz), isNaN(b) ? "" : hm(b, tz)].join("|");
  };
  const buckets = new Map(), out = [];
  for (const x of items) {
    const k = keyOf(x), dk = dayKey(Date.parse(x.e.start), tzOf(x.e));
    const g = k && buckets.get(k), last = g && g.list[g.list.length - 1];
    const gap = last ? Math.round((keyDate(dk) - keyDate(last.dk)) / 864e5) : 0;
    if (g && (gap === 7 || gap === 14)) { g.list.push({ x, dk }); continue; }
    const ng = { list: [{ x, dk }] };
    if (k) buckets.set(k, ng);
    out.push(ng);
  }
  return out.flatMap((g) => (g.list.length >= 3 ? [{ list: g.list.map((y) => y.x) }] : g.list.map((y) => ({ list: [y.x] }))))
    .sort((p, q) => Date.parse(p.list[0].e.start) - Date.parse(q.list[0].e.start));
}

// ---- brand pages: what we hold about a brand with a pop-up on file ----
// From brands.json (its Instagram bio, its home city) and its own events (every one kept on file, past and upcoming): how many and
// over which dates, the cities, the venues it returns to, and the drinks its posts name. Nothing that is not in the data.
const titleWords = (s) => String(s).replace(/(^|[\s-])([a-z])/g, (m, a, c) => a + c.toUpperCase());
// A brand page with pop-ups on file and none upcoming (2026-12-10, later: 76 indexable brand pages described themselves as "no upcoming
// pop-ups posted right now"): how many it has on file, the day of the last one with its year, the places it appeared at (venues, else
// towns, newest first) and where to watch for the next one. Only what the events say. pastFacts feeds the lead and the description.
const longDate = (e, tz) => { const t = Date.parse(e.start); return isNaN(t) ? "" : new Intl.DateTimeFormat("en-US", { timeZone: tz || "America/New_York", month: "long", day: "numeric", year: "numeric" }).format(t); };
export function brandPastFacts(b, locate) {
  const evs = b.events.filter((x) => !x.up && !isNaN(Date.parse(x.e.start))).sort((p, q) => Date.parse(q.e.start) - Date.parse(p.e.start));
  if (!evs.length) return null;
  const tz = (e) => e.tz || ((locate && locate(e)) || {}).tz || "America/New_York";
  const venues = [], towns = [];
  for (const x of evs) {
    const v = isApprox(x.e) ? "" : String(x.e.venue || "").split(/\s+[|•·]\s+/)[0].trim(), t = [x.e.city, x.e.state].filter(Boolean).join(", ");
    if (v && v.replace(/[^\p{L}\p{N}]/gu, "").length >= 3 && !venues.some((y) => norm(y) === norm(v))) venues.push(v); // a one-letter venue is a misread
    if (x.e.city && !towns.includes(x.e.city)) towns.push(x.e.city);
    else if (!x.e.city && t && !towns.includes(t)) towns.push(t);
  }
  return { n: evs.length, last: longDate(evs[0].e, tz(evs[0].e)), venues, towns };
}
export function brandPastDesc(head, home, p, insta, max = 158) {
  const follow = insta ? " Follow on Instagram for the next date." : " Dates, places and links on Matcha Map.";
  const base = `${head}${home ? ", " + home : ""}: ${plural(p.n, "past matcha pop-up")} on file${p.last ? `, the last on ${p.last}` : ""}`;
  for (const [list, word] of [[p.venues, "at"], [p.towns, "in"]]) for (let k = Math.min(3, list.length); k > 0; k--) { const t = `${base}, ${word} ${andList(list.slice(0, k))}.${follow}`; if (t.length <= max) return t; }
  const t = `${base}.${follow}`;
  return t.length <= max ? t : clip(`${base}.`, max);
}
function brandAbout(b, { ups, facts, locate }) {
  const f = facts || {}, name = b.name;
  const evs = b.events.slice().sort((p, q) => Date.parse(p.e.start) - Date.parse(q.e.start)).filter((x) => !isNaN(Date.parse(x.e.start)));
  if (!evs.length) return "";
  const tzOf = (e) => e.tz || ((locate(e) || {}).tz) || "America/New_York";
  const day = (x) => shortDayOf(x.e, tzOf(x.e));
  const home = [f.home_city || b.city, f.home_state || b.state].filter(Boolean).join(", ");
  const ps = [];
  ps.push(`${name}${home ? ` is based in ${home}` : ""}${home ? "." : " is a matcha brand."} Matcha Map has ${plural(evs.length, "pop-up")} on file for it, ${evs.length > 1 ? `from ${day(evs[0])} to ${day(evs[evs.length - 1])}` : `on ${day(evs[0])}`}${ups.length ? `, ${ups.length} of them upcoming; the next is on ${day(ups[0])} in ${ups[0].e.city || ups[0].e.state || "a place not posted yet"}` : ", none of them upcoming right now"}.`);
  // the cities, most pop-ups first
  const byCity = new Map();
  for (const x of evs) { const c = [x.e.city, x.e.state].filter(Boolean).join(", "); if (c) byCity.set(c, (byCity.get(c) || 0) + 1); }
  const cities = [...byCity].sort((p, q) => q[1] - p[1] || p[0].localeCompare(q[0]));
  if (cities.length) ps.push(`${cities.length === 1 ? "Its pop-ups on file are in" : `Its pop-ups on file are in ${cities.length} places:`} ${andList(cities.slice(0, 8).map(([c, n]) => (cities.length === 1 ? c : `${c} (${n})`)))}${cities.length > 8 ? ` and ${cities.length - 8} more` : ""}.`);
  // the venues: the ones it returns to, else the ones on file
  const byVenue = new Map();
  for (const x of evs) { if (isApprox(x.e) || !x.e.venue) continue; const v = String(x.e.venue).split(/\s+[|•·]\s+/)[0].trim(), k = `${norm(v)}|${x.e.city || ""}`; if (!v) continue; const r = byVenue.get(k) || { v, city: x.e.city || "", n: 0 }; r.n++; byVenue.set(k, r); }
  const venues = [...byVenue.values()].sort((p, q) => q.n - p.n || p.v.localeCompare(q.v));
  const back = venues.filter((r) => r.n >= 2);
  if (back.length) ps.push(`It returns to ${andList(back.slice(0, 5).map((r) => `${r.v}${r.city ? ` in ${r.city}` : ""} (${r.n} pop-ups)`))}.`);
  else if (venues.length) ps.push(`${venues.length === 1 ? "The venue" : "Venues"} on file: ${andList(venues.slice(0, 6).map((r) => `${r.v}${r.city ? ` in ${r.city}` : ""}`))}.`);
  // the drinks its posts name, once each
  const drinks = new Map();
  for (const x of evs) for (const m of Array.isArray(x.e.menu) ? x.e.menu : []) { const k = norm(m); if (typeof m === "string" && k && !drinks.has(k)) drinks.set(k, titleWords(clip(m.replace(/\s+/g, " ").trim(), 48))); }
  if (drinks.size) ps.push(`Drinks named in its posts: ${andList([...drinks.values()].slice(0, 20))}${drinks.size > 20 ? ` and ${drinks.size - 20} more` : ""}.`);
  const bio = String(f.bio || "").replace(/\s+/g, " ").trim();
  return `<section class="pg-about"><h2>About ${esc(name)}</h2>\n${bio ? `<p>From its Instagram bio: “${esc(clip(bio, 300))}”</p>\n` : ""}${ps.map((p) => `<p>${esc(p)}</p>`).join("\n")}\n</section>\n`;
}

// ---- state hubs ----
// rows: one per city of the state: { c, ups, shops, brands }. Three lists: pop-ups, shops, every other city.
function statePage(st, rows, x) {
  const name = STATE_NAMES[st] || st, canonical = `${SITE_URL}/${stateHref(st)}`;
  const U = rows.reduce((n, r) => n + r.ups.length, 0), S = x.shopCount;
  const withUps = rows.filter((r) => r.ups.length).sort((a, b) => b.ups.length - a.ups.length || a.c.name.localeCompare(b.c.name));
  const withShops = rows.filter((r) => r.shops).sort((a, b) => b.shops - a.shops || a.c.name.localeCompare(b.c.name));
  const rest = rows.filter((r) => !r.ups.length && !r.shops).sort((a, b) => a.c.name.localeCompare(b.c.name));
  const link = (r) => `<a href="/${cityPath(r.c)}">${esc(r.c.name)}</a>`;
  const lead = U
    ? `${plural(U, "upcoming matcha pop-up")} in ${name}, across ${withUps.length} ${withUps.length === 1 ? "city" : "cities"}${S ? `. ${plural(S, "matcha shop")} ${S === 1 ? "is" : "are"} listed too` : ""}.`
    : S ? `No matcha pop-up is listed in ${name} right now. ${plural(S, "matcha shop")} ${S === 1 ? "is" : "are"} listed.` : `No matcha pop-up or matcha shop is listed in ${name} right now. Pick a city below to see the nearest.`;
  const crumb = crumbHtml([["Matcha Map", "/"]], name);
  const h1 = `<h1>Matcha pop-ups in ${esc(name)}</h1>\n<p class="pg-lead">${esc(lead)}</p>\n<p class="pg-sub" data-boiler>Updated ${UPDATED}. <a href="/state/">All states</a></p>\n`;
  const about = `<p>${esc(stateAbout(name, rows, { U, S, withUps, withShops, rest, shopNames: x.shopNames || [] }))}</p>\n`;
  let body = `${crumb}\n${h1}${about}`;
  if (withUps.length) body += `<section><h2>Cities with upcoming pop-ups</h2>\n<ul class="pg-chips">\n${withUps.map((r) => `<li>${link(r)} <span class="pg-dim">${r.ups.length} · next ${esc(shortDayOf(r.ups[0].e, r.c.tz))}</span></li>`).join("\n")}\n</ul></section>\n`;
  if (withShops.length) body += `<section><h2>Cities with matcha shops</h2>\n<ul class="pg-chips">\n${withShops.map((r) => `<li>${link(r)} <span class="pg-dim">${r.shops}</span></li>`).join("\n")}\n</ul></section>\n`;
  if (rest.length) body += `<section><h2>${withUps.length || withShops.length ? "Every other city" : "Every city"} in ${esc(name)}</h2>\n<ul class="pg-chips">\n${rest.map((r) => `<li>${link(r)}</li>`).join("\n")}\n</ul></section>\n`;
  const title = `Matcha pop-ups in ${name}: cities, this weekend and upcoming`;
  const ld = [crumbLd([["Matcha Map", SITE_URL + "/"], [name, canonical]])];
  const args = { title, desc: clip(lead, 158), canonical, ld, noindex: !x.indexable || !!x.thin, seo: `u${U} s${S} c${rows.length}${x.thin ? " t" : ""}` };
  const plain = shell({ ...args, body });
  if (!x.v2) return { html: plain, legacy: null, lastDay: x.lastDay };
  // the new look: the same words and links, a hero with the drawn skyline, the lists as sections of chips
  const sections = body.slice(`${crumb}\n${h1}${about}`.length).split('<section>').join('<section class="cv-sec">').split('<ul class="pg-chips">').join('<ul class="pg-chips cv-statechips">');
  const v2 = `${crumb}\n<section class="cv-hero"><div class="cv-hero-text">${h1}</div><div class="cv-hero-art">${skylineHtml(name, 1e6)}</div></section>\n<div class="cv-about">${about}</div>\n${sections}`;
  return { html: shell({ ...args, body: v2, tpl2: true }), legacy: plain, lastDay: x.lastDay };
}

const cityWord = (n) => `${n} ${n === 1 ? "city" : "cities"}`;
// The state hub's own summary, built from its rows: how many cities, where the pop-ups and shops are (named when there are three or fewer), the next pop-up.
function stateAbout(name, rows, { U, S, withUps, withShops, rest, shopNames = [] }) {
  const top = (list, n) => andList(list.slice(0, 3).map((r) => `${r.c.name} (${n(r)})`));
  const out = [`${name} has ${cityWord(rows.length)} with a page on Matcha Map.`];
  if (U) {
    const next = withUps.map((r) => r.ups[0]).sort((a, b) => Date.parse(a.e.start) - Date.parse(b.e.start))[0], at = withUps.find((r) => r.ups[0] === next);
    out.push(`${plural(U, "upcoming matcha pop-up")} ${U === 1 ? "is" : "are"} listed across ${cityWord(withUps.length)}, the most in ${top(withUps, (r) => r.ups.length)}. The next one is ${next.brand} in ${at.c.name} on ${shortDayOf(next.e, at.c.tz)}.`);
  } else out.push(`No upcoming matcha pop-up is listed in ${name} yet.`);
  if (S) out.push(`${plural(S, "verified matcha shop")} ${S === 1 ? "is" : "are"} listed in ${name}${withShops.length ? `, found near ${cityWord(withShops.length)} including ${top(withShops, (r) => r.shops)}` : ""}.`);
  else out.push(`No verified matcha shop is listed in ${name} yet.`);
  if (S && shopNames.length) out.push(`${S === 1 ? "That shop is" : "They are"} ${andList(shopNames)}.`);
  if (rest.length) out.push(`The other ${cityWord(rest.length)} have nothing listed yet, and each page says how far the nearest pop-up is.`);
  const big = [...rows].sort((a, b) => b.c.pop - a.c.pop || a.c.name.localeCompare(b.c.name)).filter((r) => r.c.pop > 0).slice(0, 3);
  if (big.length) out.push(`The largest cities listed are ${andList(big.map((r) => `${r.c.name} (${r.c.pop.toLocaleString("en-US")} people)`))}.`);
  const soon = withUps.flatMap((r) => r.ups.map((it) => ({ it, c: r.c }))).sort((a, b) => Date.parse(a.it.e.start) - Date.parse(b.it.e.start)).slice(1, 4);
  if (soon.length) out.push(`After that: ${andList(soon.map(({ it, c }) => `${it.brand} in ${c.name} on ${shortDayOf(it.e, c.tz)}`))}.`);
  return out.join(" ");
}

function statesAbout(list) {
  const withUps = list.filter((s) => s.ups).sort((a, b) => b.ups - a.ups || a.name.localeCompare(b.name)), U = withUps.reduce((n, s) => n + s.ups, 0);
  if (!U) return `No upcoming matcha pop-up is listed in any of the ${list.length} states and districts right now. Each state page lists its cities and the nearest matcha shops.`;
  return `${plural(U, "upcoming matcha pop-up")} ${U === 1 ? "is" : "are"} listed across ${withUps.length} of the ${list.length} states and districts here, the most in ${andList(withUps.slice(0, 3).map((s) => `${s.name} (${s.ups})`))}. Every state page lists its cities: the ones with pop-ups first, then the ones with matcha shops, then the rest. Each city page says how far the nearest pop-up is.`;
}

function statesIndexPage(list) {
  const canonical = `${SITE_URL}/state/`, title = "Matcha pop-ups by state: every US state and DC";
  const desc = "Matcha pop-ups and matcha shops by state, with the cities in each. Pick a state to see this weekend and what is coming up.";
  const body = `${crumbHtml([["Matcha Map", "/"]], "States")}
<h1>Matcha pop-ups by state</h1>
<p class="pg-lead">Pick a state to see its cities, this weekend and what is coming up.</p>
<p>${esc(statesAbout(list))}</p>
<ul class="pg-chips">
${list.map((s) => `<li><a href="/${stateHref(s.st)}">${esc(s.name)}</a>${s.ups ? ` <span class="pg-dim">${s.ups}</span>` : ""}</li>`).join("\n")}
</ul>`;
  return shell({ title, desc, canonical, ld: [crumbLd([["Matcha Map", SITE_URL + "/"], ["States", canonical]])], body });
}

// /brand/, the index of the brand pages that earned an index: the ones with a date coming up first, soonest first, then the rest by name.
// run() writes it and gen-sitemap-extras.js adds it to the sitemap, so buildSite's own page set stays as the freeze test holds it.
// rows: [{ slug, name, home, ups, next: { day, city } | null, past }]
export function brandsIndexPage(rows) {
  const canonical = `${SITE_URL}/brand/`, title = "Matcha pop-up brands: who is pouring next, and where";
  const soon = rows.filter((r) => r.next).sort((a, b) => a.next.at - b.next.at || a.name.localeCompare(b.name));
  const rest = rows.filter((r) => !r.next).sort((a, b) => a.name.localeCompare(b.name));
  const desc = `${plural(rows.length, "matcha brand")} with pop-ups on Matcha Map, ${soon.length} with a date coming up. Each page has the brand's dates, places and links.`;
  const a = (r) => `<a href="/brand/${esc(r.slug)}/">${esc(r.name)}</a>`;
  const li = (r, text) => `<li>${a(r)}${text ? ` <span class="pg-dim">${esc(text)}</span>` : ""}</li>`;
  const next = soon[0];
  const lead = `${plural(rows.length, "brand")} with a matcha pop-up on file. ${next ? `${soon.length} ${soon.length === 1 ? "has" : "have"} a date coming up; the next is ${next.name}, ${next.next.day}${next.next.city ? ` in ${next.next.city}` : ""}.` : "No date is posted right now."}`;
  const body = `${crumbHtml([["Matcha Map", "/"]], "Brands")}
<h1>Matcha pop-up brands</h1>
<p class="pg-lead">${esc(lead)}</p>
${soon.length ? `<section><h2>With a date coming up</h2>\n<ul class="pg-chips">\n${soon.map((r) => li(r, `${r.next.day}${r.next.city ? `, ${r.next.city}` : ""}${r.ups > 1 ? `, and ${r.ups - 1} more` : ""}`)).join("\n")}\n</ul></section>\n` : ""}${rest.length ? `<section><h2>Between pop-ups</h2>\n<ul class="pg-chips">\n${rest.map((r) => li(r, [r.home, `${plural(r.past, "past pop-up")} on file`].filter(Boolean).join(", "))).join("\n")}\n</ul></section>\n` : ""}<p><a href="/weekend/">Matcha pop-ups this weekend</a> · <a href="/state/">Matcha pop-ups by state</a> · <a href="/add/">Add your pop-up</a></p>`;
  return shell({ title, desc, canonical, ld: [crumbLd([["Matcha Map", SITE_URL + "/"], ["Brands", canonical]])], body });
}

export function buildSite(d) {
  const nowMs = d.now instanceof Date ? d.now.getTime() : Date.parse(d.now);
  const cities = d.cities;
  const sources = d.sources || [];
  const shops = (d.shops || []).filter((s) => s.verified && isFinite(s.lat) && isFinite(s.lng) && s.name);
  const srcById = new Map(sources.map((s) => [s.id, s]));
  const locate = makeCityLocator(cities);
  const regulars = notYetDated(liveRegulars(d.regulars, nowMs), (d.events || []).filter((e) => isUpcoming(e, nowMs)), nowMs);
  const regHref = (h) => (brands.has(handleSlug(h)) ? `/brand/${handleSlug(h)}/` : "");
  const updated = new Date(d.generated || nowMs);
  const lastmod = updated.toISOString().slice(0, 10);
  const updatedText = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }).format(updated);

  // brands: every source plus every named watch-list account
  const brands = new Map();
  for (const s of sources) {
    if (s.active === false) continue;
    const slug = handleSlug(s.instagram, s.id);
    if (!slug || brands.has(slug)) continue;
    brands.set(slug, { slug, name: s.brand, instagram: s.instagram ? handleSlug(s.instagram) : "", tiktok: s.tiktok || "", website: safeUrl(s.website), city: s.home_city || "", state: s.home_state || "", kind: s.kind || "", ids: new Set([s.id]), events: [] });
  }
  for (const a of (d.watchlist && d.watchlist.accounts) || []) {
    if (!a.name || a.status === "dropped" || (a.platform && a.platform !== "instagram")) continue;
    const slug = handleSlug(a.handle);
    if (!slug) continue;
    const b = brands.get(slug);
    if (b) { b.website = b.website || safeUrl(a.website); continue; }
    brands.set(slug, { slug, name: a.name, instagram: slug, tiktok: "", website: safeUrl(a.website), city: "", state: "", kind: "", ids: new Set(a.source_id ? [a.source_id] : []), events: [] });
  }
  for (const a of (d.watchlist && d.watchlist.accounts) || []) {
    const b = brands.get(handleSlug(a.handle));
    if (!b) continue;
    if (a.followers_count > 0) b.followers = a.followers_count;
    const pic = (d.brandPictures && d.brandPictures.get(b.slug)) || (String(a.profile_picture_url || "").startsWith("https://") ? a.profile_picture_url : "");
    if (pic) b.picture = pic;
  }
  for (const b of brands.values()) if (!b.picture && d.brandPictures && d.brandPictures.get(b.slug)) b.picture = d.brandPictures.get(b.slug);
  const bySource = new Map();
  for (const b of brands.values()) for (const id of b.ids) if (!bySource.has(id)) bySource.set(id, b);
  const brandOf = (e) => brands.get(eventHandle(e, srcById)) || bySource.get(e.source_id);

  // events: upcoming ones by city, all of them by brand. Every event loadData() keeps reaches this point, validated or not; an
  // unvalidated one arrives with confidence "unsure" (ingest/lib/validated.js asPublished), so its card and note say unconfirmed.
  const byCity = new Map();
  const allUp = []; // every upcoming pop-up with a point: the Nearby section and the nearest-pop-up sentence read it
  const endedKept = []; // every ended pop-up that keeps its page (keepsEventPage): the city pages' "Past pop-ups here" reads it
  for (const raw of d.events) {
    // Same cleaning as the flyers: a handle is never shown as the brand, and a handle or placeholder venue is blanked.
    const hnd = raw.handle || (srcById.get(raw.source_id) || {}).instagram;
    const e = { ...raw, brand: cleanBrand({ brand: raw.brand, handle: hnd, auto_name: (srcById.get(raw.source_id) || {}).auto_name }), venue: placeOf({ ...raw, handle: hnd }) === raw.venue ? raw.venue : "" };
    const b = brandOf(e);
    const up = isUpcoming(e, nowMs);
    const c = up ? locate(e) : null;
    const info = { e, up, brand: b ? b.name : brandNameOf(e, srcById), handle: b ? b.slug : "", insta: b && b.instagram ? `https://www.instagram.com/${b.instagram}/` : "", website: b ? b.website : "" };
    if (b) b.events.push(info);
    if (!up && keepsEventPage(e, nowMs)) endedKept.push(info);
    if (c) { const k = cityKey(c); if (!byCity.has(k)) byCity.set(k, []); byCity.get(k).push(info); }
    if (up && isFinite(e.lat) && isFinite(e.lng) && e.lat != null && e.lng != null) allUp.push(info);
  }

  // Past pop-ups here (2026-12-10, later): an ended pop-up keeps its page for PAST_DAYS, and its brand page links it under "Past pop-ups
  // kept on file" (the 20 newest). One whose brand has no page here, or that is past its brand's 20 newest, had no link from any page
  // (173 of them on 2026-12-10): its city page lists it, newest first, in a closed list of plain links (brand and day).
  const brandLinked = new Set();
  for (const b of brands.values()) for (const x of b.events.filter((y) => !y.up).sort((a, c) => Date.parse(c.e.start) - Date.parse(a.e.start)).slice(0, 20)) brandLinked.add(x.e.id);
  const pastByCity = new Map();
  for (const info of endedKept) {
    if (brandLinked.has(info.e.id)) continue;
    // a town with no city page of its own: the nearest city page within 80 km (Port Jefferson, NY and Katy, TX on 2026-12-10)
    let c = locate(info.e);
    if (!c && isFinite(info.e.lat) && isFinite(info.e.lng) && info.e.lat != null && info.e.lng != null) { let best = 80; for (const x of cities) { const dd = km(x, info.e); if (dd < best) { best = dd; c = x; } } }
    if (!c) continue;
    const k = cityKey(c);
    if (!pastByCity.has(k)) pastByCity.set(k, []);
    pastByCity.get(k).push(info);
  }
  for (const list of pastByCity.values()) list.sort((a, b) => Date.parse(b.e.start) - Date.parse(a.e.start) || (a.e.id < b.e.id ? -1 : 1));

  // Every city gets a page. Whether search engines may index it is cityIndexable()'s call; a noindex page still renders in full.
  const nearShops = new Map();
  for (const c of cities) {
    const list = [];
    for (const s of shops) { const dd = km(c, s); if (dd <= NEAR_KM) list.push({ s, km: dd }); }
    if (list.length) nearShops.set(cityKey(c), list.sort((a, b) => a.km - b.km));
  }
  const cityByName = new Map(cities.map((c) => [`${c.state}|${norm(c.name)}`, c]));
  const homeBrands = new Map();
  for (const b of brands.values()) {
    const c = cityByName.get(`${b.state}|${norm(b.city)}`);
    if (!c) continue;
    const k = cityKey(c);
    if (!homeBrands.has(k)) homeBrands.set(k, []);
    homeBrands.get(k).push(b);
  }
  const stateShopCities = new Map(); // SEO 2026-12-10: how many cities of each state have a shop within 25 km (shopsIntro)
  for (const c of cities) if (nearShops.has(cityKey(c))) stateShopCities.set(c.state, (stateShopCities.get(c.state) || 0) + 1);
  const shopsByState = new Map();
  for (const s of shops) if (s.state) shopsByState.set(s.state, (shopsByState.get(s.state) || 0) + 1);

  const files = new Map();
  if (d.v2) for (const k of SKY_KEYS) files.set(`art/sky/${k}.svg`, skylineFile(k)); // the shared skylines the new city look draws
  const urls = [{ loc: SITE_URL + "/" }];
  // lastmod moves only when a page's body does: { "city/nc/raleigh": [hash, lastmod] }, kept in data/pages-lastmod.json
  const prev = d.prevPages || {}, stamps = {};
  // The "Updated" line prints the page's own lastmod, never the data date; the weekend window is a date that rolls weekly and is
  // left out of the hash the same way (docs/SEO-RULES.md, rule 2). secs: section texts, hashed apart to say which section moved.
  // The SEO gate's last passing state (data/seo-state.json pages): the gate fails a page whose lastmod moved while its hash held, so
  // that state is the reference, ahead of whatever a run in between wrote to data/pages-lastmod.json (state/ct, 2026-12-01: a
  // regeneration stamped a passing change, the next one hashed as before, and the newer date stuck).
  const gate = d.gatePages || {};
  const stamp = (key, html, computed, { secs, win, legacy, own } = {}) => {
    const h = hash12(hashInput(html)), p = prev[key], hl = legacy ? hash12(hashInput(legacy)) : null;
    const subs = secs ? secs.map(subHash) : null, signed = hash12(hashInputLegacy(html));
    // A stamp matches when the stored hash is the page's own or the plain template's hash of the same content, or when every
    // content section, as the plain template writes it, hashes as before (q[2]): a change of look alone (the editorial template,
    // 2026-12-01) moves no lastmod, while any change in what the page says moves it.
    // Since 2026-12-05 (docs/SEO-2026-12.md) also: the hash as read with a picture's signed query (a stamp written before the query was
    // set aside), and a city page's own content (q[3], cityPage `own`): its lastmod moves with what it lists, not with its neighbours.
    // A city stamp written before q[3] existed matches when its own pop-ups, shops and brands sections hash as before (q[2] 1 to 3).
    const ownMatch = (q) => !!own && (q[3] != null ? q[3] === own : Array.isArray(q[2]) && q[2].length >= 4 && [1, 2, 3].every((i) => q[2][i] === subs[i]));
    const matches = (q) => !!q && (q[0] === h || q[0] === signed || (hl && q[0] === hl) || (legacy && secs && Array.isArray(q[2]) && q[2].join() === subs.join()) || ownMatch(q));
    // a page that reads as it did in the gate's last passing state keeps that date; else as it did in the last run; else the newer of
    // the stored date and the data's
    const lm = matches(gate[key]) ? gate[key][1] : matches(p) ? p[1] : p && p[1] > computed ? p[1] : computed;
    stamps[key] = secs ? (own ? [h, lm, subs, own] : [h, lm, subs]) : [h, lm];
    return { html: html.split(UPDATED).join(dayText(lm)).split(WIN).join(win || ""), lm };
  };
  // two listed cities with one name in one state: the label carries a word of the slug, so titles and descriptions stay apart
  const nameCount = new Map();
  for (const c of cities) { const k = `${c.state}|${norm(c.name)}`; nameCount.set(k, (nameCount.get(k) || 0) + 1); }
  const labelOf = (c) => {
    if (nameCount.get(`${c.state}|${norm(c.name)}`) < 2) return `${c.name}, ${c.state}`;
    const words = new Set(norm(c.name).split(" "));
    return `${c.name} (${c.slug.split("-").filter((w) => !words.has(w)).join(" ") || c.slug}), ${c.state}`;
  };
  // An indexed page's "Nearby cities" name indexed cities: the nearest three indexed ones within NEAR_CITY_KM; the plain nearest three
  // only when no indexed city is that close (quality audit, 2026-12-10: 147 indexed pages linked only noindex neighbours). `live` is the
  // set of cities indexed this run; a noindex page keeps the plain nearest three.
  const near3Of = (c, live = null) => {
    if (live) { const idx = nearestOf(c, (x) => live.has(x)).filter((n) => n.km <= NEAR_CITY_KM); if (idx.length) return idx; }
    return nearestOf(c);
  };
  const nearestOf = (c, ok = () => true) => {
    const best = [];
    for (const x of cities) {
      if (x === c || !ok(x)) continue;
      const dd = km(c, x);
      if (best.length < 3 || dd < best[best.length - 1].km) { best.push({ x, km: dd }); best.sort((a, b) => a.km - b.km); if (best.length > 3) best.pop(); }
    }
    return best;
  };

  const drinks = new Map(), EH = editorialHelpers(d, drinks);
  const k0 = cityKey;
  const v2On = (key) => d.v2 === true || (d.v2 instanceof Set && d.v2.has(key.slice(5))); // key is "city/nc/raleigh"
  const tally = { indexable: 0, noindex: 0, queued: 0, admitted: 0, byState: {}, stateThin: [] };
  const stateRows = new Map();
  const prep = []; // every city's data first, so the pace queue can rank the newly earned pages before any page is built
  for (const c of cities) {
    const k = cityKey(c);
    const ups = (byCity.get(k) || []).sort((a, b) => Date.parse(a.e.start) - Date.parse(b.e.start));
    const sh = nearShops.get(k) || [];
    const home = homeBrands.get(k) || [];
    const mine = new Set(ups);
    const out = []; // upcoming pop-ups that are not this city's own, within the Nearby reach
    let nearest = null;
    for (const it of allUp) {
      if (mine.has(it)) continue;
      const dd = km(c, it.e);
      if (!nearest || dd < nearest.km) nearest = { it, km: dd };
      if (dd <= NEARBY_KM) out.push({ it, km: dd });
    }
    out.sort((a, b) => a.km - b.km || Date.parse(a.it.e.start) - Date.parse(b.it.e.start));
    const nearby = out.slice(0, NEARBY_MAX);
    const own = `${c.state}|${norm(c.name)}`, otherCities = new Set();
    for (const { it } of out) if (it.e.city && `${it.e.state}|${norm(it.e.city)}` !== own) otherCities.add(`${it.e.state}|${norm(it.e.city)}`);
    const counts = { ups: ups.length, shops: sh.length, brandsWithPicture: home.filter((b) => b.picture).length, nearbyCities: otherCities.size };
    const earned = cityIndexable(counts).indexable;
    const richShops = sh.filter(({ s }) => s.opening_hours || s.menu_url || s.menu_matcha).length;
    prep.push({ c, key: "city/" + k.toLowerCase(), ups, sh, home, nearby, nearest, out, counts, earned, score: richness({ ...counts, richShops, pop: c.pop || 0 }) });
  }
  const pace = admitPace(prep.filter((p) => p.earned).map((p) => ({ key: p.key, score: p.score })), d.priorIndexable || null, d.paceCap ?? PACE_ADMIT);
  tally.admitted = pace.fresh;
  const liveCities = new Set(prep.filter((p) => p.earned && pace.admitted.has(p.key)).map((p) => p.c)); // indexed this run (near3Of)
  const homeCities = []; // the indexable city pages, for the home page's city links (patchIndex)
  for (const { c, key, ups, sh, home, nearby, nearest, out, counts, earned } of prep) {
    const queued = earned && !pace.admitted.has(key);
    const indexable = earned && !queued;
    const pg = cityPage(c, { regHtml: regularsHtml(regularsOfCity(regulars, c), { now: nowMs, brandHref: regHref }), past: pastByCity.get(k0(c)) || [], stateShops: stateShopCities.get(c.state) || 0, d, nowMs, updatedText, cap: lastmod, ups, sh, home, nearby: indexable ? nearby : nearby.slice(0, 3), nearest, near3: near3Of(c, indexable ? liveCities : null), indexable, queued, label: labelOf(c), counts, nearbyTotal: out.length, v2: v2On(key), H: EH });
    const st = stamp(key, pg.html, pg.lastDay, pg);
    files.set(cityPath(c) + "index.html", st.html);
    if (indexable) homeCities.push({ c, ups: ups.length });
    if (indexable) { urls.push({ loc: `${SITE_URL}/${cityPath(c)}`, lastmod: st.lm }); tally.indexable++; tally.byState[c.state] = (tally.byState[c.state] || 0) + 1; } else { tally.noindex++; if (queued) tally.queued++; }
    if (!stateRows.has(c.state)) stateRows.set(c.state, []);
    stateRows.get(c.state).push({ c, ups, shops: sh.length, brands: home.length });
  }
  // the drink drawings the city pages used (tools/social/drinks.js), one file per drawing, shared across pages
  for (const [h, svg] of drinks) files.set(`city-assets/drinks/${h}.svg`, svg + "\n");

  // brand pages
  // a row's picture on a brand page (D2): the pop-up's own photo as its small pin copy, else its drawn scene, else Mattie
  const root0 = d.root || ROOT;
  const tintOf = (k) => { let h = 5381; for (const ch of String(k)) h = ((h << 5) + h + ch.charCodeAt(0)) >>> 0; return h % 3; };
  const rowThumb = (e) => {
    const m = /^img\/events\/([^/]+)\.(?:jpe?g|png|webp)$/i.exec((e.image && e.image.local) || "");
    const pin = m && d.images !== false && fs.existsSync(path.join(root0, "site", "img", "events", "pins", m[1] + ".webp")) ? `/img/events/pins/${m[1]}.webp` : "";
    const src = pin || (d.eventArt && d.eventArt.has(e.id) ? `/art/events/${e.id}.svg` : "");
    return `<span class="pg-th" aria-hidden="true">${src ? `<img src="${esc(src)}" alt="" width="68" height="68" loading="lazy" decoding="async">` : `<svg viewBox="0 0 64 64"><use href="/characters.svg#m-base"/></svg>`}</span>`;
  };
  const KIND = { popup: "Matcha pop-up brand", cafe: "Cafe", venue: "Venue", organizer: "Event organizer", "tea-brand": "Tea brand", festival: "Festival" };
  const brandPages = [...brands.values()].sort((a, b) => a.slug.localeCompare(b.slug));
  // the name a brand page's head carries: an indexable page (a pop-up on file) uses the name before any "|" of an Instagram bio
  // ("Admari | Modern Tea Merchants" -> "Admari", 2026-12-05, docs/SEO-2026-12.md); a noindex page keeps its head as it was
  // 2026-12-10: and without emoji, symbols, handles or a trailing "Pop-Up" (titleName)
  // 2026-12-10, later: a noindex page's head the same way (116 of them read "Aoko Matcha matcha pop-ups"); its own name when nothing is left
  const headName = (b) => (b.events.length > 0 ? titleName(b.name) || b.slug : titleName(b.name) || b.name);
  const brandNames = new Map();
  for (const b of brandPages) brandNames.set(norm(headName(b)), (brandNames.get(norm(headName(b))) || 0) + 1);
  const brandRows = []; // the indexable ones, for /brand/ (brandsIndexPage)
  const brandCity = {}; // slug -> "st/city slug" of its home city page: where a removed brand page is sent
  for (const b of brandPages) {
    const ups = b.events.filter((x) => x.up).sort((a, c) => Date.parse(a.e.start) - Date.parse(c.e.start));
    const past = b.events.filter((x) => !x.up).sort((a, c) => Date.parse(c.e.start) - Date.parse(a.e.start)).slice(0, 20);
    // A brand page earns its index with a pop-up on file (past or upcoming); an unvalidated one counts (owner, 2026-12-03: it is a
    // real event listed on the page, marked unconfirmed; only the map's pins need validation). A brand with none is a hundred words of
    // boilerplate: it stays live for visitors and links, noindex,follow, and out of the sitemap (2026-12-03: 1,834 of 1,985 brand
    // pages had been indexable with nothing listed, most of them shops that joined the watch list on 2026-11-29).
    const indexable = b.events.length > 0;
    const home = [b.city, b.state].filter(Boolean).join(", ");
    const pastF = indexable && !ups.length ? brandPastFacts(b, locate) : null; // 2026-12-10, later: none upcoming, say what is on file
    const hc = cityByName.get(`${b.state}|${norm(b.city)}`);
    const tt = b.tiktok ? (safeUrl(b.tiktok) || "https://www.tiktok.com/@" + String(b.tiktok).replace(/^@/, "").replace(/[^A-Za-z0-9._]/g, "")) : "";
    const links = [b.instagram ? `<a href="https://www.instagram.com/${esc(b.instagram)}/" rel="noopener">Instagram @${esc(b.instagram)}</a>` : "", tt ? `<a href="${esc(tt)}" rel="noopener">TikTok</a>` : "", b.website ? `<a href="${esc(b.website)}" rel="noopener">Website</a>` : ""].filter(Boolean);
    // the name as the title writes it (design round 2026-12-13, D2): "12 Hrs Matcha Cafe" in the trail, the button and the text too
    const dn = headName(b);
    const cards = (list, row = false) => list.map((x) => { // row: true (with its picture) or "past" (a row without one)
      const c = locate(x.e);
      return eventCard(x.e, { tz: (c && c.tz) || x.e.tz, heading: x.e.title || x.brand, brand: x.brand, day: dayLabel(dayKey(Date.parse(x.e.start), x.e.tz || (c && c.tz))), brandHandle: "", nowMs, pageOnly: true, row: !!row, thumb: row === true ? rowThumb : null });
    }).join("\n");
    // wave 3 (finding 8): a weekly series as one row: the weekday and hours, the place, the next six dates as pills (each its event
    // page, or the map), the rest folded behind "+N" (still links, so no event page loses its link), "not confirmed" said once
    const tzE = (e) => ((locate(e) || {}).tz) || e.tz || "America/New_York";
    const seriesCard = (list) => {
      const e = list[0].e, tz = tzE(e), wd = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "long" }).format(Date.parse(e.start));
      const pill = (x) => { const t = tzE(x.e), lab = shortDayOf(x.e, t).replace(/^\S+ /, ""); return `<li><a href="${keepsEventPage(x.e, nowMs) ? `/e/${esc(x.e.id)}/` : `/?event=${encodeURIComponent(x.e.id)}`}" aria-label="${esc(`${x.brand}, ${shortDayOf(x.e, t)}`)}">${esc(lab)}</a></li>`; };
      const n = list.filter((x) => x.e.confidence === "unsure").length;
      const note = n ? `<p class="pg-note">${n === list.length ? "Dates not confirmed" : "Some dates not confirmed"}</p>` : "";
      const link = eventLink(e), menu = Array.isArray(e.menu) && e.menu.length ? `<p class="pg-menu">Menu: ${esc(e.menu.slice(0, 8).join(", "))}</p>` : "";
      const more = list.length > 6 ? `<li><details class="pg-smore"><summary>+${list.length - 6}</summary><ul class="pg-sdates">${list.slice(6).map(pill).join("")}</ul></details></li>` : "";
      return `<li class="pg-ev pg-row pg-series">${rowThumb(e)}
<h3>${esc(e.title || list[0].brand)}</h3>
<p class="pg-when">${esc(`${wd}s \u00b7 ${timeText(e, tz)}`)}</p>
<p class="pg-where">${esc(e.venue + (e.address ? ` \u00b7 ${e.address}` : ""))}</p>
<ul class="pg-sdates">${list.slice(0, 6).map(pill).join("")}${more}</ul>
${menu}${note}${link ? `<p class="pg-links"><a href="${esc(link)}" rel="noopener">See the post</a></p>` : ""}
</li>`;
    };
    // D2: the hero card (the app's brand card: a tinted band, the brand's own logo or its initial, the name centred), the links as
    // pills, one green button; with nothing upcoming, sleepy Mattie and the way to follow the brand
    const own0 = d.images === false ? null : imageRefs().brands.get(b.slug);
    const logo = own0 && (own0.logo || own0.photo) ? `/img/shops/${own0.logo || own0.photo}` : "";
    // wave 3 (finding 10): never a letter. The brand's own picture, else the drawn scene of its next (else newest) pop-up cropped to
    // Mattie and the cup, else Mattie herself
    const artEv = !logo && d.eventArt ? [...ups, ...past].find((x) => d.eventArt.has(x.e.id)) : null;
    const disc = logo ? `<img src="${esc(logo)}" alt="" width="92" height="92" decoding="async">` : artEv ? `<img class="pg-bart" src="/art/events/${esc(artEv.e.id)}.svg" alt="" width="92" height="92" decoding="async">` : `<svg viewBox="0 0 64 64"><use href="/characters.svg#m-base"/></svg>`;
    const igLink = b.instagram && !ups.length ? `<a class="pg-btn pri" href="https://www.instagram.com/${esc(b.instagram)}/" rel="noopener">Follow @${esc(b.instagram)}</a>` : "";
    const pills = ups.length ? links : links.slice(b.instagram ? 1 : 0);
    let body = `<nav class="pg-crumb" aria-label="Breadcrumb"><a href="/">Matcha Map</a> <span aria-hidden="true">\u203a</span> <span>${esc(dn)}</span></nav>
<div class="pg-bh"><div class="pg-bband ${["pg-bt0", "pg-bt1", "pg-bt2"][tintOf(b.slug)]}"><span class="pg-bav" aria-hidden="true">${disc}</span></div>
<h1>${esc(dn)}</h1>
<p class="pg-lead">${esc(KIND[b.kind] || "Matcha brand")}${home ? ` based in ${esc(home)}` : ""}. ${ups.length ? plural(ups.length, "upcoming pop-up") + " on the map." : pastF && pastF.last ? esc(`No upcoming pop-up is posted right now; the last was on ${pastF.last}.${b.instagram ? " Follow on Instagram for the next date." : ""}`) : "No upcoming pop-ups are posted right now."}</p>
${pills.length ? `<p class="pg-sub pg-blinks">${pills.join("")}</p>\n` : ""}<p class="pg-bgo">${mapLink("brand=" + encodeURIComponent(b.slug), "See " + dn + " on the map").replace('class="pg-btn"', `class="pg-btn${ups.length ? " pri" : ""}"`)}${hc ? ` <a href="/${cityPath(hc)}">More in ${esc(hc.name)}</a>` : ""}</p>
${ups.length ? "" : `<div class="pg-bempty"><svg viewBox="0 0 64 64" aria-hidden="true"><use href="/characters.svg#m-sleepy"/></svg>${igLink}</div>\n`}</div>
`;
    // an indexable brand page (a pop-up on file) says what we hold about the brand in words a crawler reads without the script; a
    // noindex brand page stays as it was (docs/SEO-2026-12.md)
    // UX audit 2026-12-10, item 10: the dates first, right under the header (a visitor from a brand link wants "when and where next");
    // the paragraphs about the brand follow, unchanged
    if (ups.length) body += `<section><h2>Upcoming pop-ups</h2>\n<ul class="pg-list">\n${seriesGroups(ups, tzE).map((g) => (g.list.length > 1 ? seriesCard(g.list) : cards(g.list, true))).join("\n")}\n</ul></section>\n`;
    body += regularsHtml(regularsOfBrand(regulars, b.slug), { now: nowMs, own: true });
    if (indexable) body += brandAbout({ ...b, name: dn }, { ups, facts: d.brandFacts && d.brandFacts.get(b.slug), locate });
    // N8: next dates, drinks with art and the story, from extra.json when `npm run brand-extras` wrote one
    // wave 3 (finding 22): the extras block repeats the Instagram bio as its story; where the about section already quotes it, the
    // class lets pages.css keep it to once
    const bioQuoted = indexable && String(((d.brandFacts && d.brandFacts.get(b.slug)) || {}).bio || "").trim();
    body += `<div id="brand-extras"${bioQuoted ? ' class="bx-bio"' : ""} data-src="extra.json"></div><script src="/brand-extras.js" defer></script>
`;
    // design wave 2 (2026-12-13, finding 32): past pop-ups as one-line date rows, not a stack of identical cards. What every row
    // shares ("Place not posted yet", "Date not confirmed") is said once above the list; a row keeps only what is its own.
    if (past.length) {
      const pr = past.map((x) => { const c = locate(x.e); return { x, tz: (c && c.tz) || x.e.tz, noPlace: isApprox(x.e) || !x.e.venue, unsure: x.e.confidence === "unsure" }; });
      const allNoPlace = pr.every((r) => r.noPlace), allUnsure = pr.every((r) => r.unsure);
      const shared = [allNoPlace ? "Place not posted yet" : "", allUnsure ? "Date not confirmed" : ""].filter(Boolean).join(" \u00b7 ");
      const generic = (t, br) => { const n = norm(t || ""); return !n || n === norm(br) || n === norm(`${br} pop-up`) || n === norm(`${br} pop up`); };
      const rows = pr.map(({ x, tz, noPlace, unsure }) => {
        const e = x.e, time = timeText(e, tz); // the day keeps the brand beside it (the anchor text event pages are linked by); past 120 days it opens the map instead
        const kept = keepsEventPage(e, nowMs), link = eventLink(e);
        const sub = [generic(e.title, x.brand) ? "" : e.title, noPlace ? (allNoPlace ? "" : "Place not posted yet") : e.venue, unsure && !allUnsure ? "Date not confirmed" : ""].filter(Boolean).join(" \u00b7 ");
        return `<li class="pg-prow"><div class="pg-pm"><p class="pg-pd">${kept ? eventPageLink(e, x.brand, tz) : `<a href="/?event=${encodeURIComponent(e.id)}">${esc(`${x.brand}, ${shortDayOf(e, tz)}`)}</a>`} <span class="pg-pt">${esc(time)}</span></p>${sub ? `<p class="pg-psub">${esc(sub)}</p>` : ""}</div>${link ? `<a class="pg-ppost" href="${esc(link)}" rel="noopener">See the post</a>` : ""}</li>`;
      }).join("\n");
      body += `<section><h2>Past pop-ups kept on file</h2>\n${shared ? `<p class="pg-pnote">${esc(shared)}</p>\n` : ""}<ul class="pg-list pg-plist">\n${rows}\n</ul></section>\n`;
    }
    body += `<section class="pg-how"><h2>About this page</h2><p>This page lists what ${esc(dn)} has posted publicly. Everything here belongs to ${esc(dn)}; follow the links above to see it from the source. Dates come from posts, so check the post before you go.</p></section>`;
    const hn = headName(b);
    const tag = brandNames.get(norm(hn)) > 1 ? ` (@${b.slug})` : ""; // two brands with one name: the handle keeps titles and descriptions apart
    const title = `${withMatcha(hn, "pop-ups")}${tag}: dates and places`; // the handle after the words, so "matcha" is never doubled around it
    const descText = `${hn}${tag}${home ? ", " + home : ""}: ${ups.length ? plural(ups.length, "upcoming matcha pop-up") : "no upcoming pop-ups posted right now"}. Dates, places and links on Matcha Map.`;
    const desc = pastF ? brandPastDesc(`${hn}${tag}`, home, pastF, b.instagram) : indexable ? clip(descText, 158) : descText.slice(0, 154); // an indexable page's description ends on a whole word
    const canonical = `${SITE_URL}/brand/${b.slug}/`;
    const ld = [{ "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [
      { "@type": "ListItem", position: 1, name: "Matcha Map", item: SITE_URL + "/" },
      { "@type": "ListItem", position: 2, name: dn, item: canonical }] }]; // the trail's name as the page shows it (finding 36)
    const org = { "@context": "https://schema.org", "@type": "Organization", name: b.name, url: canonical };
    const same = [b.instagram ? `https://www.instagram.com/${b.instagram}/` : "", b.website, b.tiktok ? (safeUrl(b.tiktok) || "https://www.tiktok.com/@" + String(b.tiktok).replace(/^@/, "").replace(/[^A-Za-z0-9._]/g, "")) : ""].filter(Boolean);
    if (same.length) org.sameAs = same;
    // the logo only when it is a file on this site (2026-12-10): the Instagram picture address is signed and expires within days
    const own = d.images === false ? null : imageRefs().brands.get(b.slug);
    if (own && (own.logo || own.photo)) org.logo = `${SITE_URL}/img/shops/${own.logo || own.photo}`;
    ld.push(org);
    for (const it of ups) ld.push({ "@context": "https://schema.org", ...eventLd(it.e, { brand: it.brand, insta: b.instagram ? `https://www.instagram.com/${b.instagram}/` : "", website: b.website, brandPage: canonical, art: (id) => (d.eventArt && d.eventArt.has(id) ? (d.eventArt.get ? d.eventArt.get(id) || true : true) : false) }), ...(keepsEventPage(it.e, nowMs) ? { url: `${SITE_URL}/e/${it.e.id}/` } : {}) }); // 2026-12-10: tied to its own page
    const bs = stamp(`brand/${b.slug}`, shell({ title, desc, canonical, ld, body, noindex: !indexable }), newestDay(b.events.map((x) => x.e), lastmod));
    files.set(`brand/${b.slug}/index.html`, bs.html);
    if (indexable) {
      const nx = ups[0] && ups[0].e, at = nx ? locate(nx) : null;
      // two brands with one name carry the handle, as their titles do; a run that began before today reads "on now"
      const day = nx ? (dayKey(Date.parse(nx.start), nx.tz || (at && at.tz)) < dayKey(nowMs, nx.tz || (at && at.tz)) ? "on now" : shortDayOf(nx, at && at.tz)) : "";
      brandRows.push({ slug: b.slug, name: hn + tag, home, ups: ups.length, past: b.events.length - ups.length, next: nx ? { at: Date.parse(nx.start), day, city: [nx.city, nx.state].filter(Boolean).join(", ") } : null });
    }
    brandCity[b.slug] = hc ? `${hc.state.toLowerCase()}/${hc.slug}` : "";
    urls.push({ loc: canonical, lastmod: bs.lm, thin: !b.events.length && !b.city, slug: b.slug, noindex: !indexable });
  }

  // state hubs, then the /state/ index
  const stateList = [];
  const byName = (a, b) => (STATE_NAMES[a[0]] || a[0]).localeCompare(STATE_NAMES[b[0]] || b[0]);
  for (const [st, rows] of [...stateRows].sort(byName)) {
    const U = rows.reduce((n, r) => n + r.ups.length, 0), S = shopsByState.get(st) || 0;
    const earned = stateIndexable({ ups: U, shops: S, cities: rows.length });
    const shopNames = S && S <= 3 ? shops.filter((s) => s.state === st).map((s) => (s.city ? `${s.name} in ${s.city}` : s.name)) : [];
    const sx = { v2: d.v2 === true, shopCount: S, shopNames, indexable: earned, lastDay: newestDay(rows.flatMap((r) => r.ups.map((x) => x.e)), lastmod) };
    let pg = statePage(st, rows, sx);
    const thin = earned && stateThin(pg.html); // the words are the body's, the same with or without noindex
    if (thin) { pg = statePage(st, rows, { ...sx, thin }); tally.stateThin.push(st); }
    const indexable = earned && !thin;
    const s = stamp("state/" + st.toLowerCase(), pg.html, pg.lastDay, pg);
    files.set(stateHref(st) + "index.html", s.html);
    if (indexable) urls.push({ loc: `${SITE_URL}/${stateHref(st)}`, lastmod: s.lm });
    stateList.push({ st, name: STATE_NAMES[st] || st, ups: U });
  }
  if (stateList.length) {
    const s = stamp("state", statesIndexPage(stateList), lastmod);
    files.set("state/index.html", s.html);
    urls.push({ loc: SITE_URL + "/state/", lastmod: s.lm });
  }

  // size guard: drop brand pages with no events and no city first when close to a limit, then fail loudly
  const lim = d.limits || LIMITS;
  const sizeOf = () => { let n = 0; for (const t of files.values()) n += Buffer.byteLength(t); return n; };
  const OTHER = 6; // sitemap, robots, home, og and the like
  if (files.size + OTHER > lim.files * 0.9 || sizeOf() > lim.bytes * 0.9) {
    for (let i = urls.length - 1; i >= 0; i--) if (urls[i].thin) { files.delete(`brand/${urls[i].slug}/index.html`); delete stamps[`brand/${urls[i].slug}`]; delete brandCity[urls[i].slug]; urls.splice(i, 1); }
  }
  if (files.size + OTHER > lim.files || sizeOf() > lim.bytes) throw new Error(`page set too large: ${files.size} files, ${sizeOf()} bytes (limits ${lim.files} files, ${lim.bytes} bytes)`);

  // one sitemap.xml, or past 45,000 URLs an index over sitemap-1.xml, sitemap-2.xml... (docs/SEO-RULES.md, rule 6)
  // noindex brand pages keep their files and leave the sitemap
  const brandsNoindex = urls.filter((u) => u.noindex).length;
  for (let i = urls.length - 1; i >= 0; i--) if (urls[i].noindex) urls.splice(i, 1);
  const sitemaps = sitemapFiles(urls.map((u) => ({ loc: u.loc, lastmod: u.lastmod || lastmod })), d.sitemap);
  // ?city= and &from= are the query-string forms of the home, add and alerts pages that every city page links; Search Console had 1,226 of them
  // crawled as duplicates by 2026-12-06. They were never indexable (canonical to the bare page); now they are not crawled either.
  const robots = `User-agent: *\nAllow: /\nDisallow: /*?city=\nDisallow: /*?*from=\n\nSitemap: ${SITE_URL}/sitemap.xml\n`;
  const pageBytes = sizeOf();
  for (const [n, xml] of sitemaps) files.set(n, xml);
  // which city and brand pages exist, for the live app (site/cards-app.js links "More in <city>" and the brand name only to a page that is there)
  const hasPage = (c) => files.has(cityPath(c) + "index.html");
  const pagesIndex = { cities: d.cities.filter(hasPage).map((c) => ({ p: `${c.state.toLowerCase()}/${c.slug}`, n: c.name, s: c.state, la: c.lat, lo: c.lng })), brands: [...files.keys()].filter((p) => /^brand\/[^/]+\/index\.html$/.test(p)).map((p) => p.split("/")[1]).sort() };
  files.set("data/pages.json", JSON.stringify(pagesIndex));
  files.set("robots.txt", robots);
  const nCity = [...files.keys()].filter((p) => p.startsWith("city/")).length;
  homeCities.sort((a, b) => b.ups - a.ups || (b.c.pop || 0) - (a.c.pop || 0) || a.c.name.localeCompare(b.c.name));
  return { homeCities, brandRows, files, urls, lastmods: stamps, counts: { cities: nCity, brands: [...files.keys()].filter((p) => p.startsWith("brand/")).length, brandsIndexable: [...files.keys()].filter((p) => p.startsWith("brand/")).length - brandsNoindex, states: [...files.keys()].filter((p) => /^state\/[a-z]{2}\//.test(p)).length, indexable: tally.indexable, noindex: tally.noindex, queued: tally.queued, admitted: tally.admitted, queue: pace.queued, indexableByState: tally.byState, stateThin: tally.stateThin, bytes: pageBytes + [...sitemaps.values()].reduce((n, x) => n + Buffer.byteLength(x), 0) + robots.length }, registry: { brands: brandCity } };
}

// ---- home head (between the markers in site/index.html) ----
export const SEO_START = "<!-- seo:start (written by tools/gen-pages.js) -->";
export const SEO_END = "<!-- seo:end -->";
export function homeHead() {
  const title = "Matcha Map: matcha pop-ups and shops near you, by day"; // "near me" searches are the ones Google shows the site for (Search Console, 2026-12-24)
  const desc = "Find matcha pop-ups near you, day by day. One map of pop-ups, markets and shops across America, with times, places and menus.";
  const ld = { "@context": "https://schema.org", "@type": "WebSite", name: "Matcha Map", url: SITE_URL + "/", potentialAction: { "@type": "SearchAction", target: { "@type": "EntryPoint", urlTemplate: SITE_URL + "/?q={search_term_string}" }, "query-input": "required name=search_term_string" },
    publisher: { "@type": "Organization", name: "Matcha Map", url: SITE_URL + "/", logo: SITE_URL + "/icons/icon-512.png", sameAs: [INSTAGRAM_URL] } };
  return [SEO_START,
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(desc)}">`,
    `<link rel="canonical" href="${SITE_URL}/">`,
    `<meta property="og:type" content="website">`, `<meta property="og:site_name" content="Matcha Map">`,
    `<meta property="og:title" content="${esc(title)}">`, `<meta property="og:description" content="${esc(desc)}">`,
    `<meta property="og:url" content="${SITE_URL}/">`, `<meta property="og:image" content="${SITE_URL}/og.png">`,
    `<meta property="og:image:width" content="1200">`, `<meta property="og:image:height" content="630">`,
    `<meta name="twitter:card" content="summary_large_image">`, `<meta name="twitter:title" content="${esc(title)}">`,
    `<meta name="twitter:description" content="${esc(desc)}">`, `<meta name="twitter:image" content="${SITE_URL}/og.png">`,
    ldScript(ld), SEO_END].join("\n");
}
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// The 50 biggest cities as links, for the home body. The site session places <!-- cities:start --> and <!-- cities:end -->; no markers, no block.
export const CITIES_START = "<!-- cities:start -->";
export const CITIES_END = "<!-- cities:end -->";
// home: { ranked: [{ c, ups }] } from buildSite (counts.homeCities): only the indexable city pages, the most upcoming pop-ups first, then
// the most people (2026-12-10, audit item 4: 8 of the 50 biggest cities linked from the home were noindex). Without it, the 50 biggest.
export const HOME_INTRO = "Matcha Map is a free map of matcha pop-ups and matcha shops across America, read from what brands post. Pick a day to see who is pouring near you, or open a city below for its pop-ups, shops and hours.";
export function citiesBlock(cities, n = 50, home = null) {
  const top = home && home.ranked ? home.ranked.slice(0, n).map((r) => r.c) : [...cities].filter((c) => !c.extra).sort((a, b) => b.pop - a.pop || a.name.localeCompare(b.name)).slice(0, n);
  const chips = `<ul class="pg-chips">\n${top.map((c) => `<li><a href="/${cityPath(c)}">${esc(c.name)}, ${esc(c.state)}</a></li>`).join("\n")}\n</ul>`;
  if (!home) return chips;
  // what a crawler reads before the map's script runs: what the site is, how to use it, and the three hubs
  return `<p class="hix-intro">${esc(HOME_INTRO)}</p>\n<p class="hix-hubs"><a href="/weekend/">Matcha pop-ups this weekend</a> · <a href="/state/">Matcha pop-ups by state</a> · <a href="/brand/">Matcha brands</a></p>\n<p class="hix-h">Matcha pop-ups by city</p>\n${chips}`;
}
// The "Last updated" line under About, written at build from the data's own date; the app rewrites it the same way once it loads.
const UPDATED_RE = /<p id="updated" class="credit">[^<]*<\/p>/;
export const updatedLine = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : `Last updated ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}.`; };
export function patchIndex(html, cities = [], home = null) {
  const block = homeHead();
  let out = html.includes(SEO_START)
    ? html.replace(new RegExp(reEsc(SEO_START) + "[\\s\\S]*?" + reEsc(SEO_END)), () => block)
    : html.replace(/<title>[^<]*<\/title>\s*<meta name="description"[^>]*>/, () => block);
  if (out.includes(CITIES_START) && out.includes(CITIES_END)) out = out.replace(new RegExp(reEsc(CITIES_START) + "[\\s\\S]*?" + reEsc(CITIES_END)), () => `${CITIES_START}\n${citiesBlock(cities, 50, home)}\n${CITIES_END}`);
  const line = home && home.generated ? updatedLine(home.generated) : "";
  if (line) out = out.replace(UPDATED_RE, () => `<p id="updated" class="credit">${esc(line)}</p>`);
  return out;
}

// ---- main ----
export function loadData({ root = ROOT, now = new Date() } = {}) {
  const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), "utf8"));
  const ev = read("site/data/events.json");
  return {
    now, generated: ev.generated, events: pagedNow(ev.events, now),
    cities: loadCities(root), sources: read("data/sources.json"), regulars: loadRegulars(root),
    prevPages: (() => { try { return read("data/pages-lastmod.json"); } catch { return {}; } })(),
    shops: readSiteShops(root).shops || [], // every field: site/data/shops.json is the slim file now
    cityFeeds: new Set(fs.existsSync(path.join(root, "site/feeds")) ? fs.readdirSync(path.join(root, "site/feeds")).filter((n) => n.endsWith(".ics")).map((n) => n.slice(0, -4)) : []),
    eventArt: eventArtSizes(path.join(root, "site/art/events")),
    cityOg: new Set(fs.existsSync(path.join(root, "site/og")) ? fs.readdirSync(path.join(root, "site/og")).filter((n) => /^city-.*.png$/.test(n)).map((n) => n.slice(0, -4)) : []),
    brandPictures: (() => { try { return new Map(read("site/data/brands.json").brands.filter((x) => String(x.picture || "").startsWith("https://")).map((x) => [handleSlug(x.handle), x.picture])); } catch { return new Map(); } })(),
    // the bio and home city brands.json holds, for the brand pages that earn an index (brandAbout)
    brandFacts: (() => { try { return new Map(read("site/data/brands.json").brands.map((x) => [handleSlug(x.handle), { bio: x.bio || "", home_city: x.home_city || "", home_state: x.home_state || "" }])); } catch { return new Map(); } })(),
    watchlist: fs.existsSync(path.join(root, "data/watchlist.json")) ? read("data/watchlist.json") : { accounts: [] },
    // the pace queue (rule 9): the pages the last passing gate run indexed, and how many newly earned pages this run may admit
    priorIndexable: (() => { const s = readState(root); return s && Array.isArray(s.indexable) ? new Set(s.indexable) : null; })(),
    // the gate's last passing stamps (rule 2): a page whose hash holds against them keeps their lastmod
    gatePages: (() => { const s = readState(root); return s && s.pages && typeof s.pages === "object" ? s.pages : {}; })(),
    paceCap: Number(process.env.SEO_PACE_LIMIT) || PACE_ADMIT,
    artIndex: (() => { try { return read("site/art/index.json"); } catch { return null; } })(),
    // the city heroes' map crops (tools/city-crops.js) that are on disk; a city without one keeps the drawn map
    crops: (() => { try { return Object.fromEntries(Object.entries(read("data/city-crops.json")).filter(([k]) => fs.existsSync(path.join(root, "site", "city-crops", k + ".webp")))); } catch { return {}; } })(),
    v2: process.env.CITY_V2 === "off" ? null : process.env.CITY_V2 && process.env.CITY_V2 !== "all" ? new Set(process.env.CITY_V2.split(",").map((x) => x.trim()).filter(Boolean)) : true, // "off" for the plain template, "nc/raleigh,nc/clayton" for a few; default: every page (2026-11-27)
  };
}

export function run({ root = ROOT, now = new Date() } = {}) {
  const data = loadData({ root, now });
  const out = buildSite(data);
  const lastmods = { ...out.lastmods };
  for (const k of Object.keys(data.prevPages)) if (k.startsWith("e/") || k === "world" || k.startsWith("world/")) lastmods[k] = data.prevPages[k]; // the event pages' stamps belong to gen-event-pages.js, the world pages' to gen-world-pages.js
  fs.writeFileSync(path.join(root, "data/pages-lastmod.json"), JSON.stringify(lastmods) + "\n"); // not under site/: the live app must not load it
  const site = path.join(root, "site");
  const onDisk = dirsWithIndex(path.join(site, "brand")); // published before this run: a brand page missing now gets a 301 (rule 3)
  for (const dir of ["city", "brand", "state"]) fs.rmSync(path.join(site, dir), { recursive: true, force: true });
  const isSitemap = (p) => /^sitemap(-\d+)?\.xml$/.test(p);
  for (const [p, text] of out.files) { if (isSitemap(p)) continue; const f = path.join(site, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); }
  writeSitemaps(site, new Map([...out.files].filter(([p]) => isSitemap(p))));
  if (out.brandRows.length) { fs.mkdirSync(path.join(site, "brand"), { recursive: true }); fs.writeFileSync(path.join(site, "brand", "index.html"), brandsIndexPage(out.brandRows)); }
  if (root === ROOT) writeStatic(); // site/static.css, the file these pages link (built from the sources, so a test tree skips it)
  writeRedirects(root, patchState(root, (s) => {
    updateRegistry(s, "brands", out.registry.brands, onDisk);
    // what the daily report and the gate print about the queue; the gate's own keys (indexable, pages) move only when it passes
    s.queue = { updated: new Date(now).toISOString().slice(0, 10), cap: data.paceCap, admitted: out.counts.admitted, queued: out.counts.queued, next: out.counts.queue.slice(0, 10) };
  }));
  const ix = path.join(site, "index.html");
  const html = fs.readFileSync(ix, "utf8"), next = patchIndex(html, data.cities, { ranked: out.homeCities, generated: data.generated });
  if (next !== html) fs.writeFileSync(ix, next);
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const o = run();
  console.log(`pages: ${o.counts.cities} city pages, ${o.counts.brands} brand pages (${o.counts.brandsIndexable} indexable), ${o.urls.length} sitemap urls, ${(o.counts.bytes / 1048576).toFixed(2)} MB; pace: ${o.counts.admitted} newly indexable admitted, ${o.counts.queued} earned and waiting; state hubs under the thin floor (noindex): ${o.counts.stateThin.length ? o.counts.stateThin.join(", ") : "none"}`);
}
