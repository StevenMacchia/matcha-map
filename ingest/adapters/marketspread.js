// MarketSpread vendor profiles (marketspread.com/vendor/<id>/<slug>/), rung 22.
// robots.txt (2026-11-22): `User-agent: * / Disallow:` (nothing disallowed), so public pages may be read at 1 request per second.
// What the site shows: a vendor profile lists the MARKETS the vendor belongs to (name, address) but no dates. A market page lists its
// event days; an event page lists the attending vendors only once they are confirmed ("currently tentative and are not being
// displayed" otherwise). So an event is created only when the event page itself links the vendor's profile: the vendor is confirmed
// for that day. A vendor that is merely a member of a market never gets a guessed date.
// Per vendor: 1 vendor page + up to MAX_MARKETS market pages + up to MAX_EVENTS event pages (the next days), only days in the next 45.
//
// Layout of 2026-12 (read 2026-12-24; the markup above it matched nothing any more, so every MarketSpread source read as empty): the vendor
// page itself prints the vendor's booked days under "Next at" and "Coming up", each linking its event page; markets with none say "No
// upcoming dates". The event page carries schema.org Event JSON-LD (start and end with the zone, street address) and links every
// attending vendor. The old path stays for a page that has no such block.
import { decode } from "../lib/html.js";
import { findTime, parseAddress } from "../lib/extract.js";
import { zonedIso, tzFor } from "../lib/tz.js";

const BASE = "https://marketspread.com";
export const MAX_MARKETS = 3, MAX_EVENTS = 5, WINDOW_DAYS = 45;
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const text = (h) => decode(String(h || "").replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

export const vendorId = (url) => /marketspread\.com\/vendor\/(\d+)/.exec(String(url || ""))?.[1] || null;

// Vendor page -> [{id, url, name, address}] markets.
export function parseMarkets(html) {
  const out = [], seen = new Set();
  for (const m of String(html).matchAll(/<a\b[^>]*href="\s*(\/market\/(\d+)\/[a-z0-9-]+\/?)\s*"[^>]*>([\s\S]*?)<\/a>/gi)) {
    if (seen.has(m[2])) continue;
    seen.add(m[2]);
    const name = text(/<h3[^>]*card-title[^>]*>([\s\S]*?)<\/h3>/i.exec(m[3])?.[1]);
    const address = text(/fa-map-marker[^>]*><\/i>\s*<div[^>]*>([\s\S]*?)<\/div>/i.exec(m[3])?.[1]);
    if (name) out.push({ id: m[2], url: BASE + m[1].replace(/\/?$/, "/"), name, address });
  }
  return out;
}

// Market page -> event page URLs in listed order (the market's next days).
export function parseEventLinks(html) {
  const out = [];
  for (const m of String(html).matchAll(/href="(\/market\/\d+\/[a-z0-9-]+\/events\/\d+\/)"/gi)) if (!out.includes(BASE + m[1])) out.push(BASE + m[1]);
  return out;
}

// Vendor page -> the event pages of the days it is booked for ("Next at", "Coming up", and a market row with a next day), in order.
export function parseUpcoming(html) {
  const h = String(html), end = h.search(/vp-more-wrap|<footer/), out = [];
  for (const m of h.slice(0, end < 0 ? undefined : end).matchAll(/href="(\/market\/\d+\/[a-z0-9-]+\/events\/\d+\/)"/gi)) if (!out.includes(BASE + m[1])) out.push(BASE + m[1]);
  return out;
}
export const newLayout = (html) => /class="[^"]*\bvp-where\b/.test(String(html));

// Vendor page -> {name, city, state, handle}: the header line "Vendor \u00b7 Sarasota, FL" and the Instagram link when the vendor gave one.
export function parseVendor(html) {
  const h = String(html), at = /vp-type"[^>]*>\s*<span>[^<]*?\u00b7\s*([^<]+?),\s*([A-Z]{2})\s*</.exec(h);
  const ig = [...h.matchAll(/href="https?:\/\/(?:www\.)?instagram\.com\/([A-Za-z0-9._]+)\/?(?:\?[^"]*)?"/g)].map((m) => m[1].toLowerCase()).find((x) => !/^(marketspread|p|reel|explore)$/.test(x));
  return { name: text(/id="vp-name"[^>]*>([\s\S]*?)<\/h1>/.exec(h)?.[1]) || null, city: at ? decode(at[1]).trim() : null, state: at?.[2] || null, handle: ig || null };
}

