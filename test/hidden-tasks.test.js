// The scheduled tasks must never open a window (Macc, 2026-11-30 and again 2026-12-29 after re-registering undid the first fix).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

test("windows-task.ps1 registers every task through the hidden launcher", () => {
  const ps = fs.readFileSync(new URL("../tools/windows-task.ps1", import.meta.url), "utf8");
  const executes = [...ps.matchAll(/New-ScheduledTaskAction\s+-Execute\s+"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(executes.length > 0);
  for (const e of executes) assert.match(e, /wscript\.exe$/);
  assert.match(ps, /run-task-hidden\.vbs/);
  const vbs = fs.readFileSync(new URL("../tools/run-task-hidden.vbs", import.meta.url), "utf8");
  assert.match(vbs, /shell\.Run\(cmd, 0, True\)/); // 0 = hidden
});
