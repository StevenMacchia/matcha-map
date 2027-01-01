// Popabout (popabout.app): a pop-up listing by city, with a "matcha & tea" page for some of them.
//
// Public structure (read 2027-01-01):
//   robots.txt     "User-agent: *  Disallow: /open/", and a sitemap that names every city page.
//   city page      https://popabout.app/<city>/matcha/ is server-rendered: the next 7 days as cards linking to /e/<id>.
//   event page     https://popabout.app/e/<id>: one JSON-LD Event with the hours, the venue, a street address and the brand as organizer.
// On 2027-01-01 eleven cities had such a page and it held 11 pop-up days at 7 brands the map did not have.
// Its listing alone is a lead, not proof: what this finds is shown as not confirmed, with no pin, until the brand's own post or the
// venue's page backs it (listingOnly in ../validated.js). Checked by hand that day, 10 of the 11 were backed.
// Facts only are kept (who, where, when) with a link to the page; its descriptions and pictures are its own and are left there.
// A listing whose venue is the brand itself ("999 Matcha Bar" at 999 Matcha Bar) is that shop's own hours, not a pop-up, and is left out.
import { ldEvents, ldToRaw, siteBudget, gate, finish, skipped, slugify, hasMatcha } from "./common.js";

export const name = "popabout";
export const host = "popabout.app";
export const CAP = 120; // city pages and event pages together; a page already read in the last hours comes from the cache
const CITY = /https:\/\/popabout\.app\/([a-z0-9-]+)\/matcha\/?(?=\s*<)/g;

export const cityPages = (sitemap) => [...new Set([...String(sitemap || "").matchAll(CITY)].map((m) => `https://popabout.app/${m[1]}/matcha/`))];
export const eventLinks = (html) => [...new Set([...String(html || "").matchAll(/href="(?:https:\/\/popabout\.app)?(\/e\/[0-9a-f-]{20,40})\/?"/g)].map((m) => `https://popabout.app${m[1]}`))];

const own = (brand, venue) => { const a = slugify(brand), b = slugify(venue); return !!a && !!b && (a === b || a.startsWith(`${b}-`) || b.startsWith(`${a}-`)); };
// An event page -> RawItem, or null: no street address, already over, or a shop at its own address.
export function parseEventPage(html, url, now = new Date()) {
  const ld = ldEvents(html)[0];
  if (!ld) return null;
  const raw = ldToRaw({ ...ld, description: undefined, image: undefined }, url);
  if (!raw || !raw.hints.address || !raw.organizer?.name || own(raw.organizer.name, ld.location?.name)) return null;
  if (Date.parse(raw.hints.end || raw.hints.start) < new Date(now).getTime()) return null;
  raw.organizer.url = null; // its page on Popabout is not a schedule of the brand's own
  // The page is "matcha & tea": only a listing that says matcha counts, and some say it only in their description ("Bearly Awake Coffee").
  if (!hasMatcha(ld.name, ld.organizer?.name, ld.description)) return null;
  raw.tags = ["matcha"];
  return raw;
}

export async function discover(ctx) {
  const { fetcher, sources = [], now = new Date(), cap = CAP } = ctx;
  const b = siteBudget(fetcher, name, cap);
  const g = await gate(b, host);
  if (!g.ok) return skipped(g.reason);
  const map = await b.get(`https://${host}/sitemap.xml`);
  const cities = cityPages(map.ok ? map.text : "");
  const links = new Set(), raws = [];
  for (const c of cities) { const r = await b.get(c); if (r.ok) for (const l of eventLinks(r.text)) links.add(l); }
  for (const l of links) {
    if (b.st.stopped || b.left() <= 0) break;
    const r = await b.get(l);
    const raw = r.ok ? parseEventPage(r.text, l, now) : null;
    if (raw) raws.push(raw);
  }
  return { ...finish(name, raws, sources), stats: { cities: cities.length, listings: links.size, fetches: b.st.used, pages: b.st.pages, hitCap: b.st.hitCap, stopped: b.st.stopped } };
}

export default { name, host, discover };
