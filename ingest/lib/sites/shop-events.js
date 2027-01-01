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
// Tickets sold as variants ("01/02 Sat 10:00am" under one class; Kettl, 2026-12-24): variantItems below, one item per variant still for
// sale, only when the product names matcha and its body prints a street address (Kettl sells classes in two cities from one store).
// Square Online (host *.square.site, or editmysite.com assets with square.online): the HTML is an empty shell, the page text and the
// "Events" route's content load through the site's CMS API in the browser; /s/appointments answered 404. Nothing readable without a
// browser, so a Square store is counted (stats.square) and left alone.
import { findDates, findTime, parseAddress, refDate } from "../extract.js";
import { hasMatcha } from "../../adapters/mato.js";
import { tzFor, zonedIso } from "../tz.js";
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
// Dates written out (month and day, or numeric): a bare weekday ("Saturday", "this weekend") on a shop or brand page is hours or a standing
// day, not one event, so the own-site readers take explicit dates only.
export const explicitDates = (text, ref) => findDates(text, ref).filter((d) => ["md", "dm", "num"].includes(d.kind));

export const VARIANT_DAYS = 30;
// One product whose variants are dated tickets -> RawItems with the day, the time and the address set.
export function variantItems(p, source, pageUrl, now = new Date()) {
  const dated = (p.variants || []).filter((v) => v.available && findTime(v.title || "") && /^\s*(?:[A-Za-z]{3,9}\.?,?\s+)?\d{1,2}\/\d{1,2}\b|^\s*[A-Za-z]{3,9}\.?,?\s+(?:[A-Za-z]{3,9}\.?\s+)?\d{1,2}\b/.test(v.title));
  if (!dated.length || !hasMatcha(p.title)) return [];
  const body = htmlToLines(String(p.body_html || "")).join(" ").replace(/\s+/g, " ").replace(/\bGreenpoint,? NY\b/, "Brooklyn, NY").replace(/\bLA,? CA\b/, "Los Angeles, CA");
  const a = parseAddress(body);
  if (!a?.address) return [];
  const state = a.state || source.home_state, city = a.city || source.home_city, tz = tzFor({ city, state }) || "America/New_York", ref = refDate(now, tz);
  const title = decode(String(p.title)).replace(/^\s*class\s*\|\s*/i, "").replace(/\s+/g, " ").trim(), out = [], limit = now.getTime() + VARIANT_DAYS * 86400000;
  for (const v of dated) {
    const d = explicitDates(v.title, ref)[0]?.dates[0], t = findTime(v.title);
    if (!d) continue;
    const start = zonedIso(tz, d.y, d.mo, d.d, t.start.h, t.start.mi);
    if (Date.parse(start) < now.getTime() || Date.parse(start) > limit) continue;
    out.push({
      source_url: `${new URL(`/products/${p.handle}`, pageUrl).href}?variant=${v.id}`, text: `${title} class, ${v.title}, ${a.address}`, handle: source.instagram || null, source_hint: source, published_at: p.published_at || null,
      hints: { start, end: t.end ? zonedIso(tz, d.y, d.mo, d.d, t.end.h, t.end.mi) : null, all_day: false, tz, venue: `${source.brand} ${a.address.replace(/^\d+\s+/, "").replace(/\s+(?:unit|suite|ste|#).*$/i, "")}`, address: a.address, city, state, title: `${title} (class)`, ticket_url: new URL(`/products/${p.handle}`, pageUrl).href },
    });
  }
  return out;
}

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
    if (!explicitDates(title, ref).length && EVENT_WORD.test(words)) { items.push(...variantItems(p, source, pageUrl, new Date(now))); continue; }
    if (!explicitDates(title, ref).length || !EVENT_WORD.test(words)) continue;
    const touched = Date.parse(p.updated_at || p.published_at || p.created_at || "");
    if (touched && touched < since) continue;
    // The body often prints the time and the place: keep its first lines that carry a date, a time or an address-like number.
    const body = htmlToLines(String(p.body_html || "")).filter((l) => l.length <= 240 && (explicitDates(l, ref).length || TIME.test(l) || /\b\d{2,5}\s+[A-Z][a-z]/.test(l) || /\b(?:at|@)\s+[A-Z]/.test(l))).slice(0, 3);
    const text = [title, ...body].map((x) => x.replace(/[.\s]+$/, "")).join(". ").replace(/\s+/g, " ").trim();
    items.push({ source_url: new URL(`/products/${p.handle}`, pageUrl).href, text, maxAheadDays: 60, handle: source.instagram || null, source_hint: source, published_at: p.published_at || null });
  }
  return items;
}

