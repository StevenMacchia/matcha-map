// node qa/mocks/city-2026-12/shoot.mjs [--sizes 390,1440] [--only a-editorial] [--live]
// Full-page screenshots of the three city-page mocks (and, with --live, of https://matchamap.app/city/nc/raleigh/ as it is today).
// Same method as tools/city-shots.js (headless Chrome over CDP, motion off, scrolled once so lazy images load), but it serves this
// mocks folder instead of site/, so nothing under site/ is touched. Also reports any horizontal overflow at each width.
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import http from "node:http"; import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const SIZES = arg("--sizes", "390,1440").split(",").map(Number), ONLY = arg("--only"), LIVE = process.argv.includes("--live");
const DIRS = ["a-editorial", "b-today", "c-map"].filter((d) => !ONLY || ONLY.split(",").includes(d));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".woff2": "font/woff2" };
const srv = await new Promise((res) => { const s = http.createServer((q, r) => {
  let p = decodeURIComponent(new URL(q.url, "http://x").pathname); if (p.endsWith("/")) p += "index.html";
  const f = path.join(HERE, p); if (!f.startsWith(HERE) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(r);
}).listen(0, "127.0.0.1", () => res(s)); });
const base = `http://127.0.0.1:${srv.address().port}`;
const chromeBin = process.env.CHROME_PATH || ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe"].find(fs.existsSync);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mm-mock-"));
const ch = spawn(chromeBin, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${dir}`, "--no-first-run", "--hide-scrollbars", "--mute-audio", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const wsUrl = await new Promise((res) => { let b = ""; ch.stderr.on("data", (d) => { b += d; const m = b.match(/listening on (ws:\/\/\S+)/); if (m) res(m[1]); }); });
const ws = new WebSocket(wsUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const cb = new Map();
ws.onmessage = (m) => { const j = JSON.parse(m.data); if (j.id && cb.has(j.id)) { cb.get(j.id)(j); cb.delete(j.id); } };
const send = (method, params = {}, sessionId) => new Promise((res, rej) => { const i = ++id; cb.set(i, (j) => (j.error ? rej(new Error(j.error.message)) : res(j.result))); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
const jobs = [...DIRS.map((d) => [d, `${base}/${d}/`]), ...(LIVE ? [["today-live", "https://matchamap.app/city/nc/raleigh/"]] : [])];
fs.mkdirSync(path.join(HERE, "shots"), { recursive: true });
for (const [name, url] of jobs) for (const W of SIZES) {
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId: sid } = await send("Target.attachToTarget", { targetId, flatten: true });
  const s = (m, p) => send(m, p, sid);
  await s("Page.enable"); await s("Runtime.enable");
  await s("Emulation.setDeviceMetricsOverride", { width: W, height: 900, deviceScaleFactor: 1, mobile: W < 500 });
  await s("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }, { name: "prefers-color-scheme", value: "light" }] });
  await s("Page.addScriptToEvaluateOnNewDocument", { source: `try{localStorage.setItem("matchamap.theme","light")}catch(e){}` });
  await s("Page.navigate", { url }); await sleep(LIVE && name === "today-live" ? 3500 : 1500);
  await s("Runtime.evaluate", { expression: "document.head.insertAdjacentHTML('beforeend', '<style>.cv-sticky{display:none!important}</style>')" });
  const H = (await s("Runtime.evaluate", { expression: "document.documentElement.scrollHeight", returnByValue: true })).result.value;
  for (let y = 0; y < H; y += 600) { await s("Runtime.evaluate", { expression: `scrollTo(0,${y})` }); await sleep(100); }
  await s("Runtime.evaluate", { expression: "scrollTo(0,0)" }); await sleep(500);
  const ov = (await s("Runtime.evaluate", { returnByValue: true, expression: `(() => { const W = document.documentElement.clientWidth; const bad = [...document.querySelectorAll("body *")].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.right > W + 0.5 || r.left < -0.5) && getComputedStyle(e).position !== "fixed"; }).slice(0, 5).map((e) => e.tagName + "." + e.className); return { sw: document.documentElement.scrollWidth, W, bad }; })()` })).result.value;
  const { data } = await s("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width: W, height: H, scale: 1 } });
  const f = path.join(HERE, "shots", `${name}-${W}.png`);
  fs.writeFileSync(f, Buffer.from(data, "base64"));
  console.log(f, `${W}x${H}`, ov.sw > ov.W ? `HORIZONTAL SCROLL ${ov.sw}>${ov.W} ${ov.bad.join(" ")}` : "no horizontal scroll", ov.bad.length ? "overhang: " + ov.bad.join(" ") : "");
  await send("Target.closeTarget", { targetId });
}
ws.close(); ch.kill(); srv.close(); try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
process.exit(0);
