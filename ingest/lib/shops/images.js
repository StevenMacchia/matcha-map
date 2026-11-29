// Logo and photo picking for a brand's own website (docs/IMAGES.md). Pure functions, no network, no disk: the page HTML and the
// image bytes come in, a verdict comes out. ingest/shops-images.js does the fetching and writing.
//
//   candidates(html, pageUrl)      -> { logos: [{url, via}], photos: [{url, via}] }  in the order they are tried
//   rejectUrl(url, kind)           -> a reason string (this address is never fetched) or null
//   judge(kind, { width, height, bytes }) -> a reason string (the picture is not used) or null
//   sniff(buf)                     -> { ext, width, height } for jpg, png, webp and svg, or null
//   brandOf(url)                   -> the registrable host ("peets.com"): one brand per site, for the same-picture-across-brands rule
//   ownSite(url)                   -> true for a brand's own website, false for a social, delivery, booking or listing host
//
// Rules from Steven (never relaxed here): own website only; nothing from Meta, Google, Yelp or Tripadvisor hosts; no stock; no
// generic platform defaults. The hosts and patterns below are the refusal list; the same-picture-across-brands check in the
// runner catches the defaults this list does not know yet.
import { createHash } from "node:crypto";
import { jsonLd, metaContent, ldImage, decode } from "../html.js";

export const MIN = { logo: { side: 48, long: 96, bytes: 800 }, photo: { width: 400, height: 240, bytes: 8 * 1024 } };
export const MAX_TRY = 3; // candidates tried per kind on one page

