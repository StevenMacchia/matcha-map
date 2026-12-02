// The storefronts the site shows, in three files (perf lane, 2026-11-25). data/shops.json is the source of truth (every row,
// every field the pipeline keeps). The site layer is the rows that may be drawn: verified, or confirmed by a public page or
// Overture, not closed, "serves" rows unless SHOPS_SERVES=0. It reaches the browser as
//   site/data/shops.json          slim rows for the first paint: what a pin, a group and a list row draw and what the
//                                 at-shop pairing and the open-now dot read (id, name, lat, lng, city, state, tier, hours).
//                                 Same file name and same key names as before, so a page cached under the old app.js still
//                                 draws its pins; only the card details are missing there.
//   site/data/shops/<ST>.json     the card's details, one file per state: { state, shops: { <id>: { address, website, ... } } },
//                                 fetched when a shop's card opens (state "_" for rows with no state).
//   site/data/shops-photos.json   { photos: { <id>: image_url } } for the pins' pictures, fetched once the picture loader
//                                 opens (site/pics.js), so the first paint never carries 3,800 photo addresses.
// Fields the site never reads (overture_id, overture_sources, fetched, source_url, read, confirmed_via, geocode_source, the
// liveness bookkeeping, cuisine, phone) stay in data/shops.json only.
// Everything that used to read the full site/data/shops.json (gen-pages, the shop gate, the social plan, tests) calls
// readSiteShops(), which gives the same rows it gave before.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { shardKey, countryOf, tzOf } from "./country.js";
import { shopImageRefs } from "./shops/image-refs.js";

// `country` rides in the slim row only outside the US (a row with none is a US row), so the US slim list is byte for byte as before.
// `chain` rides only when true (tools/mark-chains.js, 2026-12-01): the map leaves chain cafés out, and the other rows stay as they were.
export const SLIM = ["id", "name", "lat", "lng", "city", "state", "country", "tz", "tier", "opening_hours", "chain"];
export const DETAIL = ["address", "zip", "website", "instagram", "menu_url", "image_url", "image_credit", "menu_matcha", "menu", "note", "osm_url", "source"];

export const isSiteRow = (s, env = process.env) =>
  !!s && (s.verified || s.confirmed_via === "public-page" || s.confirmed_via === "overture") && s.status !== "closed" && (s.tier !== "serves" || env.SHOPS_SERVES !== "0");

// Takes a state string ("NC") or a whole row. US rows: <ST>.json; every other country: intl/<CC>.json (ingest/lib/country.js).
export const shardName = (v) => shardKey(v && typeof v === "object" ? v : { state: v });
const has = (v) => v != null && v !== "" && !(Array.isArray(v) && !v.length);
const r5 = (n) => Math.round(n * 1e5) / 1e5;

export function slimRow(s) {
  const o = {};
  for (const k of SLIM) {
    const v = k === "tz" ? tzOf(s) : s[k]; // the shop's own clock outside the US (US rows read their state's zone in site/shopcard.js)
    if (!has(v) || (k === "country" && countryOf(s) === "US") || (k === "chain" && v !== true)) continue;
    o[k] = k === "lat" || k === "lng" ? r5(v) : v;
  }
  return o;
}
export function detailRow(s) {
  const o = {};
  for (const k of DETAIL) if (has(s[k])) o[k] = s[k];
  return o;
}

// The card's details with the shop's own pictures kept on this site (docs/IMAGES.md; im from ingest/lib/shops/image-refs.js, only for files that
// exist): images { logo, photo, thumb, src } (bare file names under img/shops/, src the page they were taken from); the pictures stand in for the
// hotlinked original, so image_url is left out when there is a local photo. The credit text stays.
export function detailFor(s, im) {
  const d = detailRow(s);
  if (im && im.photo) delete d.image_url;
  if (im) d.images = { ...(im.logo ? { logo: im.logo } : {}), ...(im.photo ? { photo: im.photo } : {}), ...(im.thumb ? { thumb: im.thumb } : {}), src: im.credit.page_url };
  return d;
}
// The pin's picture: the local thumb (a path on this site), else the hotlinked address, else none.
export const photoFor = (s, im) => (im && im.thumb ? "img/shops/" + im.thumb : has(s.image_url) ? s.image_url : undefined);

// The site layer from data/shops.json: { generated, attribution, shops } with every field.
export function readSiteShops(root = ".") {
  const src = path.join(root, "data", "shops.json");
  if (!fs.existsSync(src)) return JSON.parse(fs.readFileSync(path.join(root, "site", "data", "shops.json"), "utf8")); // a root with only the site file (a test fixture)
  const d = JSON.parse(fs.readFileSync(src, "utf8"));
  return { ...d, shops: (d.shops || []).filter((s) => isSiteRow(s)) };
}

// Write the three files from the full site layer. Shards for states that no longer have a shop are removed.
export function writeSiteShops(doc, root = ".") {
  const dir = path.join(root, "site", "data"), sd = path.join(dir, "shops");
  fs.mkdirSync(sd, { recursive: true });
  const rows = doc.shops || [], byState = {}, photos = {}, own = shopImageRefs(root).shops;
  for (const s of rows) {
    const k = shardName(s);
    const im = own.get(s.id), d = detailFor(s, im);
    if (Object.keys(d).length) (byState[k] = byState[k] || {})[s.id] = d;
    const ph = photoFor(s, im);
    if (ph) photos[s.id] = ph;
  }
  const head = { generated: doc.generated, attribution: doc.attribution };
  fs.writeFileSync(path.join(dir, "shops.json"), JSON.stringify({ ...head, shops: rows.map(slimRow) }) + "\n");
  fs.writeFileSync(path.join(dir, "shops-photos.json"), JSON.stringify({ generated: doc.generated, photos }) + "\n");
  // Shards for a state or country that no longer has a shop are removed (US files in shops/, other countries in shops/intl/).
  for (const sub of ["", "intl"]) {
    const d = path.join(sd, sub);
    if (!fs.existsSync(d)) continue;
    for (const f of fs.readdirSync(d)) if (f.endsWith(".json") && !byState[(sub ? sub + "/" : "") + f.slice(0, -5)]) fs.unlinkSync(path.join(d, f));
  }
  for (const [k, shops] of Object.entries(byState)) {
    const intl = k.startsWith("intl/");
    if (intl) fs.mkdirSync(path.join(sd, "intl"), { recursive: true });
    fs.writeFileSync(path.join(sd, k + ".json"), JSON.stringify(intl ? { country: k.slice(5), shops } : { state: k, shops }) + "\n");
  }
  return { rows: rows.length, shards: Object.keys(byState).length, photos: Object.keys(photos).length };
}

// Rebuild the site files from data/shops.json (what the pipeline steps call after they change it).
export function buildSiteShops(root = ".") { return writeSiteShops(readSiteShops(root), root); }

// CLI: node ingest/lib/site-shops.js  (rebuild the three files from data/shops.json)
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(buildSiteShops()));
}
