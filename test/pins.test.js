// The pin look (site/pins.js, the 2026-11-23 mock): shop, pop-up, brand, stack and neighbourhood markup, escaped, with
// image sources only over https or on this site, a day pill, and a going badge only for a real count of one or more.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const SITE = path.resolve("site");
const w = {};
vm.runInNewContext(fs.readFileSync(path.join(SITE, "pins.js"), "utf8"), { window: w });
const P = w.MatchaPins;
const tags = (html) => [...html.matchAll(/<[^>]*>/g)].map((m) => m[0]);

test("shop pin: the photo in the ring, the cup mark, the open dot only when open", () => {
  const open = P.shopPin({ photo: "https://cdn.example/s.jpg", open: true });
  assert.match(open, /class="pn pn-sh"/);
  assert.match(open, /<img data-pic="https:\/\/cdn\.example\/s\.jpg" alt="" loading="lazy" decoding="async" fetchpriority="low" referrerpolicy="no-referrer" draggable="false">/);
  assert.match(open, /class="pn-cup bx"/);
  assert.match(open, /class="pn-open"/);
  const shut = P.shopPin({ photo: "", drawn: "<span class=\"pn-draw\" data-char=\"s-shop\"></span>", serves: true });
  assert.doesNotMatch(shut, /pn-open|<img/);
  assert.match(shut, /pn-sh sv/);
  assert.match(shut, /data-char="s-shop"/, "the drawn shop when there is no photo");
});

test("pop-up pin: day pill, today pulse, going badge only from one up", () => {
  const html = P.popPin({ photo: "img/events/a.jpg", pill: "Today", today: true, going: 0 });
  assert.match(html, /pn pn-pu today/);
  assert.equal((html.match(/pn-pulse/g) || []).length, 2);
  assert.match(html, /<span class="pn-pill bx">Today<\/span>/);
  assert.doesNotMatch(html, /going/, "no badge for zero");
  assert.match(P.popPin({ pill: "Sat", going: 3 }), /<span class="pn-going bx">3 going<\/span>/);
  assert.equal(P.goingHTML(0), ""); assert.equal(P.goingHTML(-2), ""); assert.equal(P.goingHTML("x"), "");
});

test("day pill: Today, the weekday this week, else the date", () => {
  const now = new Date(2026, 10, 26, 18, 30); // Thu Nov 26
  assert.equal(P.dayPill("2026-11-26T13:00:00-06:00", now), "Today");
  assert.equal(P.dayPill("2026-11-28T10:00:00-05:00", now), "Sat");
  assert.equal(P.dayPill("2026-12-02T10:00:00-05:00", now), "Wed");
  assert.equal(P.dayPill("2026-12-03T10:00:00-05:00", now), "Dec 3");
  assert.equal(P.dayPill("2026-11-21T10:00:00-05:00", now), "Nov 21");
  assert.equal(P.dayPill("", now), "");
});

