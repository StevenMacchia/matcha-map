// node qa/mocks/city-2026-12/build-mocks.mjs
// Writes a-editorial/index.html, b-today/index.html and c-map/index.html from data.mjs (the Raleigh page, word for word). Each direction's
// CSS sits beside its page (style.css) because the page CSP allows no inline style. Mocks only: nothing here is read by the build.
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
import { P, head, esc, evMap, shopMap, dirs, toMap } from "./data.mjs";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const places = JSON.parse(fs.readFileSync(path.join(HERE, "assets", "map", "places.json"), "utf8"));
const mattie = (id, cls = "") => `<svg class="${cls}" viewBox="0 0 64 64" aria-hidden="true"><use href="../assets/characters.svg#${id}"/></svg>`;
const crumb = (cls) => `<nav class="${cls}" aria-label="Breadcrumb">${P.crumb.map(([h, t]) => (h ? `<a href="${h}">${t}</a>` : `<span>${t}</span>`)).join(` <span aria-hidden="true">›</span> `)}</nav>`;
const brandName = (e) => (e.href ? `<a href="${e.href}">${esc(e.brand)}</a>` : esc(e.brand));
const shopName = (s) => `<a href="${s.web}" rel="noopener">${esc(s.name)}</a>`;
const faq = (cls) => `<section class="${cls}" data-rv><h2>${P.faqH}</h2>\n${P.faq.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join("\n")}\n</section>`;
const ctas = (cls) => `<p class="${cls}">${P.cta.map(([h, t]) => `<a href="${h}">${t}</a>`).join(" ")}</p>`;
const cities = (cls) => `<section class="${cls}" data-rv><h2>${P.citiesH}</h2><ul>${P.cities.map(([h, t, d]) => `<li><a href="${h}">${t}</a> <span>${d}</span></li>`).join("")}</ul><p><a href="${P.stateLink[0]}">${P.stateLink[1]}</a></p></section>`;
const how = (cls) => `<section class="${cls}" data-rv><h2>${P.howH}</h2><p>${P.how}</p><p class="credit">${P.credit}</p></section>`;
const foot = (cls) => `<footer class="${cls}"><p>${P.foot}</p><p>${P.follow}</p></footer>`;
const brandsList = () => P.brands.map((b) => `<li><a href="${b.href}">${esc(b.name)}</a>${b.ig ? ` <a class="ig" href="https://www.instagram.com/${b.ig}/" rel="noopener">@${b.ig}</a>` : ""}${b.f ? ` <span class="f">${b.f}</span>` : ""}</li>`).join("\n");
const nearList = () => P.near.map(([b, w, h]) => `<li><strong>${esc(b)}</strong> <span>${w}</span> <a href="${h}">Details</a></li>`).join("\n");
const write = (dir, html) => { fs.mkdirSync(path.join(HERE, dir), { recursive: true }); fs.writeFileSync(path.join(HERE, dir, "index.html"), html); console.log(dir, html.length, "bytes"); };
const MOTION = `\n<link rel="stylesheet" href="../assets/motion.css">\n<script src="../assets/reveal.js" defer></script>`;
const fonts = MOTION + `\n<link rel="preload" href="../assets/fonts/fraunces.woff2" as="font" type="font/woff2" crossorigin>\n<link rel="preload" href="../assets/fonts/instrument-sans.woff2" as="font" type="font/woff2" crossorigin>`;

