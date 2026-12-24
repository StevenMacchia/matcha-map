// MarketSpread, the whole country: every vendor whose page address says matcha or hojicha, and the market days it is booked for.
//
// Public structure (read 2026-12-24):
//   robots.txt     `User-agent: * / Disallow:` (nothing disallowed).
//   sitemap        sitemap.xml lists sitemap-vendors.xml, then ?p=2 ... (23 files, 112,307 vendor pages, 78 with matcha or hojicha in the
//                  address). The files are large, so the matching addresses are kept in data/marketspread-vendors.json and the sitemap is
//                  read again after REFRESH_DAYS.
//   vendor page    prints the vendor's booked days ("Next at", "Coming up") with a link to each market day; "No upcoming dates" otherwise.
//   market day     JSON-LD Event with the start, the end and the street address, and a link to every vendor attending.
// A vendor that already has its own row in data/sources.json with a MarketSpread schedule is read by adapters/marketspread.js, not here.
import fs from "node:fs";
import { parseVendor, vendorDays, vendorId } from "../../adapters/marketspread.js";
import { siteBudget, gate, finish, skipped, CAP } from "./common.js";

export const name = "marketspread";
export const host = "marketspread.com";
export const VENDORS_FILE = "data/marketspread-vendors.json";
export const REFRESH_DAYS = 7;
const WANTED = /matcha|hojicha/i;

// A vendor sitemap -> the vendor pages whose address names matcha.
export const matchaVendors = (xml) => [...new Set([...String(xml).matchAll(/<loc>\s*(https:\/\/marketspread\.com\/vendor\/\d+\/[^<\s]*)\s*<\/loc>/g)].map((m) => m[1]).filter((u) => WANTED.test(u)))];
export const vendorSitemaps = (xml) => [...String(xml).matchAll(/<loc>\s*(https:\/\/marketspread\.com\/sitemap-vendors\.xml(?:\?p=\d+)?)\s*<\/loc>/g)].map((m) => m[1]);

const load = (file) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; } };

export async function discover(ctx) {
  const { fetcher, sources = [], now = new Date(), cap = CAP, persist = true, file = VENDORS_FILE } = ctx;
  const b = siteBudget(fetcher, name, cap);
  const g = await gate(b, host);
  if (!g.ok) return skipped(g.reason);
  let list = load(file), sitemaps = 0;
  if (!list?.vendors || now.getTime() - Date.parse(list.read) > REFRESH_DAYS * 86400000) {
    const idx = await b.get(`https://${host}/sitemap.xml`);
    const files = idx.ok ? vendorSitemaps(idx.text) : [], found = [];
    for (const u of files) { const r = await b.get(u); if (!r.ok) continue; sitemaps++; found.push(...matchaVendors(r.text)); }
    // A half-read sitemap never replaces a whole list.
    if (files.length && sitemaps === files.length) {
      list = { note: "MarketSpread vendor pages whose address names matcha or hojicha, from the site's own vendor sitemap; written by ingest/lib/sites/marketspread.js.", read: now.toISOString().slice(0, 10), vendors: found.sort() };
      if (persist && !process.env.MATCHA_NO_WRITE) fs.writeFileSync(file, JSON.stringify(list, null, 1) + "\n");
    }
  }
  const own = new Set(sources.filter((s) => s.active !== false).map((s) => vendorId(s.schedule_url)).filter(Boolean));
  const raws = [];
  let vendors = 0, withDays = 0;
  for (const url of list?.vendors || []) {
    if (b.st.stopped || b.left() <= 0) break;
    const id = vendorId(url);
    if (own.has(id)) continue;
    const p = await b.get(url);
    if (!p.ok) continue;
    vendors++;
    const v = parseVendor(p.text);
    if (!v.name) continue;
    const days = await vendorDays(p.text, id, { brand: v.name, instagram: v.handle, home_city: v.city, home_state: v.state }, (u) => b.get(u), now);
    if (days.length) withDays++;
    for (const raw of days) raws.push({ ...raw, organizer: { name: v.name, url } });
  }
  return { ...finish(name, raws, sources), stats: { sitemaps, vendors, withDays, days: raws.length, fetches: b.st.used, pages: b.st.pages, hitCap: b.st.hitCap, stopped: b.st.stopped } };
}

export default { name, host, discover };
