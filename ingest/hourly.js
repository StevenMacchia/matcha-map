// npm run hourly: the hourly task (tools/windows-task.ps1, "Matcha Map watch"): the watch, then the mentions reader, each its own child process
// with no model (MATCHA_NO_MODEL=1 and no model key, ingest/daily.js childEnv), so one crash never stops the other. The mentions step comes
// after the watch because both share the hourly Graph budget (.cache/ig-rate.json) and the watch's calls come first; a story's picture
// address works for the story's 24 hours, so an hour's wait loses nothing. Each step keeps its own locks (the daily run's lock makes both
// skip). Exit code 1 when a step failed.
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { childEnv } from "./daily.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// connected: the stories of the accounts that connected their Instagram (ingest/connected.js; off without INTAKE_URL, quietly).
export const STEPS = [["watch", ["ingest/watch.js"]], ["mentions", ["ingest/mentions.js"]], ["connected", ["ingest/connected.js"]]];

// The hourly task's children are not the daily run's: they must still skip while the daily run holds its lock.
export function hourlyEnv(env = process.env) {
  const out = childEnv(env);
  delete out.MATCHA_DAILY_CHILD;
  return out;
}

const run = (args) => new Promise((resolve) => {
  const child = spawn(process.execPath, args, { cwd: ROOT, env: hourlyEnv(), stdio: "inherit" });
  child.on("error", () => resolve(false));
  child.on("close", (code) => resolve(code === 0));
});

async function main() {
  let ok = true;
  for (const [name, args] of STEPS) {
    const t0 = Date.now();
    const r = await run(args);
    console.log(`hourly: ${name} ${r ? "ok" : "FAILED"} ${Math.round((Date.now() - t0) / 1000)}s`);
    ok &&= r;
  }
  process.exit(ok ? 0 : 1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