// ---------------------------------------------------------------- A. Editorial
{
  const ev = (e) => `<li class="ev">
<p class="t">${e.when}</p>
<div class="who"><h4>${brandName(e)}</h4><p class="where">${esc(e.venue)}${e.addr ? ` <span>· ${esc(e.addr)}</span>` : ""}</p>${e.menu ? `<p class="menu">${e.menu}</p>` : ""}${e.unsure ? `<p class="note">${P.unsure}</p>` : ""}</div>
<p class="go"><a href="${e.post}" rel="noopener">See the post</a> <a href="${evMap(e.id)}">See on the map</a></p>
</li>`;
  const cafe = (s) => `<li class="cafe">
<img class="drink" src="../assets/drinks/${s.draw}.svg" alt="" width="64" height="65" loading="lazy">
<h4>${shopName(s)} <span class="mi">${s.mi}</span></h4>
<p class="addr">${esc(s.addr)}</p>
${s.hours ? `<p class="hours">Hours: ${s.hours}</p>` : ""}
<p class="pour"><span>What they pour</span> ${s.pour.map(esc).join(", ")}</p>
<p class="go"><a href="${dirs(...s.at)}" rel="noopener">Directions</a> <a href="${shopMap(s.id)}">See on the map</a></p>
</li>`;
  const lf = P.core[0];
  const html = `${head("style.css", fonts)}
<body>
<header class="top">
<a class="sig" href="/">${mattie("m-happy")}<span>Matcha Map</span></a>
<a class="topmap" href="${P.mapLink[0]}">Open the map</a>
</header>
<main>
<a class="hero" href="${P.mapLink[0]}" aria-label="${P.mapLink[1]}">
<picture><source media="(min-width: 760px)" srcset="../assets/map/a-1440.webp"><img src="../assets/map/a-390.webp" alt="" width="390" height="560"></picture>
</a>
<div class="intro">
${crumb("crumb")}
${mattie("m-wave", "hero-mattie")}
<h1><span class="k">${P.h1a}</span> <span class="city">${P.h1b}</span></h1>
<p class="lead">${P.lead}</p>
<p class="next">${P.intro}</p>
<p class="door"><a href="${P.mapLink[0]}">${P.mapLink[1]}</a></p>
</div>

<section class="wk" data-rv>
<h2>${P.wkH}</h2>
<p>${P.wkP} <a href="${P.wkLink[0]}">${P.wkLink[1]}</a></p>
</section>

<section class="sched">
<h2 data-rv>${P.upH}</h2>
<p class="dim">${P.upNote}</p>
${P.days.map((d, i) => `<div class="day${i === 1 ? " withpic" : ""}" data-rv>
<h3><span class="wd">${d.h.split(",")[0]},</span> <span class="dt">${d.h.split(", ")[1]}</span></h3>
<ul>${d.evs.map(ev).join("\n")}</ul>
${i === 1 ? `<figure class="pic" data-rv="wipe"><img src="../assets/brand/saiko-photo.webp" alt="An iced matcha latte in a Saikō Matcha House cup" width="640" height="1119" loading="lazy"><figcaption>Saikō Matcha House. Photo: saikomatchahouse.com</figcaption></figure>` : ""}
</div>`).join("\n")}
</section>

<section class="shops">
<h2 data-rv>${P.shopsH}</h2>
<h3 class="tier">The matcha shop</h3>
<article class="feature">
<figure data-rv="wipe"><img src="../assets/brand/littlefoot-photo.webp" alt="Matcha being stone-ground, from Littlefoot Matcha's own site" width="560" height="315" loading="lazy"><figcaption>Photo: littlefootmatcha.com</figcaption></figure>
<div class="ftext" data-rv>
<img class="logo" src="../assets/brand/littlefoot-logo.svg" alt="" width="152" height="43">
<h4>${shopName(lf)} <span class="mi">${lf.mi}</span></h4>
<p class="addr">${lf.addr}</p>
<p class="hours">Hours: ${lf.hours}</p>
<p class="aside">${lf.note}</p>
<p class="go"><a href="${dirs(...lf.at)}" rel="noopener">Directions</a> <a href="${shopMap(lf.id)}">See on the map</a></p>
</div>
</article>
<h3 class="tier tier2">Also pours matcha</h3>
<ul class="cafes" data-rv-list>
${P.serves.map(cafe).join("\n")}
</ul>
<p class="dim">${P.more} <a href="${P.mapLink[0]}">${P.mapCap.go}</a></p>
</section>

<section class="brands" data-rv>
<h2>${P.brandsH}</h2>
<ul>
${brandsList()}
</ul>
</section>

<section class="near" data-rv>
<h2>${P.nearH}</h2>
<ul>
${nearList()}
</ul>
</section>

${faq("faq")}
${ctas("cta")}
${cities("cities")}
${how("how")}
</main>
${foot("foot")}
</body>
</html>
`;
  write("a-editorial", html);
}

