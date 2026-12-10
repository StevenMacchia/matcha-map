// Writes site/data/events-slim.json: what the list rows and the map pins need, nothing else, so the first paint does
// not wait for descriptions, posts, evidence and remote photo URLs. site/app.js loads this first, then
// site/data/events-cards.json (the same events with what a card reads) in the background, and swaps it in by id.
// Run by `npm run pages`, `npm run feeds` and the daily run's page step (ingest/daily.js).
// site/data/events.json stays whole (every event, every field) for the generators and the promote page; the map stopped
// loading it on 2026-12-10 (4.2 MB raw, 646 KB on the wire, mostly pipeline fields no card reads; docs/PERFORMANCE.md).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validated } from "../ingest/lib/validated.js"; // the map's pins are validated-only (owner, 2026-12-03: the pages carry every event, the pins do not)

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Fields kept as they are. The extras past the spec's list are read by the row and the pin: tz (the "today" and
// "tomorrow" words), category (the filter chips), source_id (the brand fallback), hours (an all-day row's time line),
// geocode_source (the approximate-pin rule), title and address (the pin label, "Near <city>").
const KEEP = ["id", "brand", "handle", "start", "end", "all_day", "venue", "city", "state", "lat", "lng", "status", "confidence", "kind", "approx",
  "series", "tz", "category", "source_id", "hours", "geocode_source", "title", "address"];

export function slimEvent(e) {
  const o = {};
  for (const k of KEEP) if (e[k] !== undefined && e[k] !== null) o[k] = e[k];
  if (e.country && e.country !== "US") o.country = e.country; // a US event stays exactly as it was (a row with no country is a US row)
  // menu names only: a menu item may be an object with a price in the full record
  if (Array.isArray(e.menu) && e.menu.length) o.menu = e.menu.map((m) => (m && typeof m === "object" ? m.name || m.item || "" : String(m))).filter(Boolean);
  const loc = e.image && typeof e.image.local === "string" ? e.image.local : "";
  if (loc) o.image = { local: loc };
  return o;
}

// What a card, the share text and "also nearby" read from an event (site/app.js, site/cards.js, site/shopcard.js,
// site/story.js), on top of the slim fields. A whitelist on purpose: a new pipeline field stays out of the served file until
// a card reads it, and then it is added here. image keeps local, url (the card's remote fallback), credit, width and height;
// image_url (a copy of image.url on most events) only when there is no image.url. Left out: source_text, validated_from,
// validated_by, validated_quote, read_from, extracted_by, first_seen, last_seen, via, flyer, hold, reproved, validated.
// ingest/lib/write.js KEEP_PAST_DAYS (not imported: write.js pulls in the whole ingest); test/slim-events.test.js keeps them equal.
export const KEEP_PAST_DAYS = 30;
const CARD_KEEP = [...KEEP, "country", "menu", "description", "posts", "links", "evidence", "source_url", "price", "pay", "zip"];
const IMAGE_KEEP = ["local", "url", "credit", "width", "height"];

export function cardEvent(e) {
  const o = {};
  for (const k of CARD_KEEP) if (e[k] !== undefined && e[k] !== null) o[k] = e[k];
  if (e.image && typeof e.image === "object") {
    const im = {};
    for (const k of IMAGE_KEEP) if (e.image[k] !== undefined && e.image[k] !== null) im[k] = e.image[k];
    if (Object.keys(im).length) o.image = im;
  }
  if (e.image_url && !(o.image && o.image.url)) o.image_url = e.image_url;
  return o;
}

// The events the map can show: validated, and not past by more than KEEP_PAST_DAYS (the ingest's own cut, ingest/lib/write.js)
// at the time the data was written. The app's Recent toggle and a ?event= link open any of them, so both files hold the same ids.
export function onMap(data) {
  const at = Date.parse(data && data.generated);
  return (e) => {
    if (!validated(e)) return false;
    if (isNaN(at)) return true;
    const st = Date.parse(e.start), en = e.end ? Date.parse(e.end) : st + 86400000;
    return isNaN(en) || at - en <= KEEP_PAST_DAYS * 86400000;
  };
}

export function cardsData(data) {
  return { generated: data.generated, cards: true, events: (data.events || []).filter(onMap(data)).map(cardEvent) };
}

// Only validated events (ingest/lib/validated.js): site/data/events.json carries every event since 2026-12-03, unvalidated ones for the
// pages, and this file is what the map draws its pins and list from (site/app.js lands the full record only on an id it holds here).
// A class (kind "class", data/KINDS.md) stays in with its kind: this file is cached up to 600 s, so the map decides with the
// visitor's clock whether it is on its day (site/classday.js), not this generator.
export function slimData(data) {
  return { generated: data.generated, slim: true, events: (data.events || []).filter(onMap(data)).map(slimEvent) };
}

export function writeSlim(siteDir = path.join(root, "site")) {
  const from = path.join(siteDir, "data", "events.json");
  if (!fs.existsSync(from)) return null;
  const data = JSON.parse(fs.readFileSync(from, "utf8")), out = slimData(data);
  const to = path.join(siteDir, "data", "events-slim.json");
  fs.writeFileSync(to, JSON.stringify(out));
  const cards = path.join(siteDir, "data", "events-cards.json");
  fs.writeFileSync(cards, JSON.stringify(cardsData(data)));
  return { file: to, count: out.events.length, bytes: fs.statSync(to).size, cardsBytes: fs.statSync(cards).size };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = writeSlim();
  console.log(r ? `slim: ${r.count} events, ${r.bytes} bytes -> site/data/events-slim.json; ${r.cardsBytes} bytes -> site/data/events-cards.json` : "slim: no site/data/events.json");
}
