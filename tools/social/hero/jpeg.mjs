// JPEG copies of rendered PNGs, made with the same headless Chrome the renderer uses (no image library in this checkout).
// toJpegs([{ png, out, quality }]) loads each PNG into a page at its own size and captures it as JPEG. kit.mjs uses it so the
// posting kit page (every image inlined, 16 MB artifact limit) carries a day of stories and posts; Instagram re-encodes
// what it is given, so the kit's JPEG at quality 88 loses nothing that reaches the feed. The PNGs in out/ stay the masters.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
import { chromePath, pngSize } from "../render.js";

export async function toJpegs(jobs, { chrome = chromePath(), timeoutMs = 180000 } = {}) {
  jobs = jobs.filter((j) => { // skip a JPEG that is newer than its PNG
    try { return !(fs.existsSync(j.out) && fs.statSync(j.out).mtimeMs >= fs.statSync(j.png).mtimeMs); } catch { return true; }
  });
  if (!jobs.length) return [];
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kitjpg-"));
  const proc = spawn(chrome, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--no-sandbox", "--force-device-scale-factor=1",
    "--remote-debugging-port=0", `--user-data-dir=${path.join(tmp, "u")}`, "--window-size=1080,1920", "about:blank"], { stdio: "ignore" });
  const kill = setTimeout(() => proc.kill(), timeoutMs);
  const done = [];
  try {
    const portFile = path.join(tmp, "u", "DevToolsActivePort");
    for (let i = 0; i < 150 && !fs.existsSync(portFile); i++) await new Promise((r) => setTimeout(r, 100));
    if (!fs.existsSync(portFile)) throw new Error(`Chrome did not start (${chrome}); set CHROME_PATH`);
    const port = fs.readFileSync(portFile, "utf8").split("\n")[0].trim();
    const tab = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json();
    const ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let n = 0; const waiting = new Map(); const listeners = [];
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && waiting.has(d.id)) { waiting.get(d.id)(d); waiting.delete(d.id); } else listeners.forEach((f) => f(d)); };
    const send = (method, params = {}) => new Promise((res) => { const id = ++n; waiting.set(id, res); ws.send(JSON.stringify({ id, method, params })); });
    await send("Page.enable");
    for (const j of jobs) {
      const buf = fs.readFileSync(j.png), { width: w, height: h } = pngSize(buf);
      await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false });
      const file = path.join(tmp, "p.html");
      fs.writeFileSync(file, `<!doctype html><meta charset="utf-8"><style>html,body{margin:0}img{display:block;width:${w}px;height:${h}px}</style><img src="data:image/png;base64,${buf.toString("base64")}">`);
      const loaded = new Promise((res) => { const f = (d) => { if (d.method === "Page.loadEventFired") { listeners.splice(listeners.indexOf(f), 1); res(); } }; listeners.push(f); });
      await send("Page.navigate", { url: pathToFileURL(file).href });
      await Promise.race([loaded, new Promise((r) => setTimeout(r, 15000))]);
      await new Promise((r) => setTimeout(r, 150));
      const shot = await send("Page.captureScreenshot", { format: "jpeg", quality: j.quality || 88, clip: { x: 0, y: 0, width: w, height: h, scale: 1 } });
      if (shot.result && shot.result.data) { fs.mkdirSync(path.dirname(j.out), { recursive: true }); fs.writeFileSync(j.out, Buffer.from(shot.result.data, "base64")); done.push(j.out); }
    }
    ws.close();
  } finally {
    clearTimeout(kill); proc.kill();
    await new Promise((r) => setTimeout(r, 300));
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* Chrome may still hold the profile */ }
  }
  return done;
}
