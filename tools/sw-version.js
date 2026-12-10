// npm run sw-version (also the first step of `npm run deploy`): stamp site/sw.js VERSION with a short hash of the shell files it
// precaches, so any change to the shell installs a new worker and drops the old cache. Prints the version; exits 0 when unchanged.
// Also writes sw.js VERSIONED, the files index.html links with ?v=<VERSION>: the worker precaches them under that address and
// answers them from its cache (the address changes with every shell change), so each is hashed here too.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const SITE = path.resolve("site");
const swPath = path.join(SITE, "sw.js");
const htmlPath = path.join(SITE, "index.html");
const LINK = /((?:src|href)=")(?!https?:|\/\/)([^"?#]+\.(?:js|css))(?:\?v=[^"#]*)?(")/g;

// the local scripts and stylesheets index.html links, as root paths ("/app.js"), in page order
function versionedOf(html) {
  const out = [];
  for (const m of html.matchAll(LINK)) { const u = "/" + m[2].replace(/^\.?\//, ""); if (!out.includes(u)) out.push(u); }
  return out;
}

let sw = fs.readFileSync(swPath, "utf8");
const list = /var SHELL = \[([\s\S]*?)\];/.exec(sw);
if (!list) { console.error("sw.js: SHELL list not found"); process.exit(1); }
if (!/var VERSIONED = \[[^\]]*\];/.test(sw)) { console.error("sw.js: VERSIONED list not found"); process.exit(1); }
const html = fs.readFileSync(htmlPath, "utf8");
const versioned = versionedOf(html);
sw = sw.replace(/var VERSIONED = \[[^\]]*\];/, `var VERSIONED = ${JSON.stringify(versioned).replace(/","/g, "\", \"")};`);
const shell = [...list[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]).filter((u) => u !== "/");
const files = [...shell, ...versioned.filter((u) => !shell.includes(u))];
const h = crypto.createHash("sha256");
for (const u of files) {
  const p = path.join(SITE, u);
  if (!fs.existsSync(p)) { console.error(`sw.js precaches a missing file: ${u}`); process.exit(1); }
  // index.html carries the previous run's ?v= stamps; hash it without them, or every run would mint a new version
  h.update(u).update(u === "/index.html" ? html.replace(/\?v=mm-[0-9a-f]+/g, "") : fs.readFileSync(p));
}
h.update(sw.replace(/var VERSION = "[^"]*";/, "")); // the worker's own code counts too
const version = "mm-" + h.digest("hex").slice(0, 10);
const before = fs.readFileSync(swPath, "utf8");
const next = sw.replace(/var VERSION = "[^"]*";/, `var VERSION = "${version}";`);
if (next !== before) fs.writeFileSync(swPath, next);

// index.html: every local script and stylesheet link carries ?v=<version>, so a browser that cached the old file under a
// day-long max-age still fetches the new one the moment the page changes, and the worker answers that address from its cache.
const stamped = html.replace(LINK, (m, a, file, b) => `${a}${file}?v=${version}${b}`);
if (stamped !== html) fs.writeFileSync(htmlPath, stamped);
console.log(`sw.js VERSION ${version}${next === before ? " (unchanged)" : ""}; ${versioned.length} versioned files; index.html links ${stamped === html ? "already" : "now"} stamped`);
