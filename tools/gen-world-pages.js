// npm run world-pages: the static pages for matcha shops outside the US (international lane, rung 3; docs/INTERNATIONAL.md, docs/SEO-RULES.md).
//   site/world/index.html             every country with shops
//   site/world/<cc>/index.html        a country hub: its cities
//   site/world/<cc>/<slug>/index.html a city: its shops, hours, directions, questions, the other cities of the country
//   site/data/world.json              what the live map needs: countries (box, counts) and cities (centre, counts) for ?world=, the city box and the home links
// The pages are built from the site layer of the shops (readSiteShops) and use the city look (city.css, skyline, mini map). A page exists for
// every city with a shop; it is indexable only when it earns it (tools/world-lib.js worldIndexable) and then, and only then, is in the sitemap
// (tools/gen-sitemap-extras.js). Titles carry the country, URLs carry the country code. lastmod moves only when a page's content does (rule 2).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SITE_URL } from "./site-url.js";
import { shell, esc, parseOpeningHours, hoursText, openingHoursSpec } from "./gen-pages.js";
import { skylineHtml, miniMapSvg } from "./city-v2.js";
import { hashInput, hash12 } from "./seo-lib.js";
import { readSiteShops } from "../ingest/lib/site-shops.js";
import { countryOf } from "../ingest/lib/country.js";
import { countryName, slugOfCity, worldPath, worldIndexable, worldSeoAttr, WORLD_HUB_MIN_CITIES } from "./world-lib.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const plural = (n, w) => `${n} ${n === 1 ? w : /[^aeiou]y$/.test(w) ? w.slice(0, -1) + "ies" : w + "s"}`;
const andList = (a) => (a.length < 3 ? a.join(" and ") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]);
const clip = (s, n) => (s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, "").replace(/[,;:\s]+$/, "") + "…");
const safeUrl = (u) => (typeof u === "string" && /^https?:\/\//i.test(u) ? u : "");
const H = { esc, plural };

// Cities and countries from the non-US rows of the site layer.
export function groupWorld(shops) {
  const cities = new Map();
  for (const s of shops) {
    const cc = countryOf(s);
    if (cc === "US" || !s.city || !isFinite(s.lat) || !isFinite(s.lng)) continue;
    const slug = slugOfCity(s.city);
    if (!slug) continue;
    const k = cc + "/" + slug;
    if (!cities.has(k)) cities.set(k, { cc, slug, name: s.city, shops: [] });
    cities.get(k).shops.push(s);
  }
  const list = [...cities.values()].map((c) => {
    const n = c.shops.length;
    return { ...c, lat: c.shops.reduce((a, s) => a + s.lat, 0) / n, lng: c.shops.reduce((a, s) => a + s.lng, 0) / n, verified: c.shops.filter((s) => s.verified).length,
      shops: c.shops.slice().sort((a, b) => (b.verified ? 1 : 0) - (a.verified ? 1 : 0) || (b.opening_hours ? 1 : 0) - (a.opening_hours ? 1 : 0) || a.name.localeCompare(b.name)) };
  });
  for (const c of list) c.indexable = worldIndexable({ ups: 0, shops: c.shops.length, verified: c.verified }).indexable;
  const countries = new Map();
  for (const c of list) {
    if (!countries.has(c.cc)) countries.set(c.cc, { cc: c.cc, name: countryName(c.cc), cities: [] });
    countries.get(c.cc).cities.push(c);
  }
  for (const k of countries.values()) {
    k.cities.sort((a, b) => b.shops.length - a.shops.length || a.name.localeCompare(b.name));
    k.shops = k.cities.reduce((n, c) => n + c.shops.length, 0);
    k.verified = k.cities.reduce((n, c) => n + c.verified, 0);
    k.indexableCities = k.cities.filter((c) => c.indexable).length;
    const all = k.cities.flatMap((c) => c.shops);
    k.bbox = [Math.min(...all.map((s) => s.lng)), Math.min(...all.map((s) => s.lat)), Math.max(...all.map((s) => s.lng)), Math.max(...all.map((s) => s.lat))];
  }
  return { cities: list, countries: [...countries.values()].sort((a, b) => b.shops - a.shops || a.name.localeCompare(b.name)) };
}

const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
function shopLi(s, c) {
  const w = safeUrl(s.website);
  const rules = parseOpeningHours(s.opening_hours);
  const hours = rules ? hoursText(rules) : String(s.opening_hours || "").trim().slice(0, 120);
  const go = `<a class="cv-go" href="https://www.google.com/maps/dir/?api=1&amp;destination=${s.lat},${s.lng}" rel="noopener">Directions</a>`;
  const addr = [s.address, s.zip && !String(s.address || "").includes(s.zip) ? s.zip : "", s.city].filter(Boolean).join(", ");
  const init = String(s.name).split(/\s+/).filter((x) => /^[A-Za-z0-9À-ɏ]/.test(x)).slice(0, 2).map((x) => x[0].toUpperCase()).join("") || "M";
  return `<li class="cv-shop">
<div class="cv-shop-head"><span class="cv-init cvt${[...s.name].reduce((a, ch) => (a + ch.charCodeAt(0)) % 3, 0)}" aria-hidden="true">${esc(init)}</span><div class="cv-shop-id"><strong>${w ? `<a href="${esc(w)}" rel="noopener">${esc(s.name)}</a>` : esc(s.name)}</strong><br>${esc(addr)}</div></div>
${hours ? `<p class="cv-hours"><span class="pg-dim">Hours: ${esc(hours)}</span></p>` : ""}
<p class="cv-acts">${go}${w ? ` <span class="pg-dim">${esc(hostOf(w))}</span>` : ""}</p>
</li>`;
}

function shopLd(s, cc) {
  if (!s || !s.name || !s.address || !s.city || !isFinite(s.lat) || !isFinite(s.lng)) return null;
  const address = { "@type": "PostalAddress", streetAddress: s.address, addressLocality: s.city, addressCountry: cc };
  if (s.zip) address.postalCode = String(s.zip);
  const ld = { "@type": "CafeOrCoffeeShop", name: s.name, address, geo: { "@type": "GeoCoordinates", latitude: s.lat, longitude: s.lng } };
  const url = safeUrl(s.website);
  if (url) ld.url = url;
  const rules = parseOpeningHours(s.opening_hours);
  const spec = rules ? openingHoursSpec(rules) : [];
  if (spec.length) ld.openingHoursSpecification = spec;
  return ld;
}
const crumbLd = (items) => ({ "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: items.map(([name, item], i) => ({ "@type": "ListItem", position: i + 1, name, item })) });
const crumbHtml = (trail, last) => `<nav class="pg-crumb" data-boiler aria-label="Breadcrumb">${trail.map(([n, h]) => `<a href="${esc(h)}">${esc(n)}</a> <span aria-hidden="true">›</span>`).join(" ")} <span>${esc(last)}</span></nav>`;
const FOOT = "Matcha Map is a free map of matcha shops and pop-ups. Shop places come from Overture Maps (open data) and the shops' own websites; map data © OpenStreetMap contributors.";

function cityPage(c, k, nearby) {
  const country = k.name, label = `${c.name}, ${country}`, n = c.shops.length;
  const names = c.shops.slice(0, 3).map((s) => s.name);
  const withHours = c.shops.filter((s) => s.opening_hours).length, withSite = c.shops.filter((s) => safeUrl(s.website)).length;
  const lead = `${plural(n, "matcha shop")} in ${label}: ${andList(names)}${n > 3 ? " and more" : ""}. ${c.verified ? `${c.verified === n ? "Every one was" : c.verified === 1 ? "1 shop was" : `${c.verified} shops were`} confirmed on the shop's own website. ` : ""}Each listing has an address and a Directions link${withHours ? `, and opening hours where the shop's own site prints them` : ""}. Pop-up dates are not listed for ${c.name} yet.`;
  const key = `${c.cc.toLowerCase()}/${c.slug}`;
  const faq = [
    { q: `Where can I get matcha in ${c.name}?`, a: `${plural(n, "matcha shop")} ${n === 1 ? "is" : "are"} listed in ${label}${n > 1 ? `, among them ${andList(names)}` : `: ${names[0]}`}. The list above gives each address and a Directions link.` },
    { q: `Are the opening hours of the shops in ${c.name} on this page?`, a: `${withHours ? `${plural(withHours, "shop")} of the ${n} in ${c.name} ${withHours === 1 ? "has" : "have"} hours printed on its own website, and they are shown above.` : `None of the ${plural(n, "shop")} in ${c.name} prints opening hours we could read, so none are shown.`} Check the shop's website${withSite ? "" : " or its social page"} before you go.` },
    { q: `Where do the ${c.name} matcha shops come from?`, a: `Overture Maps, an open map of places, lists ${plural(n, "place")} in ${label} named for matcha. ${c.verified ? `${plural(c.verified, "shop")} ${c.verified === 1 ? "is" : "are"} also confirmed by the shop's own website.` : "None is confirmed by its own website yet, so go by the shop's own opening hours."}` },
  ];
  if (nearby.length) faq.push({ q: `Where else can I look for matcha near ${c.name}?`, a: `Other cities in ${country} with listed matcha shops: ${nearby.slice(0, 5).map((x) => `${x.name} (${plural(x.shops.length, "shop")})`).join(", ")}.` });
  const faqHtml = `<section class="pg-faq"><h2>Questions</h2>\n${faq.map((x) => `<details><summary>${esc(x.q)}</summary><p>${esc(x.a)}</p></details>`).join("\n")}\n</section>`;
  const mm = miniMapSvg(c, c.shops, [], key, H);
  const crumb = crumbHtml([["Matcha Map", "/"], ["Around the world", "/world/"], [country, "/" + worldPath(c.cc)]], c.name);
  let b = `${crumb}\n<section class="cv-hero"><div class="cv-hero-text"><h1>Matcha shops in ${esc(label)}</h1>\n<p class="pg-lead">${esc(lead)}</p>\n<p class="pg-sub" data-boiler><a class="pg-btn" href="/?world=${esc(key)}">Open ${esc(c.name)} on the map</a></p></div>${skylineHtml(c.name, n > 8 ? 500000 : n > 3 ? 100000 : 0)}</section>\n`;
  b += `<section class="cv-sec"><h2>Matcha shops in ${esc(c.name)}</h2>\n<ul class="cv-shops">\n${c.shops.map((s) => shopLi(s, c)).join("\n")}\n</ul></section>\n`;
  if (mm && mm.svg) b += `<section class="cv-map"><a class="cv-map-a" href="/?world=${esc(key)}">${mm.svg}<span class="cv-map-cap"><span class="cv-key"><i class="cv-k-s"></i>shop</span><span class="cv-map-go">Open ${esc(c.name)} on the live map</span></span></a></section>\n`;
  b += faqHtml;
  if (nearby.length) b += `<section class="cv-sec"><h2>More cities in ${esc(country)}</h2>\n<ul class="pg-chips">\n${nearby.slice(0, 12).map((x) => `<li><a href="/${worldPath(x.cc, x.slug)}">${esc(x.name)}</a> <span class="pg-dim">${plural(x.shops.length, "shop")}</span></li>`).join("\n")}\n</ul>\n<p class="pg-sub"><a href="/${worldPath(c.cc)}">All matcha shops in ${esc(country)}</a></p></section>\n`;
  b += `<p class="pg-cta" data-boiler><a class="pg-btn" href="/add/">Add a shop or pop-up</a></p>\n`;
  b += `<section class="pg-how" data-boiler><h2>How this map works</h2>\n<p>Matcha Map puts matcha shops and pop-ups on one map. Shop places come from Overture Maps and from each shop's own website; hours and menus are read from the shop's own pages. When a shop has not published something, the page says nothing instead of guessing.</p></section>\n`;
  b += `<a class="cv-sticky" href="/?world=${esc(key)}">Open the map</a>\n`;
  const title = `Matcha shops in ${label}: addresses, hours and directions`;
  const desc = clip(`${plural(n, "matcha shop")} in ${label}: ${andList(names)}${n > 3 ? " and more" : ""}. Addresses, opening hours where posted, and directions on Matcha Map.`, 158);
  const canonical = `${SITE_URL}/${worldPath(c.cc, c.slug)}`;
  const ld = [crumbLd([["Matcha Map", SITE_URL + "/"], ["Around the world", SITE_URL + "/world/"], [country, `${SITE_URL}/${worldPath(c.cc)}`], [label, canonical]])];
  for (const s of c.shops.slice(0, 12)) { const l = shopLd(s, c.cc); if (l) ld.push({ "@context": "https://schema.org", ...l }); }
  if (c.indexable) ld.push({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map((x) => ({ "@type": "Question", name: x.q, acceptedAnswer: { "@type": "Answer", text: x.a } })) });
  return shell({ title, desc, canonical, ld, body: b, noindex: !c.indexable, seo: worldSeoAttr({ ups: 0, shops: n, verified: c.verified }), tpl2: true, foot: FOOT });
}

function countryPage(k, indexable) {
  const n = k.shops, nc = k.cities.length;
  const lead = `${plural(n, "matcha shop")} in ${plural(nc, "city")} across ${k.name}: ${andList(k.cities.slice(0, 3).map((c) => `${c.name} (${c.shops.length})`))}${nc > 3 ? " and more" : ""}. Pick a city for addresses, hours and directions.`;
  const all = k.cities.flatMap((c) => c.shops), withSite = all.filter((s) => safeUrl(s.website)).length, withHours = all.filter((s) => s.opening_hours).length;
  const about = `${k.name} has ${plural(nc, "city")} with listed matcha shops. ${k.cities[0].name} leads with ${plural(k.cities[0].shops.length, "shop")}${k.cities[1] ? `, then ${k.cities[1].name} with ${k.cities[1].shops.length}` : ""}. Of the ${n} shops, ${withSite} have a website listed and ${withHours} print opening hours we could read${k.verified ? `; ${k.verified} had matcha confirmed on their own site` : ""}. Places come from Overture Maps, an open map of places, and from the shops' own websites, so check a shop's hours before you travel.`;
  const crumb = crumbHtml([["Matcha Map", "/"], ["Around the world", "/world/"]], k.name);
  const b = `${crumb}\n<h1>Matcha shops in ${esc(k.name)}</h1>\n<p class="pg-lead">${esc(lead)}</p>\n<p class="pg-sub" data-boiler><a class="pg-btn" href="/?world=${k.cc.toLowerCase()}">Open ${esc(k.name)} on the map</a></p>\n<p class="pg-intro">${esc(about)}</p>
<section><h2>Cities in ${esc(k.name)}</h2>\n<ul class="pg-list pg-shops">\n${k.cities.map((c) => `<li><strong><a href="/${worldPath(c.cc, c.slug)}">${esc(c.name)}</a></strong> <span class="pg-dim">${plural(c.shops.length, "shop")}${c.verified ? `, ${c.verified} confirmed on its own website` : ""}</span><br>${esc(andList(c.shops.slice(0, 3).map((s) => s.name)))}${c.shops.length > 3 ? " and more" : ""}</li>`).join("\n")}\n</ul></section>\n<section class="pg-how" data-boiler><h2>How this map works</h2>\n<p>Matcha Map puts matcha shops and pop-ups on one map. Shop places come from Overture Maps and from each shop's own website. When a shop has not published something, the page says nothing instead of guessing.</p></section>\n`;
  const canonical = `${SITE_URL}/${worldPath(k.cc)}`;
  return shell({ title: `Matcha shops in ${k.name}: every city on Matcha Map`, desc: clip(`${plural(n, "matcha shop")} in ${plural(nc, "city")} across ${k.name}, listed city by city with addresses and directions on Matcha Map.`, 158), canonical,
    ld: [crumbLd([["Matcha Map", SITE_URL + "/"], ["Around the world", SITE_URL + "/world/"], [k.name, canonical]])], body: b, noindex: !indexable, seo: `h${k.indexableCities}`, foot: FOOT });
}

function indexPage(countries, indexable) {
  const n = countries.reduce((a, k) => a + k.shops, 0), nc = countries.reduce((a, k) => a + k.cities.length, 0);
  const lead = `${plural(n, "matcha shop")} in ${plural(nc, "city")} across ${plural(countries.length, "country")} outside the United States: ${andList(countries.slice(0, 3).map((k) => `${k.name} (${k.shops})`))}${countries.length > 3 ? " and more" : ""}.`;
  const b = `${crumbHtml([["Matcha Map", "/"]], "Around the world")}\n<h1>Matcha shops around the world</h1>\n<p class="pg-lead">${esc(lead)}</p>\n<section><h2>Countries</h2>\n<ul class="pg-list pg-shops">\n${countries.map((k) => `<li><strong><a href="/${worldPath(k.cc)}">${esc(k.name)}</a></strong> <span class="pg-dim">${plural(k.shops, "shop")} in ${plural(k.cities.length, "city")}</span><br>${esc(andList(k.cities.slice(0, 3).map((c) => c.name)))}${k.cities.length > 3 ? " and more" : ""}</li>`).join("\n")}\n</ul></section>\n<section class="pg-how" data-boiler><h2>How this map works</h2>\n<p>Matcha Map puts matcha shops and pop-ups on one map. Shop places come from Overture Maps and from each shop's own website. The United States has its own pages by city and state.</p><p><a href="/state/">Matcha pop-ups by US state</a></p></section>\n`;
  const canonical = `${SITE_URL}/world/`;
  return shell({ title: "Matcha shops around the world: every country on Matcha Map", desc: clip(`${plural(n, "matcha shop")} in ${plural(countries.length, "country")} outside the United States, by country and city, with addresses and directions.`, 158), canonical,
    ld: [crumbLd([["Matcha Map", SITE_URL + "/"], ["Around the world", canonical]])], body: b, noindex: !indexable, seo: `h${countries.reduce((a, k) => a + k.indexableCities, 0)}`, foot: FOOT });
}

// shops: the site layer rows. prev: data/pages-lastmod.json. day: the data's day (YYYY-MM-DD), the lastmod a changed page gets.
export function buildWorld({ shops, prev = {}, day }) {
  const { cities, countries } = groupWorld(shops);
  const files = new Map(), stamps = {}, pages = [];
  const stamp = (key, html, indexable) => {
    const h = hash12(hashInput(html)), p = prev[key];
    const lm = p && p[0] === h ? p[1] : p && p[1] > day ? p[1] : day;
    stamps[key] = [h, lm];
    pages.push({ key, indexable, lastmod: lm });
  };
  for (const k of countries) {
    for (const c of k.cities) {
      const html = cityPage(c, k, k.cities.filter((x) => x !== c));
      files.set(worldPath(c.cc, c.slug) + "index.html", html);
      stamp(`world/${c.cc.toLowerCase()}/${c.slug}`, html, c.indexable);
    }
    const hubOk = k.indexableCities >= WORLD_HUB_MIN_CITIES;
    const html = countryPage(k, hubOk);
    files.set(worldPath(k.cc) + "index.html", html);
    stamp(`world/${k.cc.toLowerCase()}`, html, hubOk);
  }
  if (countries.length) {
    const ok = countries.reduce((a, k) => a + k.indexableCities, 0) >= WORLD_HUB_MIN_CITIES;
    const html = indexPage(countries, ok);
    files.set("world/index.html", html);
    stamp("world", html, ok);
  }
  const worldJson = {
    countries: countries.map((k) => ({ cc: k.cc, name: k.name, n: k.shops, bbox: k.bbox.map((x) => Math.round(x * 1e4) / 1e4) })),
    cities: cities.map((c) => ({ cc: c.cc, slug: c.slug, name: c.name, lat: Math.round(c.lat * 1e4) / 1e4, lng: Math.round(c.lng * 1e4) / 1e4, n: c.shops.length })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)),
  };
  files.set("data/world.json", JSON.stringify(worldJson));
  return { files, stamps, pages, countries, cities };
}

export const WORLD_START = "<!-- world:start -->";
export const WORLD_END = "<!-- world:end -->";
// The home page's crawlable links to the world pages, between the markers of site/index.html (one line per country).
export function worldBlock(countries) {
  if (!countries.length) return `${WORLD_START}\n${WORLD_END}`;
  return `${WORLD_START}\n<p class="pg-dim">Matcha shops around the world</p>\n<ul class="pg-chips">\n${countries.map((k) => `<li><a href="/${worldPath(k.cc)}">${esc(k.name)}</a></li>`).join("\n")}\n</ul>\n${WORLD_END}`;
}

export function run({ root = ROOT, now = new Date() } = {}) {
  const read = (p, d) => { try { return JSON.parse(fs.readFileSync(path.join(root, p), "utf8")); } catch { return d; } };
  const shops = readSiteShops(root).shops || [];
  const prev = read("data/pages-lastmod.json", {});
  const day = String((read("site/data/shops.json", {}) || {}).generated || now.toISOString()).slice(0, 10);
  const out = buildWorld({ shops, prev, day });
  const site = path.join(root, "site");
  fs.rmSync(path.join(site, "world"), { recursive: true, force: true });
  for (const [p, text] of out.files) { const f = path.join(site, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); }
  // the stamps of the world pages sit in data/pages-lastmod.json beside the others (gen-pages.js keeps the world/ keys when it rewrites the file)
  const all = Object.fromEntries(Object.entries(prev).filter(([k]) => k !== "world" && !k.startsWith("world/")));
  fs.writeFileSync(path.join(root, "data/pages-lastmod.json"), JSON.stringify({ ...all, ...out.stamps }) + "\n");
  // the home page's links to the countries
  const ix = path.join(site, "index.html");
  if (fs.existsSync(ix)) {
    const html = fs.readFileSync(ix, "utf8");
    if (html.includes(WORLD_START) && html.includes(WORLD_END)) {
      const next = html.replace(new RegExp(WORLD_START + "[\\s\\S]*?" + WORLD_END), () => worldBlock(out.countries));
      if (next !== html) fs.writeFileSync(ix, next);
    }
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const o = run();
  const ix = o.pages.filter((p) => p.indexable).length;
  console.log(`world pages: ${o.cities.length} cities in ${o.countries.length} countries, ${o.pages.length} pages, ${ix} indexable`);
}
