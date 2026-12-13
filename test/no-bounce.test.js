// Only Mattie bounces (design wave 3, finding 17). --spring (cubic-bezier(.34, 1.56, .64, 1)) overshoots, and on pins, sheets,
// toasts and counts it read as a toy. Every var(--spring) in the site's CSS must be on a Mattie selector named below; a new use
// anywhere else fails here. Move it to var(--out) (the house ease) instead. Scans every CSS file under site/ except vendor/
// and the generated static.css / static-cards.css (built from style.css). An entry that no longer exists also fails, so the
// list stays exact.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const SITE = new URL("../site/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

// Mattie's own moments: file (relative to site/) -> selectors.
const MATTIE = {
  "style.css": [
    ".play .intro-mattie",            // the opening: Mattie rises
    ".pop-mattie",                    // Mattie turns beside the open card
    ".card-open .sheet-peek .ch",     // Mattie leans over the card sheet's edge
    ".sheet.in .sheet-peek",          // Mattie peeks in over the sheet (the sheet itself slides on --out)
    ".mc-m",                          // "I'm going": Mattie hops off the button
    ".mm-peek",                       // the tiny Mattie over the sheet handle
    ".mm-alnudge:not(.out) .an-m svg",// Mattie pointing in the alerts nudge (the nudge itself slides on --out)
    ".pwa-nice .pwa-face",            // happy Mattie in the install bar (the bar slides on --out)
    ".hop.walk.off .hop-y",           // Mattie hops off the map's edge after a flight
  ],
  "shell.css": ["html.opening.open-go .mark-btn .mark"], // the header Mattie hops once
  "motion.css": [".play .intro-mattie", ".ch.point-in"],  // the opening rise; Mattie points at a chip
  "add/add.css": [".fm-done svg"],                        // "Mattie is on it" after a submission
};
// Not Mattie, owned by another lane, still to move to --out. Remove the entry when it moves (the stale check enforces it).
const PENDING = {
  "pins.css": [ // wave 3 #17, the integration pass: the pin hover (pins.css loads last, so this one is what runs)
    ".mk:hover .pn-bob, .mk:focus-visible .pn-bob, .mk:active .pn-bob, .pn-busy .mk:hover .pn-bob, .pn-busy .mk:active .pn-bob, " +
    ".mk-ev.today:not(.past):hover .pn-bob, .mk-ev.today:not(.past):focus-visible .pn-bob, .mk-ev.today:not(.past):active .pn-bob",
  ],
};

function cssFiles(dir, rel = "") {
  const out = [];
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    const r = rel ? `${rel}/${d.name}` : d.name;
    if (d.isDirectory()) { if (d.name !== "vendor" && d.name !== "node_modules") out.push(...cssFiles(path.join(dir, d.name), r)); }
    else if (d.name.endsWith(".css") && r !== "static.css" && r !== "static-cards.css") out.push(r);
  }
  return out;
}
function springSelectors(css) {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, (c) => " ".repeat(c.length));
  const found = [];
  for (let i = src.indexOf("var(--spring)"); i >= 0; i = src.indexOf("var(--spring)", i + 1)) {
    const open = src.lastIndexOf("{", i);
    const start = Math.max(src.lastIndexOf("}", open), src.lastIndexOf("{", open - 1), src.lastIndexOf(";", open)) + 1;
    found.push(src.slice(start, open).replace(/\s+/g, " ").trim());
  }
  return found;
}

const files = cssFiles(SITE);
const uses = Object.fromEntries(files.map((f) => [f, springSelectors(fs.readFileSync(path.join(SITE, f), "utf8"))]));

test("wave 3 #17: var(--spring) only on Mattie's selectors", () => {
  assert.ok(files.includes("style.css") && files.includes("pins.css") && files.includes("cards.css"), "the scan sees the site's CSS");
  const bad = [];
  for (const [f, sels] of Object.entries(uses)) {
    const ok = new Set([...(MATTIE[f] || []), ...(PENDING[f] || [])]);
    for (const s of sels) if (!ok.has(s)) bad.push(`${f}: ${s}`);
  }
  assert.deepEqual(bad, [], "only Mattie bounces: use var(--out) here (or, if it really is Mattie, name the selector in MATTIE)");
});

test("wave 3 #17: the allowlist is exact (no entry for a rule that is gone)", () => {
  const stale = [];
  for (const list of [MATTIE, PENDING]) for (const [f, sels] of Object.entries(list)) for (const s of sels) if (!(uses[f] || []).includes(s)) stale.push(`${f}: ${s}`);
  assert.deepEqual(stale, [], "remove these entries");
});

test("wave 3 #17: the sheet, toasts and pin hover ride --out; the sheet stays at 0.32 s", () => {
  const style = fs.readFileSync(path.join(SITE, "style.css"), "utf8");
  assert.match(style, /--out: cubic-bezier\(\.2, \.8, \.2, 1\)/, "style.css carries the house ease for pages without motion.css");
  assert.match(style, /\.sheet\.in \{ animation: sheet-in \.32s var\(--out\) both; \}/);
  assert.match(style, /@keyframes pn-hop \{ 45% \{ transform: translateY\(-4px\); \} \}/, "a 4 px lift, no scale");
});