// The Event of an event page's JSON-LD -> the same shape as parseEvent, or null.
function ldEvent(html) {
  for (const m of String(html).matchAll(/<script[^>]*ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let j; try { j = JSON.parse(m[1]); } catch { continue; }
    const e = [].concat(j["@graph"] || j).find((x) => x?.["@type"] === "Event");
    const d = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(e?.startDate || "");
    if (!d) continue;
    const en = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(e.endDate || ""), a = e.location?.address || {};
    return {
      cancelled: /Cancelled|Postponed/i.test(e.eventStatus || ""), date: { y: +d[1], mo: +d[2], d: +d[3] },
      time: { start: { h: +d[4], mi: +d[5] }, end: en && en[1] === e.startDate.slice(0, 10) ? { h: +en[2], mi: +en[3] } : null },
      address: a.streetAddress ? { address: a.streetAddress, city: a.addressLocality || null, state: a.addressRegion || null, zip: a.postalCode || null } : null,
      market: e.location?.name || e.name || null, title: e.name || null,
    };
  }
  return null;
}

// Event page -> {attending: [vendor ids], tentative, start:{y,mo,d,h,mi}|null, end, address, title}.
export function parseEvent(html) {
  const body = String(html).slice(String(html).indexOf("<body"));
  const t = text(body);
  const attending = [...new Set([...body.matchAll(/href="\/vendor\/(\d+)\//g)].map((m) => m[1]))];
  const ld = ldEvent(html);
  if (ld) return { attending, tentative: !attending.length, ...ld };
  const d = /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2}),\s+(\d{4})\s*@\s*(.{0,30})/.exec(t);
  const time = d ? findTime(d[4]) : null;
  const addr = parseAddress(/Location\s+(.{10,120}?)\s+(?:Contact|Around the web)/.exec(t)?.[1] || "");
  return {
    attending, tentative: /currently tentative|not being displayed/i.test(t),
    date: d ? { y: +d[3], mo: MONTHS[d[1].toLowerCase()], d: +d[2] } : null, time,
    address: addr, title: text(/<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(body)?.[1]),
    market: text(/<h2[^>]*>\s*<strong>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i.exec(body)?.[1]),
  };
}

export function eventToRaw(ev, url, source, marketName) {
  if (!ev.date) return null;
  const state = ev.address?.state || source.home_state || null, city = ev.address?.city || source.home_city || null;
  const tz = tzFor({ city, state }) || "America/New_York";
  const { y, mo, d } = ev.date;
  const start = ev.time ? zonedIso(tz, y, mo, d, ev.time.start.h, ev.time.start.mi) : zonedIso(tz, y, mo, d, 0, 0);
  return {
    source_url: url, text: `${source.brand} at ${marketName || ev.market}`, handle: source.instagram || null,
    hints: {
      start, end: ev.time?.end ? zonedIso(tz, y, mo, d, ev.time.end.h, ev.time.end.mi) : null, tz, all_day: !ev.time,
      venue: marketName || ev.market || null, address: ev.address?.address || null, city, state, title: `${source.brand} at ${marketName || ev.market}`,
    },
  };
}

// A vendor's booked days -> [RawItem]. Each day is read on its own event page, which must link the vendor (id) among those attending.
export async function vendorDays(html, id, source, get, now) {
  const limit = now.getTime() + WINDOW_DAYS * 86400000, out = [];
  for (const url of parseUpcoming(html).slice(0, MAX_EVENTS)) {
    const p = await get(url);
    if (!p.ok) continue;
    const ev = parseEvent(p.text);
    if (!ev.date || ev.cancelled || !ev.attending.includes(id)) continue;
    const t = Date.UTC(ev.date.y, ev.date.mo - 1, ev.date.d, 12);
    if (t < now.getTime() - 86400000 || t > limit) continue;
    const raw = eventToRaw(ev, url, source, ev.market);
    if (raw) out.push(raw);
  }
  return out;
}

export default {
  name: "marketspread",
  matches(source) { try { return new URL(source.schedule_url).hostname.replace(/^www\./, "") === "marketspread.com"; } catch { return false; } },
  async fetch(source, ctx) {
    const id = vendorId(source.schedule_url);
    if (!id) return [];
    const page = await ctx.fetcher.get(source.schedule_url.replace(/\/products\/?$/, "/"));
    if (!page.ok) throw new Error(page.blocked ? "blocked by robots.txt" : `HTTP ${page.status || "error"}`);
    const now = new Date(ctx.now || Date.now()), limit = now.getTime() + WINDOW_DAYS * 86400000;
    if (newLayout(page.text)) return vendorDays(page.text, id, source, (u) => ctx.fetcher.get(u), now);
    const out = [];
    let events = 0;
    for (const mk of parseMarkets(page.text).slice(0, MAX_MARKETS)) {
      const mp = await ctx.fetcher.get(mk.url);
      if (!mp.ok) continue;
      for (const url of parseEventLinks(mp.text)) {
        if (events >= MAX_EVENTS) break;
        const ep = await ctx.fetcher.get(url);
        events++;
        if (!ep.ok) continue;
        const ev = parseEvent(ep.text);
        if (!ev.date || !ev.attending.includes(id) || ev.tentative && !ev.attending.length) continue;
        const t = Date.UTC(ev.date.y, ev.date.mo - 1, ev.date.d, 12);
        if (t < now.getTime() - 86400000 || t > limit) continue;
        const raw = eventToRaw({ ...ev, address: ev.address?.address ? ev.address : parseAddress(mk.address) }, url, source, mk.name);
        if (raw) out.push(raw);
      }
    }
    return out;
  },
};