// ---- addresses -------------------------------------------------------------------------------------------------
// Hosts a picture may never come from (Steven's list), and stock libraries.
const BANNED_HOST = new RegExp("(^|\\.)(" + [
  "facebook\\.com", "fb\\.com", "fb\\.me", "fbcdn\\.net", "fbsbx\\.com", "instagram\\.com", "cdninstagram\\.com", "threads\\.net", "meta\\.com",
  "google\\.com", "googleusercontent\\.com", "ggpht\\.com", "gstatic\\.com", "googleapis\\.com", "goo\\.gl", "gmodules\\.com",
  "yelp\\.com", "yelpcdn\\.com", "yelp\\.to", "tripadvisor\\.com", "tacdn\\.com", "tripadvisor\\.[a-z.]+",
  "unsplash\\.com", "pexels\\.com", "pixabay\\.com", "shutterstock\\.com", "istockphoto\\.com", "gettyimages\\.com", "adobestock\\.com",
  "stock\\.adobe\\.com", "depositphotos\\.com", "freepik\\.com", "123rf\\.com", "dreamstime\\.com", "alamy\\.com",
  "tiktok\\.com", "tiktokcdn\\.com", "pinimg\\.com", "pinterest\\.com", "twimg\\.com", "twitter\\.com", "x\\.com",
  "parastorage\\.com", "wix\\.com",
].join("|") + ")$", "i");
// Sites that are not a brand's own website: socials, link pages, delivery and ordering marketplaces, bookings, listings, ticketing.
const NOT_OWN = new RegExp("(^|\\.)(" + [
  "facebook\\.com", "fb\\.com", "instagram\\.com", "linktr\\.ee", "linktree\\.com", "beacons\\.ai", "linkin\\.bio", "lnk\\.bio", "tiktok\\.com", "twitter\\.com", "x\\.com",
  "yelp\\.com", "google\\.com", "goo\\.gl", "tripadvisor\\.com", "doordash\\.com", "ubereats\\.com", "grubhub\\.com", "seamless\\.com", "postmates\\.com",
  "toasttab\\.com", "opentable\\.com", "resy\\.com", "tock\\.com", "eventbrite\\.com", "lu\\.ma", "luma\\.com", "meetup\\.com", "partiful\\.com",
  "squareup\\.com", "square\\.site", "wixsite\\.com", "business\\.site", "mapquest\\.com", "yellowpages\\.com", "foursquare\\.com", "ma\\.to",
  "youtube\\.com", "youtu\\.be", "pinterest\\.com", "substack\\.com", "medium\\.com", "wikipedia\\.org", "linkedin\\.com",
].join("|") + ")$", "i");
// Generic platform defaults and stock art, by address.
const DEFAULT_URL = [
  [/\/(blank|spacer|clear|pixel|transparent)\.(gif|png|jpe?g|webp)|1x1|\bpixel\b|beacon|tracking|doubleclick|analytics|\/collect\?|gravatar\.com/i, "tracking pixel"],
  [/sprite|\bicons?[-_]?(sheet|set|pack)\b|\bflag[-_]/i, "svg sprite"],
  [/placeholder|no[-_]?image|noimage|image[-_]?coming|coming[-_]?soon|image[-_]?not[-_]?(found|available)|missing[-_.]|sample[-_]?image|dummy/i, "platform default"],
  [/(^|[/_.-])default([-_.]?(image|img|logo|og|share|social|thumb|photo|icon|banner|avatar))?[-_.]?[^/]*\.(png|jpe?g|webp|svg)/i, "platform default"],
  [/squarespace\.com\/(static\/(ta|images|assets|sitecss|vta)|universal)\/|squarespace[-_](social|logo|badge|default|icon)/i, "platform default"],
  [/shopifycloud|\/shopify[-_]?(logo|badge|icon|default)|cdn\.shopify\.com\/s\/assets/i, "platform default"],
  [/wsimg\.com\/isteam\/(stock|ip\/static)|\/isteam\/stock\//i, "stock"],
  [/editmysite\.com\/(images\/(landing|default|placeholder|ecommerce|templates)|app\/)|squarecdn\.com|square-?assets|\/square[-_]?(logo|default)/i, "platform default"],
  [/toastcdn|toast[-_]?(logo|default|badge)|weebly[-_](logo|default|badge)|\/weebly\.com\/images\//i, "platform default"],
  [/woocommerce-placeholder|\/wp-content\/(plugins|themes)\/[^/]+\/(assets|images|img)\/(default|placeholder|no-?image)/i, "platform default"],
];
export function brandOf(url) {
  let h = "";
  try { h = new URL(url).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; }
  const p = h.split(".");
  if (p.length <= 2) return h;
  // two-part public suffixes (co.uk, com.au ...): keep three labels
  if (/^(co|com|org|net|ac|gov)$/.test(p[p.length - 2]) && p[p.length - 1].length === 2) return p.slice(-3).join(".");
  return p.slice(-2).join(".");
}
export function hostOf(url) { try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; } }
export function ownSite(url) {
  let u; try { u = new URL(url); } catch { return false; }
  return /^https?:$/.test(u.protocol) && !NOT_OWN.test(u.hostname);
}
export function rejectUrl(url, kind = "photo") {
  let u; try { u = new URL(url); } catch { return "bad address"; }
  if (!/^https?:$/.test(u.protocol)) return /^data:/i.test(url) ? "inline picture" : "not http";
  if (BANNED_HOST.test(u.hostname)) return /facebook|fb|instagram|meta|threads/i.test(u.hostname) ? "Meta host" : /google|gstatic|ggpht|goo\.gl/i.test(u.hostname) ? "Google host" : /yelp/i.test(u.hostname) ? "Yelp host" : /tripadvisor|tacdn/i.test(u.hostname) ? "Tripadvisor host" : /wix|parastorage/i.test(u.hostname) ? "platform default" : "banned or stock host";
  const full = u.hostname + u.pathname + u.search;
  if (/\.gif(\?|$)/i.test(u.pathname)) return "gif";
  if (/\.svg(\?|$)/i.test(u.pathname) && kind !== "logo") return "svg";
  if (/(^|[?&])(w|width)=1(&|$)/.test(u.search)) return "tracking pixel";
  for (const [re, why] of DEFAULT_URL) if (re.test(full)) return why;
  return null;
}

// ---- the page --------------------------------------------------------------------------------------------------
const attrOf = (tag, name) => {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return m ? decode(m[1] ?? m[2] ?? m[3] ?? "").trim() : "";
};
// a templated address (Contentful and others: ?w={width}) is asked for at 1200 px
const resolve = (u, base) => { try { const x = new URL(String(u).trim().replace(/(%7B|{)width(%7D|})/gi, "1200"), base); return /^https?:$/.test(x.protocol) ? x.href : ""; } catch { return ""; } };
// the widest picture in a srcset ("a.jpg 400w, b.jpg 1200w") or "" when there is none
function widest(srcset) {
  let best = "", bw = -1;
  for (const part of String(srcset || "").split(",")) {
    const m = /^\s*(\S+)(?:\s+(\d+(?:\.\d+)?)([wx]))?\s*$/.exec(part);
    if (!m) continue;
    const w = m[2] ? +m[2] * (m[3] === "x" ? 1000 : 1) : 0;
    if (w > bw) { bw = w; best = m[1]; }
  }
  return best;
}
const sizeOf = (s) => { const m = /(\d+)x(\d+)/i.exec(s || ""); return m ? Math.min(+m[1], +m[2]) : 0; };
const LOGO_WORD = /(^|[^a-z])logo(s)?([^a-z]|$)|brand[-_]?mark|wordmark/i;
const NOT_LOGO = /partner|sponsor|award|badge|certif|visa|mastercard|paypal|amex|apple[-_]?pay|google|yelp|tripadvisor|facebook|instagram|doordash|grubhub|uber|twitter|tiktok|opentable|seamless|powered[-_]?by|payment|review|stars?[-_]/i;
const NOT_PHOTO = /logo|icon|favicon|sprite|avatar|badge|payment|arrow|star|spinner|loader|flag[-_]|social|button/i;
const BUSINESS_LD = /(Organization|LocalBusiness|Restaurant|CafeOrCoffeeShop|FoodEstablishment|Store|Bakery|Brand|WebSite|ShoppingCenter)$/i;

export function candidates(html, pageUrl) {
  html = String(html || "");
  const logos = [], photos = [], seen = new Set();
  const add = (list, via, raw, extra = {}) => {
    if (!raw) return;
    const url = resolve(raw, pageUrl);
    if (!url || seen.has(list === logos ? "L" + url : "P" + url)) return;
    seen.add(list === logos ? "L" + url : "P" + url);
    list.push({ url, via, ...extra });
  };
  const ld = jsonLd(html);
  // logos: JSON-LD logo, then apple-touch-icon / large icon, then an <img> that says logo
  for (const n of ld) {
    if (![n["@type"]].flat().some((t) => BUSINESS_LD.test(String(t)))) continue;
    for (const v of [n.logo, n.publisher && n.publisher.logo]) { const l = Array.isArray(v) ? v[0] : v; add(logos, "json-ld logo", typeof l === "string" ? l : l && (l.url || l.contentUrl)); }
  }
  const links = [];
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const rel = attrOf(m[0], "rel").toLowerCase(), href = attrOf(m[0], "href");
    if (!href || !/(^|\s)(apple-touch-icon(-precomposed)?|icon|shortcut icon)(\s|$)/.test(rel)) continue;
    const size = sizeOf(attrOf(m[0], "sizes")), touch = /apple-touch-icon/.test(rel);
    if (touch || size >= 128) links.push({ href, size: size || (touch ? 180 : 0), touch });
  }
  links.sort((a, b) => b.touch - a.touch || b.size - a.size);
  for (const l of links) add(logos, l.touch ? "apple-touch-icon" : "large icon", l.href);
  const logoImgs = [];
  let headEnd = html.search(/<\/header>|<\/nav>/i); if (headEnd < 0) headEnd = Math.min(html.length, 20000);
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    const tag = m[0], src = attrOf(tag, "data-src") || attrOf(tag, "src") || widest(attrOf(tag, "srcset")) || widest(attrOf(tag, "data-srcset"));
    if (!src || /^data:/i.test(src)) continue;
    const name = decodeURIComponent(src.split("?")[0].split("/").pop() || "");
    const says = [attrOf(tag, "alt"), attrOf(tag, "class"), attrOf(tag, "id"), name].some((x) => LOGO_WORD.test(x));
    if (!says || NOT_LOGO.test(attrOf(tag, "alt") + " " + name + " " + src)) continue;
    logoImgs.push({ src: widest(attrOf(tag, "srcset")) || src, early: m.index < headEnd });
  }
  logoImgs.sort((a, b) => b.early - a.early);
  for (const l of logoImgs) add(logos, "logo image", l.src);
  // photos: og:image, twitter:image, JSON-LD image, then the largest hero-looking <img>
  for (const k of ["og:image:secure_url", "og:image", "og:image:url", "twitter:image", "twitter:image:src"]) { const v = metaContent(html, k); if (v) add(photos, k.startsWith("og") ? "og:image" : "twitter:image", v); }
  for (const n of ld) { if (n.image) add(photos, "json-ld image", ldImage(n.image) || (Array.isArray(n.image) ? n.image.find((x) => typeof x === "string") : "")); }
  const heroes = [];
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    const tag = m[0], src = widest(attrOf(tag, "srcset")) || widest(attrOf(tag, "data-srcset")) || attrOf(tag, "data-src") || attrOf(tag, "src");
    if (!src || /^data:/i.test(src)) continue;
    if (NOT_PHOTO.test(attrOf(tag, "class") + " " + attrOf(tag, "id") + " " + src.split("?")[0].split("/").pop() + " " + attrOf(tag, "alt"))) continue;
    const w = +attrOf(tag, "width") || 0, h = +attrOf(tag, "height") || 0;
    if ((w && w < 300) || (h && h < 180)) continue;
    heroes.push({ src, area: w * h });
  }
  heroes.sort((a, b) => b.area - a.area);
  for (const h of heroes.slice(0, 2)) add(photos, "hero image", h.src);
  return { logos, photos };
}