// ---------------------------------------------------------------- B. Today first
{
  const ev = (e) => `<li class="ev">
<p class="t">${e.when}</p>
<h4>${brandName(e)}</h4>
<p class="where">${esc(e.venue)}${e.addr ? ` · ${esc(e.addr)}` : ""}</p>
${e.menu ? `<p class="menu">${e.menu}</p>` : ""}${e.unsure ? `<p class="note">${P.unsure}</p>` : ""}
<p class="go"><a href="${evMap(e.id)}">See on the map</a> <a href="${e.post}" rel="noopener">See the post</a></p>
</li>`;
  const row = (s) => `<li class="cafe">
<img class="drink" src="../assets/drinks/${s.draw}.svg" alt="" width="52" height="53" loading="lazy">
<div>
<h4>${shopName(s)}</h4>
<p class="today">${s.today ? `Open today ${s.today}` : "Hours not posted"} <span>· ${s.mi}</span></p>
<p class="addr">${esc(s.addr)}</p>
${s.hours ? `<p class="hours">Hours: ${s.hours}</p>` : ""}
<p class="pour">What they pour: ${s.pour.map(esc).join(", ")}</p>
<p class="go"><a href="${shopMap(s.id)}">See on the map</a> <a href="${dirs(...s.at)}" rel="noopener">Directions</a></p>
</div>
</li>`;
  const lf = P.core[0];
  const html = `${head("style.css", MOTION + `\n<link rel="preload" href="../assets/fonts/mplus-rounded-1c-latin-500.woff2" as="font" type="font/woff2" crossorigin>\n<link rel="preload" href="../assets/fonts/mplus-rounded-1c-latin-700.woff2" as="font" type="font/woff2" crossorigin>`)}
<body>
<header class="top">
<a class="home" href="/">${mattie("m-base")}<span>Matcha Map</span></a>
<a class="topmap" href="${P.mapLink[0]}">Open the map</a>
</header>
<main>
${crumb("crumb")}
<h1>${P.h1a} ${P.h1b}</h1>
<p class="lead">${P.lead}</p>

<div class="now">
<div class="todayline"><p><span class="k">Today, Tue Dec 1</span> Nothing listed in Raleigh today. ${P.intro}</p>${mattie("m-wave", "today-mattie")}</div>
<a class="door" href="${P.mapLink[0]}">
<span class="frame"><picture><source media="(min-width: 960px)" srcset="../assets/map/b-720.webp"><img src="../assets/map/b-390.webp" alt="" width="358" height="240"></picture></span>
<span class="btn">Open the map</span>
<span class="cap">${P.mapLink[1]}: pop-ups, shops and cafés, today and the days ahead.</span>
</a>
<section class="wk">
<h2>${P.wkH}</h2>
<p>${P.wkP} <a href="${P.wkLink[0]}">${P.wkLink[1]}</a></p>
</section>
<section class="up">
<h2>${P.upH}</h2>
${P.days.map((d) => `<h3 class="day" data-rv><span class="n">${d.n}</span> ${d.h}</h3>
<ul data-rv-list>${d.evs.map(ev).join("\n")}</ul>`).join("\n")}
<p class="dim">${P.upNote}</p>
</section>
</div>

<section class="places">
<h2>${P.shopsH}</h2>
<h3 class="tier">Matcha shops</h3>
<ul class="core">
<li class="shop" data-rv>
<img class="logo" src="../assets/brand/littlefoot-logo.svg" alt="" width="152" height="43">
<h4>${shopName(lf)}</h4>
<p class="today">Open today ${lf.today} <span>· ${lf.mi}</span></p>
<p class="addr">${lf.addr}. ${lf.note}.</p>
<p class="hours">Hours: ${lf.hours}</p>
<p class="go"><a href="${shopMap(lf.id)}">See on the map</a> <a href="${dirs(...lf.at)}" rel="noopener">Directions</a></p>
</li>
</ul>
<h3 class="tier">Also pours matcha</h3>
<p class="tiernote">Cafés with matcha on the menu, nearest first.</p>
<ul class="cafes" data-rv-list>
${P.serves.map(row).join("\n")}
</ul>
<p class="dim">${P.more}</p>
</section>

<section class="brands" data-rv>
<h2>${P.brandsH}</h2>
<ul>
${brandsList()}
</ul>
</section>
<section class="near" data-rv>
<h2>${P.nearH}</h2>
<ul>
${nearList()}
</ul>
</section>
${faq("faq")}
${ctas("cta")}
${cities("cities")}
${how("how")}
</main>
${foot("foot")}
</body>
</html>
`;
  write("b-today", html);
}

