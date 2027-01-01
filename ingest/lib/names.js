// Display names. An Instagram handle is not a brand name: "bujimatcha" reads as "Buji Matcha", "mrs.stript" as "Mrs Stript".
// Shared by the watcher (account names), the hashtag harvest (brands found in captions) and tools/flyers.js.

// Words a handle often glues onto the brand ("bujimatcha"); split off when they end (or start) a longer handle.
const GLUED = ["matcha", "cafe", "coffee", "tea", "teas", "bar", "co", "club", "shop", "studio", "kitchen", "bakery", "popup", "cart", "collective"];

export const cleanHandle = (h) => String(h || "").replace(/^@/, "").trim();

// True when a string is a handle rather than a written name: no spaces, and only handle characters.
export const isHandleShaped = (s) => /^[A-Za-z0-9._]{2,30}$/.test(String(s || "").trim()) && !/\s/.test(String(s || ""));

// A handle -> "Title Case Words". Dots, underscores and digit runs break words; a glued suffix such as matcha or cafe is split off.
export function prettyHandle(handle) {
  let h = cleanHandle(handle).toLowerCase();
  if (!h) return "";
  h = h.replace(/[._]+/g, " ").replace(/(\d+)/g, " $1 ").replace(/\s+/g, " ").trim();
  const words = h.split(" ").flatMap((w) => {
    for (const g of GLUED) if (w.length > g.length + 2 && w.endsWith(g)) return [w.slice(0, -g.length), g];
    return [w];
  });
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

// An account name with its bio glued on -> the name: "Admari | Modern Tea Merchants" is Admari, "Cathy | Bay Area Foodie ♡" is Cathy,
// "Atlanta Chinatown • 亞特蘭大中國城" is Atlanta Chinatown; trailing decorative symbols (emoji, ♡, ❀, ™) are dropped. The name is cut
// only when the part before the bar has two or more characters and the part after is more than a letter ("MATCH | A" stays). It
// only shortens (quality audit, 2026-12-10: 154 brand pages carried bio text in the title).
const BIO_BAR = /\s*\|+\s*|\s+[•·–—]\s+/;
const DECOR_END = /[\s\p{So}\p{Sk}\p{Cn}\uFE0F\u200D\u2122\u00AE\u00A9]+$/u;
export function nameOnly(name) {
  let s = String(name ?? "").trim();
  const m = BIO_BAR.exec(s);
  if (m) {
    const head = s.slice(0, m.index).trim(), rest = s.slice(m.index + m[0].length).trim();
    if (head.replace(DECOR_END, "").length >= 2 && /[\p{L}\p{N}]/u.test(head) && rest.length > 1) s = head;
  }
  const bare = s.replace(DECOR_END, "");
  return /[\p{L}\p{N}]/u.test(bare) ? bare : s;
}

// The name to show for a brand: a written name as it is (bio text and trailing symbols cut, nameOnly), a handle-shaped one prettified.
export const displayName = (name) => (isHandleShaped(name) && !/[A-Z].*[a-z]|\d/.test(name) ? prettyHandle(name) : nameOnly(name));

// brand, then auto_name (the account's own name from the Graph API), then the handle made readable.
export function brandOf(o = {}) {
  const brand = String(o.brand || "").trim();
  const handle = cleanHandle(o.handle || o.instagram);
  const handleLike = !brand || brand.toLowerCase() === handle.toLowerCase();
  if (!handleLike) return nameOnly(brand);
  return nameOnly(o.auto_name) || prettyHandle(brand || handle);
}

// A venue that is really a handle, or a placeholder such as "Cafe of the day", is not a place.
export const PLACEHOLDER_VENUE = /^(cafe|restaurant|bar|spot|shop) of the (day|week|month)$/i;
export function placeOf(e) {
  const v = String(e.venue || "").trim();
  const bad = !v || PLACEHOLDER_VENUE.test(v) || v.startsWith("@") || (isHandleShaped(v) && /[._]/.test(v)) || v.toLowerCase() === cleanHandle(e.handle).toLowerCase();
  return bad ? [e.city, e.state].filter(Boolean).join(", ") : v;
}

// A city name as a crawler gave it -> as the map should print it. All-lower-case input ("philadelphia", "st. louis", "winston-salem")
// is title-cased word by word; anything that already carries a capital letter (McLean, DeKalb, LaGrange) is left alone. Empty -> null.
export function tidyCity(city) {
  // "eastworks_community | First Floor Easthampton, MA": the floor is not part of the town's name.
  const s = String(city ?? "").replace(/\s+/g, " ").trim().replace(/^(?:(?:ground|first|second|third|\d(?:st|nd|rd|th))\s+floor)[\s,]+(?=\S)/i, "");
  if (!s) return null;
  if (/[A-Z]/.test(s)) return s;
  return s.replace(/(^|[\s\-'’.(])([a-z])/g, (m, pre, ch) => pre + ch.toUpperCase());
}
