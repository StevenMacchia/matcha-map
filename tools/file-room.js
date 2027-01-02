// npm run file-room: how many files a publish of site/ uploads, against Cloudflare Pages' limit of 20,000 files per site on the free
// plan (https://developers.cloudflare.com/pages/platform/limits/). Over the limit, wrangler refuses the whole publish.
// The daily run prints the same line in docs/DAILY.md and records a failed step (a GitHub issue) once fewer than WARN_ROOM files are
// left. `npm run deploy` runs it first: it only stops the deploy when the site is over the limit, which wrangler would refuse anyway.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const FILE_LIMIT = 20000;
export const WARN_ROOM = 2000;
export const PACE_DAYS = 7;
// what wrangler leaves out of an upload: these at the top of site/, and the last three at any depth
const TOP = new Set(["_worker.js", "_redirects", "_headers", "_routes.json", "functions", ".wrangler"]);
const ANY = new Set([".DS_Store", "node_modules", ".git"]);
export const uploaded = (rel) => { const p = rel.split("/"); return !TOP.has(p[0]) && !p.some((x) => ANY.has(x)); };

export function countFiles(site) {
  let n = 0;
  const walk = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (!uploaded(r)) continue;
      if (e.isDirectory()) walk(path.join(dir, e.name), r); else if (e.isFile()) n++;
    }
  };
  if (fs.existsSync(site)) walk(site, "");
  return n;
}

// Files in site/ as committed PACE_DAYS ago, or null when git cannot say (a shallow clone, a test tree).
export function countThen(root, days = PACE_DAYS) {
  try {
    const git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] });
    const rev = git("rev-list", "-1", `--before=${days} days ago`, "HEAD").trim();
    if (!rev) return null;
    return git("ls-tree", "-r", "-z", "--name-only", rev, "site/").split("\0").filter((f) => f && uploaded(f.slice(5))).length;
  } catch { return null; }
}

export function roomText({ now, then = null, days = PACE_DAYS, limit = FILE_LIMIT }) {
  const f = (n) => n.toLocaleString("en-US"), left = limit - now;
  const perDay = then == null ? 0 : (now - then) / days;
  const pace = perDay > 0 && left > 0 ? `, about ${f(Math.floor(left / perDay))} days at the last ${days} days' pace of ${f(Math.round(perDay))} a day` : "";
  return left < 0 ? `${f(now)} of ${f(limit)} allowed, ${f(-left)} over: the publish will be refused` : `${f(now)} of ${f(limit)} allowed, ${f(left)} left${pace}`;
}

export function fileRoom(root = ROOT) {
  const now = countFiles(path.join(root, "site")), left = FILE_LIMIT - now;
  return { now, left, low: left < WARN_ROOM, over: left < 0, text: roomText({ now, then: countThen(root) }) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = fileRoom();
  console.log(`site files: ${r.low ? "LOW, " : ""}${r.text}`);
  process.exit(r.over ? 1 : 0);
}