// ---------------------------------------------------------------- C. The map as the page
{
  // every place on the crops gets a number; the lists below use the same numbers, so the list is the map's key
  const BANDS = [
    { k: "c1", h: "Downtown", items: [["core", 0, "Littlefoot Matcha"], ["serves", 4, "Heirloom Brewshop"]] },
    { k: "c2", h: "Hillsborough Street and Village District", items: [["ev", "Village District", "Village District"], ["serves", 2, "MOMO HOUSE"], ["serves", 3, "Purple Spoon"]] },
    { k: "c3", h: "North of downtown", items: [["ev", "The Exchange Raleigh", "The Exchange Raleigh"], ["serves", 1, "Songbird"], ["serves", 0, "Deja Brew"], ["serves", 5, "Bowlba Cafe"]] },
    { k: "c4", h: "West, toward Cary", items: [["ev", "Maynard Crossing", "Maynard Crossing"], ["serves", 9, "Great Harvest"], ["serves", 6, "Esteamed Coffee"], ["serves", 7, "Sugar Koi"], ["serves", 8, "Cha House Cary"], ["serves", 10, "Pineapple Sol"]] },
  ];
  let n = 0; const numOf = {};
  for (const b of BANDS) for (const it of b.items) { it.n = ++n; if (it[0] === "ev") numOf[it[1]] = n; }
  // labels that would sit on top of each other are nudged (left, below)
  const NUDGE = { "Maynard Crossing": "l", "Great Harvest": "b", "Songbird": "b", "Village District": "l", "The Exchange Raleigh": "l" };
  // an SVG over the crop with the crop's own pixel size as its viewBox (no inline style: the page CSP has no 'unsafe-inline')
  const marks = (b, w, nudge = NUDGE) => { const [W, H] = { "c0-640": [640, 420], "c0-390": [390, 260] }[`${b.k}-${w}`] || (w === "760" ? [760, 520] : [390, 300]); return `<svg class="marks m${w}" viewBox="0 0 ${W} ${H}" aria-hidden="true">${b.items.map((it) => {
    const [x, y] = places[`${b.k}-${w}`][it[2]], nd = nudge[it[2]], lx = x + (nd === "l" ? -19 : 19), ly = y + (nd === "b" ? 21 : -21);
    return `<g class="${it[0]}" data-n="${it.n}"><line x1="${x}" y1="${y}" x2="${lx}" y2="${ly}"/><circle cx="${lx}" cy="${ly}" r="12"/><text x="${lx}" y="${ly + 4.5}">${it.n}</text></g>`; }).join("")}</svg>`; };
  const allEv = P.days.flatMap((d) => d.evs.map((e) => ({ ...e, d })));
  const shopEntry = (s, num, core) => `<li class="pl${core ? " core" : ""}" data-n="${num}">
<span class="num">${num}</span>
${s.draw ? `<img class="drink" src="../assets/drinks/${s.draw}.svg" alt="" width="52" height="53" loading="lazy">` : ""}
<div>${core ? `<p class="k">The matcha shop</p>` : ""}
<h4>${shopName(s)} <span class="mi">${s.mi}</span></h4>
<p class="addr">${esc(s.addr)}${core ? `. ${s.note}.` : ""}</p>
${s.hours ? `<p class="hours">Hours: ${s.hours}</p>` : ""}
${s.pour.length ? `<p class="pour"><span>What they pour</span> ${s.pour.map(esc).join(", ")}</p>` : ""}
<p class="go"><a href="${dirs(...s.at)}" rel="noopener">Directions</a> <a href="${shopMap(s.id)}">See on the map</a></p>
</div></li>`;
  const venueEntry = (venue, num) => { const evs = allEv.filter((e) => e.venue === venue); return `<li class="pl venue" data-n="${num}">
<span class="num ev">${num}</span>
<div><p class="k">Pop-up place</p>
<h4>${esc(venue)}${evs[0].addr ? ` <span class="mi">${esc(evs[0].addr)}</span>` : ""}</h4>
<p class="addr">${evs.map((e) => `${e.day}, ${e.brand}`).join("; ")}</p>
</div></li>`; };
  // inside a band: the pop-up place and the matcha shop first, the cafés after them under their own small heading
  const band = (b) => {
    const first = b.items.filter((it) => it[0] !== "serves"), cafes = b.items.filter((it) => it[0] === "serves");
    const one = (it) => (it[0] === "ev" ? venueEntry(it[1], it.n) : shopEntry(P[it[0]][it[1]], it.n, it[0] === "core"));
    return `<div class="band" data-rv="fade">
<div class="crop"><picture><source media="(min-width: 900px)" srcset="../assets/map/${b.k}-760.webp"><img src="../assets/map/${b.k}-390.webp" alt="" width="390" height="300" loading="lazy"></picture>
${marks(b, "390")}${marks(b, "760")}</div>
<div class="list"><h3>${b.h}</h3>
<ul>${first.map(one).join("\n")}</ul>
${cafes.length ? `<p class="also">Also pours matcha</p><ul>${cafes.map(one).join("\n")}</ul>` : ""}
</div></div>`;
  };
  const html = `${head("style.css", fonts + '\n<link rel="stylesheet" href="link.css">')}
<body>
<header class="top">
<a class="sig" href="/">${mattie("m-happy")}<span>Matcha Map</span></a>
<a class="topmap" href="${P.mapLink[0]}">Open the map</a>
</header>
<main>
<div class="opening">
${crumb("crumb")}
<h1><span class="k">${P.h1a}</span> <span class="city">${P.h1b}</span></h1>
<p class="lead">${P.lead}</p>
<p class="next">${P.intro}</p>
<p class="door"><a href="${P.mapLink[0]}">${P.mapLink[1]}</a></p>
<a class="overview" href="${P.mapLink[0]}" aria-label="${P.mapLink[1]}"><picture><source media="(min-width: 900px)" srcset="../assets/map/c0-640.webp"><img src="../assets/map/c0-390.webp" alt="" width="390" height="260"></picture>
${(() => { const ov = { k: "c0", items: [["ev", 0, "Village District"], ["ev", 0, "The Exchange Raleigh"], ["ev", 0, "Maynard Crossing"]] }; ov.items.forEach((it) => (it.n = numOf[it[2]])); const nd = { "The Exchange Raleigh": "l" }; return marks(ov, "390", nd).replace("m390", "o390") + marks(ov, "640", nd).replace("m640", "o640"); })()}
<span class="walker" aria-hidden="true"><svg class="w1" viewBox="0 0 64 64"><use href="../assets/characters.svg#m-walk1"/></svg><svg class="w2" viewBox="0 0 64 64"><use href="../assets/characters.svg#m-walk2"/></svg></span></a>
</div>

<section class="key">
<div class="wk"><h2>${P.wkH}</h2>
<p>${P.wkP} <a href="${P.wkLink[0]}">${P.wkLink[1]}</a></p></div>
<div class="up">
<h2>${P.upH}</h2>
<p class="dim">${P.upNote} The number is the place on the maps below.</p>
${P.days.map((d) => `<h3>${d.h}</h3><ul data-rv-list>${d.evs.map((e) => `<li class="ev"><span class="num ev">${numOf[e.venue]}</span><div>
<p class="line"><span class="t">${e.when}</span> <strong>${brandName(e)}</strong></p>
<p class="where">${esc(e.venue)}${e.addr ? ` · ${esc(e.addr)}` : ""}</p>${e.menu ? `<p class="menu">${e.menu}</p>` : ""}${e.unsure ? `<p class="note">${P.unsure}</p>` : ""}
<p class="go"><a href="${e.post}" rel="noopener">See the post</a> <a href="${evMap(e.id)}">See on the map</a></p></div></li>`).join("\n")}</ul>`).join("\n")}
</div>
</section>

<section class="walk">
<h2>${P.shopsH}</h2>
<p class="dim">From downtown out, on the live map. ${P.more}</p>
${BANDS.map(band).join("\n")}
<p class="credit">Map crops from matchamap.app, Dec 1. Map data © OpenStreetMap contributors, OpenFreeMap. <a href="${P.mapLink[0]}">${P.mapCap.go}</a></p>
</section>

<section class="brands" data-rv><h2>${P.brandsH}</h2><ul>
${brandsList()}
</ul></section>
<section class="near" data-rv><h2>${P.nearH}</h2><ul>
${nearList()}
</ul></section>
${faq("faq")}
${ctas("cta")}
${cities("cities")}
${how("how")}
</main>
${foot("foot")}
</body>
</html>
`;
  write("c-map", html);
  // hovering or focusing a place in a list lifts its number on the crop beside it. One rule per number, 1 to 30, so the same file serves
  // every city (no place has more numbers than that); :has() is required, and without it the list and the map simply do not link.
  fs.writeFileSync(path.join(HERE, "c-map", "link.css"), "/* generated by build-mocks.mjs */\n" + Array.from({ length: 30 }, (_, i) => i + 1).map((k) =>
    `.band:has(.pl[data-n="${k}"]:is(:hover,:focus-within)) .marks g[data-n="${k}"]`).join(",\n") + " { scale: 1.3; }\n" +
    Array.from({ length: 30 }, (_, i) => i + 1).map((k) => `.band:has(.pl[data-n="${k}"]:is(:hover,:focus-within)) .marks g[data-n="${k}"] circle`).join(",\n") + " { fill: var(--ink); stroke: var(--ink); }\n" +
    Array.from({ length: 30 }, (_, i) => i + 1).map((k) => `.band:has(.pl[data-n="${k}"]:is(:hover,:focus-within)) .marks g[data-n="${k}"] text`).join(",\n") + " { fill: var(--cream); }\n");
}
