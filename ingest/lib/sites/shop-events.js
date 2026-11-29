// Events sold or listed on a brand's web store (rung 3 of the own-sites lane, 2026-11-29). Used by ownsites.js inside its per-host
// loop, with the home page already in hand; not a crawler of its own.
//
// Shopify (home page carries cdn.shopify.com, /cdn/shop/ or Shopify.theme): `/products.json?limit=250` is public JSON the store
// serves itself, allowed by Shopify's default robots.txt (checked 2026-11-29; the fetcher checks each store's own file). One fetch
// gives every product's title, handle, type, tags, body and dates. A product is an event when its title carries a date the extractor
// reads and the title, type or tags carry an event word (pop-up, event, ticket, tasting, workshop, class, market, experience); the item
// is the title plus the first dated or venue-like lines of the body, URL `https://<host>/products/<handle>`. A title with no readable
// date is not an event; a product not updated in the last UPDATED_DAYS is last season's (a year-less "Dec 6" in an old listing would
// roll to next year); the extractor drops past dates and dates more than 60 days out. Blind probes of /collections/events,
// /pages/events and /pages/pop-ups answered 404 on the four stores tried, so no URL is guessed: the events pages a store links from its
// home page are read by ownsites' eventLinks, and on a store's dedicated events page (path says events, pop-ups, schedule or calendar)
// readEventsPage keeps every dated, timed line, not only those under a heading (a Shopify page body has no heading of its own).
// Square Online (host *.square.site, or editmysite.com assets with square.online): the HTML is an empty shell, the page text and the
// "Events" route's content load through the site's CMS API in the browser; /s/appointments answered 404. Nothing readable without a
// browser, so a Square store is counted (stats.square) and left alone.
import { findDates, refDate } from "../extract.js";
import { tzFor } from "../tz.js";
import { htmlToLines, decode } from "../html.js";

export const UPDATED_DAYS = 120;
const EVENT_WORD = /pop[\s-]?ups?|\bevents?\b|\btickets?\b|\btasting|\bworkshop|\bclass(?:es)?\b|\bmarket\b|\bexperience\b|\bceremony\b|\bmeet ?up\b|\bsocial\b|\bparty\b|\bnight\b/i;
const TIME = /\b\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)|\b\d{1,2}:\d{2}\b|\bnoon\b/i;
const EVENTS_PATH = /(?:events?|pop-?ups?|schedule|calendar)(?:\/|$)/i;

// What runs the store, from its home page: "shopify", "square" or null.
export function platform(html, url) {
  let host = ""; try { host = new URL(url).hostname; } catch { /* no host */ }
  if (/\.square\.site$/i.test(host)) return "square";
  const h = String(html || "");
  if (/cdn\.shopify\.com|\/cdn\/shop\/|Shopify\.theme\b|shopify-section/i.test(h)) return "shopify";
  if (/editmysite\.com/i.test(h) && /square\.online|squarecdn\.com/i.test(h)) return "square";
  return null;
}

export const productsUrl = (url) => new URL("/products.json?limit=250", url).href;
export const isEventsPath = (url) => { try { return EVENTS_PATH.test(new URL(url).pathname); } catch { return false; } };

const refFor = (source, now) => refDate(now, tzFor({ city: source.home_city, state: source.home_state }) || "America/New_York");

// products.json text -> RawItems for the store's events. now: the reference day.
export function shopifyItems(json, source, pageUrl, now = new Date()) {
  let products; try { products = JSON.parse(json)?.products; } catch { return []; }
  if (!Array.isArray(products)) return [];
  const ref = refFor(source, now);
  const since = new Date(now).getTime() - UPDATED_DAYS * 86400000;
  const items = [];
  for (const p of products) {
    const title = decode(String(p.title || "")).replace(/\s+/g, " ").trim();
    if (!title || !p.handle) continue;
    const words = [title, p.product_type, ...[].concat(p.tags || [])].filter(Boolean).join(" | ");
    if (!findDates(title, ref).length || !EVENT_WORD.test(words)) continue;
    const touched = Date.parse(p.updated_at || p.published_at || p.created_at || "");
    if (touched && touched < since) continue;
    // The body often prints the time and the place: keep its first lines that carry a date, a time or an address-like number.
    const body = htmlToLines(String(p.body_html || "")).filter((l) => l.length <= 240 && (findDates(l, ref).length || TIME.test(l) || /\b\d{2,5}\s+[A-Z][a-z]/.test(l) || /\b(?:at|@)\s+[A-Z]/.test(l))).slice(0, 3);
    const text = [title, ...body].map((x) => x.replace(/[.\s]+$/, "")).join(". ").replace(/\s+/g, " ").trim();
    items.push({ source_url: new URL(`/products/${p.handle}`, pageUrl).href, text, maxAheadDays: 60, handle: source.instagram || null, source_hint: source, published_at: p.published_at || null });
  }
  return items;
}

// A store's dedicated events page -> RawItems: every dated line that (with its neighbours) carries a time of day; a line repeated on
// the page (navigation) is not one, and a neighbour line travels with one dated line only (the line after one event is not the line
// before the next).
export function readEventsPage(html, source, pageUrl, now = new Date()) {
  const ref = refFor(source, now);
  const lines = htmlToLines(html);
  const count = new Map();
  for (const l of lines) count.set(l, (count.get(l) || 0) + 1);
  const items = [], seen = new Set(), used = new Set();
  lines.forEach((l, i) => {
    if (l.length > 300 || count.get(l) > 1 || !findDates(l, ref).length) return;
    const near = (j) => (j >= 0 && j < lines.length && !used.has(j) && !findDates(lines[j], ref).length && lines[j].length < 120 && count.get(lines[j]) === 1 ? lines[j] : "");
    const before = near(i - 1), after = near(i + 1);
    const text = [before, l, after].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
    if (seen.has(text) || !TIME.test(text)) return;
    seen.add(text);
    if (before) used.add(i - 1);
    if (after) used.add(i + 1);
    used.add(i);
    items.push({ source_url: pageUrl, text, maxAheadDays: 60, handle: source.instagram || null, source_hint: source });
  });
  return items;
}
