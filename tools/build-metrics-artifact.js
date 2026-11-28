// node tools/build-metrics-artifact.js -> docs/metrics-dashboard.html: a self-contained copy of site/m/ (css and js inlined) with
// the numbers this branch can produce today: map size and the daily run from site/data, a sample day for visits and taps.
// RSVP rows live only in the production KV, so the RSVP cards are the sample too. Not served by the site.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { rollup, summarize, lastDays, hourlySeries, rowsInLast, FEATURES } from "../functions/_lib/metrics.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const slim = JSON.parse(read("site/data/events-slim.json")), shops = JSON.parse(read("site/data/shops.json")), run = JSON.parse(read("site/data/daily-status.json"));
const today = new Date().toISOString().slice(0, 10), names = {}, evs = slim.events;
for (const e of evs) names["e:" + e.id] = `${e.brand || e.title}${e.city ? ", " + e.city : ""}${e.state ? " " + e.state : ""}`;
const pick = evs.filter((e) => e.status !== "past").slice(0, 6);

// one made-up day: 112 people, 38 bots
const pageRows = [], featRows = [];
const states = ["CA", "NY", "TX", "WA", "IL", "FL", "NC", "MA", "GA", "OR", "CO", "NJ"], groups = ["home", "city", "city", "event", "brand", "weekend", "state", "other"], refs = ["direct", "direct", "google.com", "instagram.com", "(this site)", "l.instagram.com", "bing.com"];
for (let i = 0; i < 150; i++) {
  const bot = i >= 112, g = groups[i % groups.length];
  pageRows.push({ metadata: { c: bot ? "b" : "h", s: i % 6 === 0 ? ["GB", "CA", "NL", "SG"][i % 4] : states[(i * 7) % states.length], n: i % 6 === 0 ? ["GB", "CA", "NL", "SG"][i % 4] : "US", v: i % 5 ? "mobile" : "desktop", g, p: g === "home" ? "/" : `/${g}/example-${i % 9}/`, r: refs[i % refs.length], u: i < 100 || (bot && i < 125) ? 1 : 0 } });
}
FEATURES.forEach((k, i) => { for (let n = 0; n < Math.max(2, 60 - i * 4); n++) featRows.push({ metadata: { k, v: "", c: "h" } }); });
pick.forEach((e, i) => { for (let n = 0; n < 14 - i * 2; n++) featRows.push({ metadata: { k: "card_open", v: "e:" + e.id, c: "h" } }); });
const daily = rollup(pageRows, featRows), empty = rollup([], []);
const perDay = lastDays(30, today).map((day) => ({ day, counts: day === today ? daily : empty }));
const rsvpRows = pick.flatMap((e, i) => Array.from({ length: 6 - i }, () => ({ event: e.id, at: today + "T12:00:00Z" })));

// sample hours: counting began 14 hours ago, so the 10 hours before that show as "no data"; busy at lunch and in the evening. The 24 hours window is
// counted from these rows with the same code the endpoint uses.
const now = new Date(), hp = [], hf = [], HR = 3600e3, HOURS = 14;
for (let k = 0; k < HOURS; k++) {
  const t = new Date(Math.floor(now.getTime() / HR) * HR - k * HR), day = t.toISOString().slice(0, 10), lh = (t.getUTCHours() + 24 - 5) % 24, n = Math.round(3 + 9 * Math.exp(-((lh - 12.5) ** 2) / 8) + 12 * Math.exp(-((lh - 20) ** 2) / 6));
  for (let i = 0; i < n; i++) { const j = k * 31 + i, g = groups[j % groups.length], foreign = j % 6 === 0, c = ["GB", "CA", "NL", "SG"][j % 4]; hp.push({ name: "mp:" + day + ":x", metadata: { c: "h", s: foreign ? c : states[(j * 7) % states.length], n: foreign ? c : "US", v: j % 5 ? "mobile" : "desktop", g, p: g === "home" ? "/" : "/" + g + "/example-" + (j % 9) + "/", r: refs[j % refs.length], u: i % 3 === 0 ? 1 : 0, h: t.getUTCHours() } }); }
  for (let i = 0; i < (k % 4) + 1; i++) hp.push({ name: "mp:" + day + ":x", metadata: { c: "b", s: "US", n: "US", v: "desktop", g: "home", p: "/", r: "direct", u: i === 0 && k % 3 === 0 ? 1 : 0, h: t.getUTCHours() } });
  for (let i = 0; i < n * 2; i++) { const kk = FEATURES[(k + i) % 8]; hf.push({ name: "mf:" + day + ":x", metadata: { k: kk, v: kk === "card_open" ? "e:" + pick[i % pick.length].id : "", c: "h", h: t.getUTCHours() } }); }
}
const last24 = { counts: rollup(rowsInLast(hp, now, 24), rowsInLast(hf, now, 24)), since: new Date(Math.floor(now.getTime() / HR) * HR - 23 * HR).toISOString() };
const data = summarize(perDay, { names, rsvp: { rows: rsvpRows }, last24 });
data.map = { shops: shops.shops.length, events: evs.length, upcoming: evs.filter((e) => Date.parse(e.end || e.start) >= Date.now()).length };
data.run = run;
data.hourly = hourlySeries(hp, hf, now, 24); data.sample = true; data.sampleRsvp = true;

const html = read("site/m/index.html")
  .replace(/<link rel="stylesheet" href="\/m\/m\.css[^"]*">/, () => `<style>${read("site/m/m.css").replace(/@font-face[^\n]*\n/g, "")}</style>`)
  .replace(/<meta http-equiv="Content-Security-Policy"[^>]*>\n/, "")
  .replace(/<script src="\/m\/m\.js[^"]*"><\/script>/, () => `<script>window.MM_STATIC = true;</script>\n<script>${read("site/m/m.js")}</script>\n<script>MMDash.show(${JSON.stringify(data)});</script>`)
  .replace(/<form id="gate"[\s\S]*?<\/form>/, '<form id="gate" hidden></form>');
fs.writeFileSync(path.join(root, "docs", "metrics-dashboard.html"), html);
console.log("docs/metrics-dashboard.html", html.length, "bytes; map", JSON.stringify(data.map));