// ---- the picture -----------------------------------------------------------------------------------------------
// Type and size from the first bytes (jpg, png, webp as ingest/lib/images.js does) and svg from its text. -> { ext, width, height } | null
export function sniff(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf.length >= 24) return { ext: "png", width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const m = buf[i + 1];
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7) || m === 0xff) { i += m === 0xff ? 1 : 2; continue; }
      const len = buf.readUInt16BE(i + 2);
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { ext: "jpg", height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
      i += 2 + len;
    }
    return { ext: "jpg", width: null, height: null };
  }
  if (buf.length >= 30 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") {
    const kind = buf.toString("ascii", 12, 16);
    if (kind === "VP8X") return { ext: "webp", width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
    if (kind === "VP8L") { const v = buf.readUInt32LE(21); return { ext: "webp", width: 1 + (v & 0x3fff), height: 1 + ((v >> 14) & 0x3fff) }; }
    if (kind === "VP8 ") return { ext: "webp", width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
    return { ext: "webp", width: null, height: null };
  }
  const head = buf.toString("utf8", 0, Math.min(buf.length, 2048));
  if (/<svg[\s>]/i.test(head) || (/^\s*<\?xml/.test(head) && /<svg[\s>]/i.test(buf.toString("utf8", 0, Math.min(buf.length, 8192))))) {
    const tag = (/<svg\b[^>]*>/i.exec(buf.toString("utf8", 0, Math.min(buf.length, 8192))) || [""])[0];
    const num = (n) => { const m = new RegExp(`\\s${n}\\s*=\\s*"\\s*([\\d.]+)(?:px)?\\s*"`, "i").exec(tag); return m ? Math.round(+m[1]) : 0; };
    let w = num("width"), h = num("height");
    const vb = /viewBox\s*=\s*"\s*[-\d.]+[ ,]+[-\d.]+[ ,]+([\d.]+)[ ,]+([\d.]+)\s*"/i.exec(tag);
    if ((!w || !h) && vb) { w = Math.round(+vb[1]); h = Math.round(+vb[2]); }
    return { ext: "svg", width: w || null, height: h || null };
  }
  return null;
}
// An svg that is a sprite sheet (many <symbol>s) or scripted is not a logo.
export function svgOk(buf) {
  const t = buf.toString("utf8", 0, Math.min(buf.length, 400 * 1024));
  if (buf.length > 400 * 1024) return "svg too big";
  if ((t.match(/<symbol\b/gi) || []).length >= 2) return "svg sprite";
  if (/<script\b|<foreignObject\b|on\w+\s*=/i.test(t)) return "svg with script";
  return null;
}
export function judge(kind, { width, height, bytes, ext }) {
  const w = width || 0, h = height || 0;
  if (kind === "logo") {
    if (ext !== "svg" || (w && h)) {
      if (Math.min(w, h) < MIN.logo.side || Math.max(w, h) < MIN.logo.long) return "too small";
      if (Math.max(w, h) / Math.max(1, Math.min(w, h)) > 8) return "odd shape";
    }
    if (bytes < MIN.logo.bytes) return "too small";
    return null;
  }
  if (!w || !h) return "no size";
  if (w < MIN.photo.width || h < MIN.photo.height) return "too small";
  if (bytes < MIN.photo.bytes) return "too small";
  if (Math.max(w, h) / Math.min(w, h) > 4) return "odd shape";
  return null;
}
// ---- is this "photo" really a logo? ----------------------------------------------------------------------------
// Many sites set their logo (or a framed logo, or a letterboxed one) as og:image. A photo is not shown when it looks like one:
//   - the two most common colours cover most of the pixels (a logo on a flat ground, a framed mark), or
//   - two opposite edges are wide bands of one colour the middle does not share (black bars, a matte).
// sample: { w, h, data } with 3 bytes a pixel (the picture on white, from tools/shrink-images.js). -> a reason string or null.
export const LOGO_TOP2 = 0.8;
export function logoLike(sample) {
  if (!sample || !sample.data || !sample.w || !sample.h) return null;
  const { w, h, data } = sample, bins = new Int32Array(w * h);
  const count = new Map();
  for (let i = 0; i < w * h; i++) {
    const b = ((data[i * 3] >> 5) << 6) | ((data[i * 3 + 1] >> 5) << 3) | (data[i * 3 + 2] >> 5); // 3 bits a channel
    bins[i] = b; count.set(b, (count.get(b) || 0) + 1);
  }
  const top = [...count.values()].sort((a, b) => b - a);
  if (((top[0] || 0) + (top[1] || 0)) / (w * h) >= LOGO_TOP2) return "looks like a logo";
  const band = Math.max(3, Math.round(0.05 * Math.min(w, h)));
  const uniform = (idx) => { const c = new Map(); for (const i of idx) c.set(bins[i], (c.get(bins[i]) || 0) + 1); let best = -1, n = 0; for (const [k, v] of c) if (v > n) { n = v; best = k; } return n / idx.length >= 0.95 ? best : -1; };
  const col = (x0, x1) => { const r = []; for (let y = 0; y < h; y++) for (let x = x0; x < x1; x++) r.push(y * w + x); return r; };
  const row = (y0, y1) => { const r = []; for (let y = y0; y < y1; y++) for (let x = 0; x < w; x++) r.push(y * w + x); return r; };
  const share = (idx, k) => { let n = 0; for (const i of idx) if (bins[i] === k) n++; return n / idx.length; };
  for (const [a, b, mid] of [[col(0, band), col(w - band, w), col(band, w - band)], [row(0, band), row(h - band, h), row(band, h - band)]]) {
    const ka = uniform(a), kb = uniform(b);
    if (ka >= 0 && ka === kb && share(mid, ka) < 0.6) return "looks like a logo";
  }
  return null;
}
// a square or nearly square picture under 800 px wide is the shape of a logo or an icon: prefer another candidate
export const squareSmall = ({ width, height }) => !!width && !!height && width < 800 && Math.abs(width - height) / Math.max(width, height) <= 0.12;

export const shaOf = (buf) => createHash("sha256").update(buf).digest("hex");
export const sha12 = (hex) => hex.slice(0, 12);

// ---- the record ------------------------------------------------------------------------------------------------
export const DAY = 86400000;
export const FRESH_DAYS = 30, RETRY_DAYS = 3;
// A page entry from data/shop-images.json is skipped while it is fresh: 30 days when the read finished, 3 days when it failed.
export function isFresh(entry, now = Date.now()) {
  if (!entry || !entry.fetched_at || entry.retry) return false; // retry: the pick changed (a photo was set aside), so the next run reads the page again
  const age = now - Date.parse(entry.fetched_at);
  return age >= 0 && age < (/^error/.test(entry.status || "") ? RETRY_DAYS : FRESH_DAYS) * DAY;
}
// Same picture under different brands: the shas that two or more brands use are defaults or stock, whoever served them.
export function sharedShas(pages) {
  const by = new Map();
  for (const [url, p] of Object.entries(pages || {})) {
    for (const a of [p.logo, p.photo]) if (a && a.sha) { const k = a.kind + ":" + a.sha; (by.get(k) || by.set(k, new Set()).get(k)).add(p.brand || brandOf(url)); }
  }
  const out = new Map();
  for (const [k, brands] of by) if (brands.size >= 2) out.set(k, [...brands].sort());
  return out;
}
