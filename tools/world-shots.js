// node tools/world-shots.js --out qa/world/2026-11-28 --urls /world/gb/london/,/?shop=brand:web-... [--sizes 390,1440] [--dark]
// Screenshots of world pages and of a shop card abroad over headless Chrome (CDP): site/ is served by tools/serve.js, motion is off.
// A path under /world/ is captured full page (the sticky phone button hidden); anything else (the app, ?shop=<id>) is captured as the viewport
// after the app has had time to open the card. Writes <out>/<name>-<width>[-dark].png.
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import net from "node:net"; import { spawn } from "node:child_process";
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const OUT = arg("--out", "qa/world"), URLS = arg("--urls", "/world/gb/london/").split(","), SIZES = arg("--sizes", "390,1440").split(",").map(Number), DARK = process.argv.includes("--dark");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chromeBin = process.env.CHROME_PATH || ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe"].find(fs.existsSync);
const port = await new Promise((r) => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => r(p)); }); });
const srv = spawn(process.execPath, ["tools/serve.js", "--port", String(port)], { stdio: ["ignore", "pipe", "inherit"] });
await new Promise((r) => srv.stdout.on("data", (d) => /Matcha Map at/.test(String(d)) && r()));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mm-w-"));
const ch = spawn(chromeBin, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${dir}`, "--no-first-run", "--hide-scrollbars", "--mute-audio", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const wsUrl = await new Promise((res) => { let b = ""; ch.stderr.on("data", (d) => { b += d; const m = b.match(/listening on (ws:\/\/\S+)/); if (m) res(m[1]); }); });
const ws = new WebSocket(wsUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const cb = new Map();
ws.onmessage = (m) => { const j = JSON.parse(m.data); if (j.id && cb.has(j.id)) { cb.get(j.id)(j); cb.delete(j.id); } };
const send = (method, params = {}, sessionId) => new Promise((res, rej) => { const i = ++id; cb.set(i, (j) => (j.error ? rej(new Error(j.error.message)) : res(j.result))); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
fs.mkdirSync(OUT, { recursive: true });
for (const u of URLS) for (const W of SIZES) {
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId: sid } = await send("Target.attachToTarget", { targetId, flatten: true });
  const s = (m, p) => send(m, p, sid);
  await s("Page.enable"); await s("Runtime.enable");
  const Hh = W < 500 ? 844 : 900;
  await s("Emulation.setDeviceMetricsOverride", { width: W, height: Hh, deviceScaleFactor: 1, mobile: W < 500 });
  await s("Page.addScriptToEvaluateOnNewDocument", { source: `try{localStorage.setItem("matchamap.theme","${DARK ? "dark" : "light"}")}catch(e){}` });
  await s("Page.navigate", { url: `http://localhost:${port}${u}${u.includes("?") ? "&" : "?"}motion=reduce` });
  const world = u.startsWith("/world/");
  await sleep(world ? 1500 : 6000);
  let shot;
  if (world) {
    await s("Runtime.evaluate", { expression: "document.head.insertAdjacentHTML('beforeend', '<style>.cv-sticky{display:none!important}</style>')" });
    const H = (await s("Runtime.evaluate", { expression: "document.documentElement.scrollHeight", returnByValue: true })).result.value;
    for (let y = 0; y < H; y += 600) { await s("Runtime.evaluate", { expression: `scrollTo(0,${y})` }); await sleep(120); }
    await s("Runtime.evaluate", { expression: "scrollTo(0,0)" }); await sleep(600);
    shot = await s("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width: W, height: H, scale: 1 } });
  } else shot = await s("Page.captureScreenshot", { format: "png" });
  const name = u.replace(/^\/(world\/)?/, "").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 60) || "home";
  const f = path.join(OUT, `${world ? "page-" : "card-"}${name}-${W}${DARK ? "-dark" : ""}.png`);
  fs.writeFileSync(f, Buffer.from(shot.data, "base64")); console.log(f);
  await send("Target.closeTarget", { targetId });
}
ws.close(); ch.kill(); srv.kill(); try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