// Calendar widgets print a date one token a line ("Dec" / "6" / "Sun" / "2:00 pm" / "-" / "4:00 pm"): runs of short lines are joined
// back into one line before the dates are read.
export function joinShortLines(lines, max = 10) {
  const out = [];
  let run = [];
  const flush = () => { if (run.length) out.push(run.join(" ")); run = []; };
  for (const l of lines) {
    if (l.length <= max && !UI_LINE.test(l)) { run.push(l); continue; }
    flush(); out.push(l); // a long line, or a button or price tag, which never joins a date
  }
  flush();
  return out;
}
const UI_LINE = /^(?:get tickets|read more(?: details below)?!?|buy(?: now| tickets)?|register(?: now)?|rsvp|sold out|a few left|only \d+ left|learn more|more info|details|share|add to calendar|\$[\d.,]+(?:\s*usd)?|free|recurring|part of series|featured|adult'?s only|all ages)$/i;

// An events page -> RawItems, read as cards: every line with an explicit date starts one; the line before it (a title) and up to four lines
// after it (title, venue, address) travel with it until the next card's date or title, a long paragraph or a button; a following line that
// names the same day ("Dec 6 Sun 2:00 pm - 4:00 pm" then "Matcha Set! 12/06") is the same card. The card must carry a time of day; a line
// repeated on the page (navigation) is not one, and a line travels with one card only.
export function readEventsPage(html, source, pageUrl, now = new Date()) {
  const ref = refFor(source, now);
  const lines = joinShortLines(htmlToLines(html));
  const count = new Map();
  for (const l of lines) count.set(l, (count.get(l) || 0) + 1);
  const days = (l) => new Set(explicitDates(l, ref).flatMap((d) => d.dates.map((x) => `${x.y}-${x.mo}-${x.d}`)));
  const dated = (l) => days(l).size > 0;
  // A line repeated on the page is navigation, unless it is an address (the venue's street repeats under every card of a calendar).
  // So are the hours and the town: cards share "10am - 2pm" and "greenville, sc" (Littlefoot Matcha, 2027-01-01).
  const closes = (l) => (l.length <= 30 && TIME.test(l)) || /^[A-Za-z .'-]{3,30},\s*[A-Za-z]{2}(?:\s+\d{5})?$/.test(l);
  const address = (l) => /\b\d{2,5}\s+[A-Z]/.test(l) || closes(l);
  const plain = (j) => j >= 0 && j < lines.length && !used.has(j) && (count.get(lines[j]) === 1 || address(lines[j])) && lines[j].length <= 120 && !dated(lines[j]) && !UI_LINE.test(lines[j]);
  const items = [], seen = new Set(), used = new Set();
  lines.forEach((l, i) => {
    if (l.length > 300 || count.get(l) > 1 || used.has(i) || !dated(l)) return;
    const mine = days(l);
    const sameDay = (j) => j < lines.length && !used.has(j) && lines[j].length <= 120 && dated(lines[j]) && [...days(lines[j])].every((d) => mine.has(d));
    const parts = [], took = [i];
    // The line before is a title; the hours or the town there close the card above ("greenville, sc" stood over a Washington date).
    if (plain(i - 1) && !closes(lines[i - 1])) { parts.push(lines[i - 1]); took.push(i - 1); }
    parts.push(l);
    for (let j = i + 1; j < lines.length && parts.length < 6; j++) {
      if (lines[j].length > 120) break;
      if (dated(lines[j])) { if (!sameDay(j)) break; parts.push(lines[j]); took.push(j); continue; }
      // Once the card has its time, a line right before the next card's date is that card's title, not this card's venue.
      if (TIME.test(parts.join(" ")) && j + 1 < lines.length && dated(lines[j + 1]) && !sameDay(j + 1)) break;
      if (!plain(j)) continue;
      parts.push(lines[j]); took.push(j);
    }
    const text = parts.join(" ").replace(/\s+/g, " ").trim();
    if (seen.has(text) || !TIME.test(text)) return;
    seen.add(text);
    took.forEach((j) => used.add(j));
    items.push({ source_url: pageUrl, text, maxAheadDays: 60, handle: source.instagram || null, source_hint: source });
  });
  return items;
}