test("brand pin, stack and neighbourhood", () => {
  assert.match(P.brandPin({ photo: "/brand/leaf/avatar.jpg" }), /pn pn-br[\s\S]*<img src="\/brand\/leaf\/avatar\.jpg"/);
  assert.match(P.brandPin({ photo: "", drawn: "<svg></svg>" }), /<span class="pn-ph"><svg><\/svg><\/span>/);
  const st = P.stackPin([{ kind: "s", photo: "https://a.example/1.jpg" }, { kind: "e", photo: "" }, { kind: "b" }], 3);
  assert.equal((st.match(/pn-st pn-st/g) || []).length, 2, "two faces");
  assert.match(st, /<span class="pn-fan bx">3<\/span>/);
  const hd = P.hoodPin([{ kind: "s" }, { kind: "s" }, { kind: "e" }, { kind: "b" }], 13, 2);
  assert.equal((hd.match(/class="pn-av /g) || []).length, 3, "three faces at most");
  assert.match(hd, /<span class="hd-n">13<\/span><span class="hd-p bx">2<\/span>/);
  assert.doesNotMatch(P.hoodPin([{ kind: "s" }], 4, 0), /hd-p/, "no pink count without pop-ups");
});

test("every value is escaped and only https or local images reach a src", () => {
  const X = `"><img src=x onerror=alert(1)>`;
  for (const html of [P.shopPin({ photo: X }), P.shopPin({ photo: "http://plain.example/a.jpg" }), P.shopPin({ photo: "javascript:alert(1)" }), P.popPin({ photo: "//evil.example/a.jpg", pill: X, going: X }),
    P.brandPin({ photo: "data:image/png;base64,AAAA" }), P.stackPin([{ kind: X, photo: X }], X), P.hoodPin([{ kind: X }], X, X)]) {
    assert.doesNotMatch(html, /<img src=x|javascript:|data:image|http:\/\/|src="\/\//);
    for (const t of tags(html)) assert.doesNotMatch(t.replace(/="[^"]*"/g, ""), /\son[a-z]+/i, t);
  }
  assert.equal(P.src("../secret"), ""); assert.equal(P.src("img/a.jpg"), "img/a.jpg"); assert.equal(P.src("https://x.example/a b"), "");
});

test("the bob phase is a steady negative delay under 3.6 s", () => {
  const a = P.phase("s:1"), b = P.phase("s:1"), c = P.phase("e:2");
  assert.equal(a, b);
  assert.ok(a <= 0 && a > -3.6 && c <= 0 && c > -3.6);
});

test("the page loads pins.js before app.js and the worker precaches it", () => {
  const html = fs.readFileSync(path.join(SITE, "index.html"), "utf8");
  assert.ok(html.indexOf('src="pins.js') > 0 && html.indexOf('src="pins.js') < html.indexOf('src="app.js'));
  assert.match(fs.readFileSync(path.join(SITE, "sw.js"), "utf8"), /"\/pins\.js"/);
});

test("a pop-up at a shop's address carries the shop's cup (rung 8)", () => {
  assert.match(P.popPin({ pill: "Sat", shop: true }), /<span class="pn-cup bx" aria-hidden="true"><svg/);
  assert.doesNotMatch(P.popPin({ pill: "Sat" }), /pn-cup/);
  assert.match(P.stackPin([{ kind: "e" }, { kind: "e" }], 2, { shop: true }), /pn-fan bx">2<\/span><span class="pn-cup bx"/);
  assert.doesNotMatch(P.stackPin([{ kind: "e" }, { kind: "s" }], 2), /pn-cup/);
});

test("class pin (kind class, on its day): the pop-up card as a ticket, same box, pill and pulse; drawn markup, no icon font or remote file", () => {
  const html = P.popPin({ photo: "img/events/a.jpg", pill: "Today", today: true, ticket: true });
  assert.match(html, /class="pn pn-pu tk today"/);
  assert.match(html, /<svg class="pn-tkt" viewBox="0 0 46 46"/);
  assert.match(html, /class="pn-perf"/, "the perforation");
  assert.match(html, /<span class="pn-pill bx">Today<\/span>/);
  assert.equal((html.match(/pn-pulse/g) || []).length, 2);
  assert.doesNotMatch(P.popPin({ pill: "Sat" }), /pn-tkt| tk/, "a pop-up stays a pop-up");
  assert.doesNotMatch(html, /https?:\/\/(?!www\.w3\.org)/, "no outside address");
  const css = fs.readFileSync(path.join(SITE, "style.css"), "utf8");
  assert.match(css, /\.pn-pu\.tk \.pn-ph \{[^}]*clip-path: path\(/, "the photo is cut to the ticket");
  assert.match(css, /\.pn-pu \{ width: 46px; height: 46px;/, "the pop-up's 46 px box, which the ticket shares");
  const html2 = fs.readFileSync(path.join(SITE, "index.html"), "utf8");
  const line = /<p class="sp-tk">.*?<\/svg>([^<]*)<\/p>/.exec(html2);
  assert.ok(line && line[1].trim().split(/\s+/).length < 12, "the Show menu's one plain line, under 12 words");
});

test("design update 2026-12-13 (E5): every single pin's .pn root carries data-id after its class; groups and city pins carry none", () => {
  assert.match(P.shopPin({ id: "s1", photo: "" }), /<span class="pn pn-sh" data-id="s1">/);
  assert.match(P.popPin({ id: "024c573af8e1", pill: "Sat" }), /<span class="pn pn-pu" data-id="024c573af8e1">/);
  assert.match(P.popPin({ id: "e9", today: true, ticket: true }), /<span class="pn pn-pu tk today" data-id="e9">/);
  assert.match(P.brandPin({ id: "leaf" }), /<span class="pn pn-br" data-id="leaf">/);
  assert.doesNotMatch(P.shopPin({}), /data-id/, "no id, no attribute");
  assert.match(P.popPin({ id: `"><img src=x>` }), /data-id="&quot;&gt;&lt;img src=x&gt;"/, "escaped");
  assert.doesNotMatch(P.stackPin([{ kind: "s" }, { kind: "s" }], 2) + P.cityPin({ kind: "e", n: 4 }), /data-id/);
  assert.equal(typeof P.attach, "function"); assert.equal(P.BEAD_Z, 13);
  assert.equal(P.attach(null), false);
});

test("design update 2026-12-13 (E2): a city pin carries today's pink dot only when told, and a many-place pin is marked for the disc", () => {
  assert.match(P.cityPin({ kind: "e", n: 3, today: true }), /<span class="pn-td" aria-hidden="true"><\/span>/);
  assert.doesNotMatch(P.cityPin({ kind: "e", n: 3 }), /pn-td/);
  assert.match(P.cityPin({ kind: "s", n: 2 }), /class="pn pn-city k-s pn-many"/);
  assert.match(P.cityPin({ kind: "s", n: 1 }), /class="pn pn-city k-s"/);
  assert.match(P.cityPin({ kind: "s", n: 2 }), /<span class="pn-cn" hidden>2<\/span>/, "under the badge threshold the count waits for the disc");
  assert.match(P.cityPin({ kind: "s", n: 5 }), /<span class="pn-cn">5<\/span>/);
  assert.doesNotMatch(P.cityPin({ kind: "s", n: 1 }), /pn-cn/);
});

test("design update 2026-12-13: pins.css loads after shell.css, beads keep a 44 px tap target, only today's pop-ups bob, html.rm stills the link", () => {
  const html = fs.readFileSync(path.join(SITE, "index.html"), "utf8");
  const shell = html.indexOf('href="shell.css'), pins = html.indexOf('<link rel="stylesheet" href="pins.css?v=');
  assert.ok(shell > 0 && pins > shell, "pins.css after shell.css");
  assert.match(html, /<link rel="stylesheet" href="pins\.css\?v=[^"]+" media="print" data-mm-late>/);
  const css = fs.readFileSync(path.join(SITE, "pins.css"), "utf8").replace(/\r\n/g, "\n");
  // every bead: its size plus twice its ::before inset is at least 44 px
  const size = (sel) => { const m = new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + " \\{ width: (\\d+)px; height: (\\d+)px; \\}").exec(css); return m && [+m[1], +m[2]]; };
  const inset = (sel) => { const m = new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "::before \\{[^}]*inset: (-?\\d+)px(?: (-?\\d+)px)?;").exec(css); return m && [-m[1], -(m[2] || m[1])]; };
  const N = ":not(:hover):not(:focus-visible):not(.sel):not(.hl)", NS = ":not(:hover):not(:focus-visible):not(.fan-open):not(.hl)";
  for (const sel of [".mm-bead .mk-sh" + N, ".mm-bead .mk-sh.mk-sv" + N, ".mm-bead .mk-br" + N, ".mm-bead .mk-cl.cl-stack.cl-shops" + NS]) {
    const s = size(sel), i = inset(sel);
    assert.ok(s && i, "size and hit area for " + sel);
    assert.ok(s[1] + 2 * i[0] >= 44 && s[0] + 2 * i[1] >= 44, sel + " tap target " + (s[0] + 2 * i[1]) + "x" + (s[1] + 2 * i[0]));
  }
  assert.match(css, /\.pn-bob, \.pn-busy \.pn-bob \{ animation: none; \}/, "no idle bob on shops and brands");
  assert.match(css, /\.mk-ev\.today:not\(\.past\) \.pn-bob[^{]*\{ animation: pn-bob-today 4\.8s/);
  assert.match(css, /html\.rm \.mk\.hl:not\(\.sel\) \.pn \{ transform: none; \}/);
  assert.match(css, /\.mk\.hl \{ z-index: 25 !important; \}/);
  assert.doesNotMatch(css, /url\(|@import|@font-face/, "no outside file");
});

// Wave 2 (audit-design-2, 2026-12-13): findings 3, 11, 12, 23 and 34.
const fakeMap = (z, layer) => {
  const cls = new Set(), on = {};
  const box = { classList: { toggle: (c, v) => (v ? cls.add(c) : cls.delete(c)), contains: (c) => cls.has(c) }, addEventListener() {}, getBoundingClientRect: () => ({ left: 0, top: 0, right: 390, bottom: 844 }) };
  const m = { z, layer, set: [], getContainer: () => box, getCanvasContainer: () => ({ querySelectorAll: () => [] }), getZoom: () => m.z, on: (e, f) => ((on[e] = on[e] || []).push(f)),
    fire: (e) => (on[e] || []).forEach((f) => f()), getLayer: (id) => (id === "svd-dots" ? m.layer : undefined),
    setLayerZoomRange: (id, a, b) => { m.layer.minzoom = a; m.layer.maxzoom = b; m.set.push("range"); }, setPaintProperty: (id, k) => m.set.push(k) };
  return { m, cls };
};

test("wave 2 (3): mm-far on the map container below zoom 7, mm-bead below 13, and the soft dots start at zoom 7", () => {
  const { m, cls } = fakeMap(3.2, { minzoom: 0, maxzoom: 9.6 });
  assert.equal(P.FAR_Z, 7);
  assert.equal(P.attach(m), true);
  assert.ok(cls.has("mm-far") && cls.has("mm-bead"));
  assert.equal(m.layer.minzoom, 7); assert.equal(m.layer.maxzoom, 9.6);
  assert.deepEqual(m.set.slice(), ["range", "circle-radius", "circle-opacity"]);
  m.z = 8; m.fire("zoom"); assert.ok(!cls.has("mm-far") && cls.has("mm-bead"));
  m.z = 14; m.fire("zoomend"); assert.ok(!cls.has("mm-far") && !cls.has("mm-bead"));
  assert.equal(P.farDots(m), false, "applied once; a style reload brings the layer back at its old range and it is applied again");
  m.layer = { minzoom: 0, maxzoom: 9.6 }; m.fire("styledata"); assert.equal(m.layer.minzoom, 7);
  const css = fs.readFileSync(path.join(SITE, "pins.css"), "utf8");
  assert.match(css, /\.mm-far \.mk-sh:not\(\.sel\):not\(\.hl\), \.mm-far \.mk-br:not\(\.sel\):not\(\.hl\)[^{]*\.mm-far \.mk-cl\.cl-nt\.k-s:not\(\.hl\)[^{]*\{ display: none; \}/);
  assert.doesNotMatch(css, /\.mm-far[^{]*(\.mk-ev|\.k-e|\.cl-ev)[^{]*\{ display: none/, "a pop-up always draws");
  // the zoom 7 to 9 shop bead: 6 px with a 19 px hit area each side, 44 px
  assert.match(css, /\.nz2 \.mk-cl\.cl-nt\.k-s:not\(:hover\):not\(:focus-visible\):not\(\.hl\) \{ width: 6px; height: 6px; opacity: \.6; \}/);
  assert.match(css, /\.nz2 \.mk-cl\.cl-nt\.k-s:not\(:hover\):not\(:focus-visible\):not\(\.hl\)::before \{ content: ""; position: absolute; inset: -19px; \}/);
});

test("wave 2 (11, 34): joined pop-ups leave the layout, the stronger carries the count and today's dot, fans slide only with motion, the card fades what it covers", () => {
  const css = fs.readFileSync(path.join(SITE, "pins.css"), "utf8"), js = fs.readFileSync(path.join(SITE, "pins.js"), "utf8");
  assert.match(css, /\.mk\.mm-tuck \{ display: none; \}/);
  assert.match(css, /\.mm-jn \{[^}]*min-width: 18px; height: 18px;/);
  assert.match(css, /\.mm-jtd \{[^}]*background: #D9667F;/, "the same pink as the city pin's today dot");
  assert.match(css, /\.mk\.mm-fan \{ translate: var\(--mm-fx, 0\) var\(--mm-fy, 0\); transition: translate \.24s var\(--out, ease\); \}/);
  assert.match(css, /html\.rm \.mk\.mm-fan \{ transition: none; \}/);
  assert.match(css, /\.mk\.under-card \{ opacity: \.35; pointer-events: none; transition: opacity \.18s ease; \}/);
  assert.equal(P.FAN_Z, 12);
  assert.match(js, /typeof root\.__matcha\.popRect === "function"/, "no-op without lane F's popRect");
  assert.doesNotMatch(js, /\son[a-z]+=/i, "no inline handler");
});

test("wave 2 (12): the class ticket keeps its drawn art under a picture, fitted whole on cream; a flat text card shows the art", () => {
  const html = P.popPin({ photo: "img/events/a.jpg", drawn: "<svg class=\"dc\"></svg>", ticket: true, pill: "Today" });
  assert.match(html, /<span class="pn-ph"><svg class="dc"><\/svg><img src="img\/events\/pins\/a\.webp"/);
  assert.doesNotMatch(P.popPin({ photo: "img/events/a.jpg", drawn: "<svg class=\"dc\"></svg>" }), /class="dc"/, "a plain pop-up keeps only its picture");
  const css = fs.readFileSync(path.join(SITE, "pins.css"), "utf8");
  assert.match(css, /\.pn-pu\.tk \.pn-ph > img \{[^}]*object-fit: contain; \}/);
  assert.match(css, /\.pn-pu\.tk \.pn-ph > img\.ld, \.pn-pu\.tk \.pn-ph > img:not\(\[data-pic\]\) \{ padding: 4px; background: var\(--panel\); \}/);
  assert.match(css, /\.pn-pu\.tk\.tk-flat \.pn-ph > img \{ display: none; \}/);
  assert.match(css, /\.pn-pu\.tk \.dc-thumb \.dc-ink \{ display: none; \}/, "never a letter on the ticket");
  const flat = new Uint8ClampedArray(16 * 16 * 4).map((_, i) => (i % 4 === 3 ? 255 : 236 + (i % 7)));
  assert.ok(P.flatShare(flat) >= P.TK_FLAT, "paper with grain is flat");
  let s = 3; const noisy = new Uint8ClampedArray(16 * 16 * 4).map((_, i) => (i % 4 === 3 ? 255 : (s = (s * 16807) % 2147483647) % 256));
  assert.ok(P.flatShare(noisy) < 0.2, "a photo is not");
});

test("wave 2 (23): the lit pin wears a 3 px mint ring over its lift, a drop-shadow ring on the ticket", () => {
  const css = fs.readFileSync(path.join(SITE, "pins.css"), "utf8");
  assert.match(css, /\.mk\.hl:not\(\.sel\) \.pn \{ outline: 3px solid color-mix\(in srgb, var\(--accent\) 55%, transparent\); outline-offset: 1px;/);
  assert.match(css, /\.mk\.hl:not\(\.sel\) \.pn-pu\.tk \{ outline: 0; filter: drop-shadow/);
});

test("wave 3 (11): a stack or neighbourhood face that falls back to the drawn art shows the cup, never the initial", () => {
  const css = fs.readFileSync(path.join(SITE, "pins.css"), "utf8");
  assert.match(css, /\.pn-stack \.pn-st \.dc-thumb \.dc-ink, \.pn-hood \.pn-av \.dc-thumb \.dc-ink \{ display: none; \}/);
  assert.match(css, /\.pn-stack \.pn-st \.dc-thumb, \.pn-hood \.pn-av \.dc-thumb \{ transform: scale\(1\.2\); transform-origin: 50% 85%; \}/);
  assert.match(css, /\.mk:hover \.pn-bob[^{]*\{ animation: pn-hop \.45s var\(--out\); \}/, "the pin's hover lift rides the house ease (17)");
});
