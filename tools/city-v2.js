// Shared drawings for the city pages' neighbours: the drawn skylines on the state hubs, the drawn mini map (world pages, and city pages
// whose live-map crop is not taken yet, tools/city-editorial.js), and toMap(), the tagged link into the map. The city page itself is
// tools/city-editorial.js (direction A, 2026-12-01). No photos, no map library, no new hosts.

const hashStr = (s) => { let h = 5381; s = String(s); for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h; };
const rngOf = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const f1 = (n) => Math.round(n * 10) / 10;

// Skylines: 24 shared drawings (small town, mid-size, big city; eight each), picked by a hash of the city's name, so they cache across pages
// instead of weighing every page. Pure drawing, no data claims. Mattie stands on top of the picture in the page itself.
export const SKY_KEYS = ["s", "m", "l"].flatMap((k) => Array.from({ length: 8 }, (_, i) => k + i));
export const skyKeyOf = (name, pop) => (pop > 400000 ? "l" : pop > 90000 ? "m" : "s") + (hashStr(name) % 8);
export function skylineFile(key) {
  const R = rngOf(hashStr("sky" + key)), big = key[0] === "l", mid = key[0] === "m";
  const W = 360, H = 150, ground = 118, pal = ["#DCEBC9", "#B5D39F", "#C9D8BC", "#E6F2DC"];
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><circle cx="${f1(60 + R() * 60)}" cy="38" r="22" fill="#F6B7C7" opacity=".9"/><ellipse cx="250" cy="30" rx="26" ry="8" fill="#fff" opacity=".7"/><ellipse cx="280" cy="38" rx="18" ry="6" fill="#fff" opacity=".6"/>`;
  let x = 6;
  while (x < W - 70) {
    const w = f1((big ? 22 : mid ? 26 : 30) + R() * (big ? 16 : 14)), h = f1(big ? 40 + R() * 62 : mid ? 26 + R() * 40 : 16 + R() * 20), fill = pal[Math.floor(R() * pal.length)];
    if (!big && !mid && R() < 0.4) { s += `<rect x="${f1(x + w / 2 - 2)}" y="${ground - 22}" width="4" height="22" fill="#6E9A5E"/><circle cx="${f1(x + w / 2)}" cy="${ground - 28}" r="${f1(12 + R() * 6)}" fill="#8CBF7A" stroke="#6E9A5E" stroke-width="2"/>`; x += w * 0.8; continue; }
    s += `<rect x="${f1(x)}" y="${f1(ground - h)}" width="${w}" height="${h}" rx="3" fill="${fill}" stroke="#6E9A5E" stroke-width="2"/>`;
    if (!big && !mid) s += `<path d="M${f1(x - 3)} ${f1(ground - h)}L${f1(x + w / 2)} ${f1(ground - h - 14)}L${f1(x + w + 3)} ${f1(ground - h)}Z" fill="#F6B7C7" stroke="#D98CA2" stroke-width="2" stroke-linejoin="round"/>`;
    const rows = Math.max(1, Math.floor(h / 16)), cols = Math.max(1, Math.floor(w / 12));
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (R() < 0.6) s += `<rect x="${f1(x + 4 + c * 11)}" y="${f1(ground - h + 6 + r * 14)}" width="5" height="6" rx="1" fill="#FFFDF7"/>`;
    x += w + f1(3 + R() * 5);
  }
  return s + `<rect x="0" y="${ground}" width="${W}" height="${H - ground}" fill="#8CBF7A"/><rect x="0" y="${ground}" width="${W}" height="3" fill="#6E9A5E"/></svg>`;
}
export const skylineHtml = (name, pop) => `<img class="cv-sky" src="/art/sky/${skyKeyOf(name, pop)}.svg" alt="" width="360" height="150" decoding="async"><svg class="cv-mattie" viewBox="0 0 64 64" aria-hidden="true"><use href="/characters.svg#m-wave"/></svg>`;

// The pins on a plain shape: positions from lat and lng (equirectangular), no tiles. Shops are round, pop-ups are diamonds.
// link (optional): (object, "s" | "p") => { href, label } or null. With it, each dot is a link into the map at that shop or pop-up
// (marked data-tomap, which tools/seo-lib.js sets aside so it moves no lastmod); without it the picture is as before.
// area (optional): { href, label }: the drawn ground under the dots links there, so a click on empty map still opens the city.
export function miniMapSvg(c, shops, popups, key, H, link, area) {
  const kmTo = (p) => Math.hypot((p.lat - c.lat) * 111, (p.lng - c.lng) * 111 * Math.cos((c.lat * Math.PI) / 180));
  const every = [...shops.map((s) => ({ lat: s.lat, lng: s.lng, k: "s", o: s })), ...popups.map((p) => ({ lat: p.lat, lng: p.lng, k: "p", o: p }))].filter((p) => isFinite(p.lat) && isFinite(p.lng));
  let pts = every.filter((p) => kmTo(p) <= 14); // one far-off pin would shrink the city to a dot: the map covers the town itself
  if (pts.length < 3) pts = every.filter((p) => kmTo(p) <= 26); // a small town has few pins: take every shop of the city
  if (!pts.length) return null;
  const all = [...pts, { lat: c.lat, lng: c.lng }], kx = Math.cos((c.lat * Math.PI) / 180);
  let la0 = Math.min(...all.map((p) => p.lat)), la1 = Math.max(...all.map((p) => p.lat)), lo0 = Math.min(...all.map((p) => p.lng)), lo1 = Math.max(...all.map((p) => p.lng));
  const spanLa = Math.max(la1 - la0, 0.06), spanLo = Math.max(lo1 - lo0, 0.06 / kx), W = 360, Ht = 220, m = 30;
  const sc = Math.min((W - 2 * m) / (spanLo * kx), (Ht - 2 * m) / spanLa), cx = (lo0 + lo1) / 2, cy = (la0 + la1) / 2;
  const X = (lng) => f1(W / 2 + (lng - cx) * kx * sc), Y = (lat) => f1(Ht / 2 - (lat - cy) * sc);
  const R = rngOf(hashStr(key));
  let s = `<svg class="cv-mapsvg" viewBox="0 0 ${W} ${Ht}" role="${link ? "group" : "img"}" aria-label="${H.esc(`Map of the matcha near ${c.name}: ${H.plural(shops.length, "shop")} and ${H.plural(popups.length, "pop-up")}`)}">${area ? `<a href="${area.href}" data-tomap aria-label="${H.esc(area.label)}">` : ""}<rect width="${W}" height="${Ht}" rx="22" fill="#EEF6E4"/>`;
  for (let i = 0; i < 3; i++) s += `<path d="M${f1(R() * 60)} ${f1(30 + R() * 160)}C${f1(100 + R() * 60)} ${f1(R() * 220)} ${f1(200 + R() * 60)} ${f1(R() * 220)} ${W} ${f1(30 + R() * 160)}" fill="none" stroke="#FFFDF7" stroke-width="${6 + i * 3}" stroke-linecap="round"/>`;
  s += `<path d="M-10 ${f1(150 + R() * 40)}C80 ${f1(110 + R() * 30)} 200 ${f1(190 + R() * 30)} ${W + 10} ${f1(140 + R() * 30)}" fill="none" stroke="#E2F1F3" stroke-width="14"/>`;
  s += `<g><circle cx="${X(c.lng)}" cy="${Y(c.lat)}" r="11" fill="none" stroke="#3E6B33" stroke-width="2" stroke-dasharray="3 3"/></g>${area ? "</a>" : ""}`;
  // With links: a finger-sized ring around each dot first (out of the tab order and hidden from screen readers), every visible dot
  // above all of them, so a ring only catches a tap on empty ground and never steals one from a neighbouring dot.
  let rings = "", dots = "";
  for (const p of pts) {
    const px = X(p.lng), py = Y(p.lat), to = link && link(p.o, p.k);
    if (to) rings += `<a href="${to.href}" data-tomap tabindex="-1" aria-hidden="true"><circle cx="${px}" cy="${py}" r="15" fill="transparent"/></a>`;
    if (to) dots += `<a href="${to.href}" data-tomap aria-label="${H.esc(to.label)}">`;
    dots += p.k === "s" ? `<g transform="translate(${px} ${py})"><circle r="8" fill="#8CBF7A" stroke="#3E6B33" stroke-width="2.5"/><circle r="2.6" fill="#FFFDF7"/></g>` : `<g transform="translate(${px} ${py}) rotate(45)"><rect x="-6" y="-6" width="12" height="12" rx="3" fill="#F6B7C7" stroke="#D98CA2" stroke-width="2.5"/></g>`;
    if (to) dots += `</a>`;
  }
  s += rings + dots;
  // the city's name last, on a pill above everything, nudged inside the picture
  const lw = f1(c.name.length * 7.4 + 16), lx = Math.max(lw / 2 + 4, Math.min(W - lw / 2 - 4, X(c.lng))), ly = Math.max(20, Math.min(Ht - 8, Y(c.lat) - 22));
  s += `<g><rect x="${f1(lx - lw / 2)}" y="${f1(ly - 13)}" width="${lw}" height="22" rx="11" fill="#FFFDF7" stroke="#3E6B33" stroke-width="2"/><text x="${f1(lx)}" y="${f1(ly + 2)}" text-anchor="middle" font-size="12.5" font-weight="800" fill="#3B2E27">${H.esc(c.name)}</text></g>`;
  return { svg: s + `</svg>`, far: every.length - pts.length };
}

// Every link from a city page into the map says which page sent the visitor (from=city:<slug>), so the page-view counter and the map's
// tap counter can tell a city page's map opens apart (docs/METRICS.md). tools/seo-lib.js reads the links without the tag, so it moves no lastmod.
export const toMap = (key, q) => `/?${q}&amp;from=city:${key}`;
