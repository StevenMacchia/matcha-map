import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { campaignCli, parseCsv, toCsv, markRow, markRoster, report, normStatus, CAMPAIGN_COLS, STATUSES } from "../tools/outreach.js";

const NOW = new Date("2026-12-06T03:00:00Z"); // 22:00 on Dec 5 in New York
const row = (o) => Object.fromEntries(CAMPAIGN_COLS.map((c) => [c, o[c] ?? ""]));
const ROWS = [
  row({ order: 1, handle: "saikomatchahouse", name: "Saikō, Matcha \"House\"", metro: "triangle", email: "contact@saikomatchahouse.com", contact: "email", status: "to send" }),
  row({ order: 2, handle: "amatosweetlover", name: "amatō", metro: "triangle", contact: "Instagram DM only", status: "to send" }),
  row({ order: 3, handle: "alpha", name: "Alpha", metro: "new-york", form: "https://alpha.example/contact", contact: "form", status: "sent" }),
  row({ order: 4, handle: "beta", name: "Beta", metro: "new-york", contact: "not looked up yet", status: "to send" }),
];
const ROSTER = { note: "x", updated: "2026-12-05T00:00:00Z", counts: {}, accounts: [
  { handle: "saikomatchahouse", name: "saikomatchahouse", notes: "" },
  { handle: "amatosweetlover", name: "amatō", notes: "sweep 2026-12-04: seen at a market" },
  { handle: "mazaykamatcha", name: "Mazay Ka Matcha", notes: "", merged_keys: ["mazay-ka-matcha"] },
] };

function tmp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "outreach-"));
  fs.mkdirSync(path.join(dir, "data/outreach"), { recursive: true });
  fs.writeFileSync(path.join(dir, "data/outreach/brands-2026-12.csv"), toCsv(ROWS, CAMPAIGN_COLS));
  fs.writeFileSync(path.join(dir, "data/roster.json"), JSON.stringify(ROSTER, null, 1) + "\n");
  return dir;
}
const quiet = () => { const out = []; return { out, log: (s) => out.push(s), err: (s) => out.push(s) }; };

test("csv round trip keeps quotes, commas and accents", () => {
  const { cols, rows } = parseCsv(toCsv(ROWS, CAMPAIGN_COLS));
  assert.deepEqual(cols, CAMPAIGN_COLS);
  assert.equal(rows.length, 4);
  assert.equal(rows[0].name, 'Saikō, Matcha "House"');
  assert.equal(rows[1].name, "amatō");
});

test("statuses: the five, case and dashes forgiven, anything else refused", () => {
  assert.deepEqual(STATUSES, ["to send", "sent", "replied", "switched", "tagging"]);
  assert.equal(normStatus("Tagging"), "tagging");
  assert.equal(normStatus("to-send"), "to send");
  assert.equal(normStatus("done"), null);
});

test("markRow sets status and day, by handle with or without @; markRoster appends one note, also through a merged key", () => {
  const rows = ROWS.map((r) => ({ ...r }));
  assert.equal(markRow(rows, "@SaikoMatchaHouse", "sent", { on: "2026-12-05" }).status, "sent");
  assert.equal(rows[0].status_on, "2026-12-05");
  assert.equal(markRow(rows, "nobody", "sent", { on: "2026-12-05" }), null);
  const roster = structuredClone(ROSTER);
  markRoster(roster, "amatosweetlover", "replied", { on: "2026-12-05", note: "will tag us" });
  markRoster(roster, "amatosweetlover", "replied", { on: "2026-12-05", note: "will tag us" });
  assert.equal(roster.accounts[1].notes, "sweep 2026-12-04: seen at a market | outreach 2026-12-05: replied (will tag us)");
  assert.equal(markRoster(roster, "mazay-ka-matcha", "sent", { on: "2026-12-05" }).handle, "mazaykamatcha");
  assert.equal(markRoster(roster, "nobody", "sent", { on: "2026-12-05" }), null);
});

test("--mark writes the CSV and the roster note with the Eastern day", () => {
  const dir = tmp(); const q = quiet();
  assert.equal(campaignCli(["--mark", "saikomatchahouse", "sent"], { root: dir, now: NOW, ...q }), 0);
  const { rows } = parseCsv(fs.readFileSync(path.join(dir, "data/outreach/brands-2026-12.csv"), "utf8"));
  assert.equal(rows[0].status, "sent");
  assert.equal(rows[0].status_on, "2026-12-05");
  assert.equal(rows[1].status, "to send"); // nothing else moved
  assert.equal(rows[0].name, 'Saikō, Matcha "House"');
  const roster = JSON.parse(fs.readFileSync(path.join(dir, "data/roster.json"), "utf8"));
  assert.equal(roster.accounts[0].notes, "outreach 2026-12-05: sent");
  assert.equal(roster.updated, NOW.toISOString());
  assert.match(q.out[0], /saikomatchahouse is now "sent"/);
  // two-word status and a note
  assert.equal(campaignCli(["--mark", "amatosweetlover", "to", "send", "--note", "wrong account, retry"], { root: dir, now: NOW, ...quiet() }), 0);
  const again = parseCsv(fs.readFileSync(path.join(dir, "data/outreach/brands-2026-12.csv"), "utf8")).rows;
  assert.equal(again[1].note, "2026-12-05: wrong account, retry");
});

test("--mark refuses a bad status, an unknown handle and a running daily run, and writes nothing", () => {
  const dir = tmp();
  const before = fs.readFileSync(path.join(dir, "data/outreach/brands-2026-12.csv"), "utf8");
  assert.equal(campaignCli(["--mark", "saikomatchahouse", "done"], { root: dir, now: NOW, ...quiet() }), 2);
  assert.equal(campaignCli(["--mark", "nobody", "sent"], { root: dir, now: NOW, ...quiet() }), 1);
  fs.mkdirSync(path.join(dir, ".cache"));
  fs.writeFileSync(path.join(dir, ".cache/daily.lock"), JSON.stringify({ pid: 1, started: new Date().toISOString() }));
  assert.equal(campaignCli(["--mark", "saikomatchahouse", "sent"], { root: dir, now: NOW, ...quiet() }), 3);
  assert.equal(fs.readFileSync(path.join(dir, "data/outreach/brands-2026-12.csv"), "utf8"), before);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "data/roster.json"), "utf8")).accounts[0].notes, "");
});

test("--report counts by metro in list order, by status and by contact", () => {
  const text = report(ROWS);
  const lines = text.split("\n");
  assert.equal(lines[0], "outreach 2026-12: 4 accounts");
  const cells = (name) => lines.find((l) => l.startsWith(name + " ")).trim().split(/\s{2,}/);
  const head = lines[1].trim().split(/\s{2,}/);
  const at = (name, col) => cells(name)[head.indexOf(col)];
  assert.ok(lines.findIndex((l) => l.startsWith("triangle")) < lines.findIndex((l) => l.startsWith("new-york")));
  assert.equal(at("triangle", "total"), "2");
  assert.equal(at("triangle", "email"), "1");
  assert.equal(at("triangle", "dm only"), "1");
  assert.equal(at("new-york", "sent"), "1");
  assert.equal(at("new-york", "not looked up"), "1");
  assert.equal(at("all", "to send"), "3");
  const dir = tmp(); const q = quiet();
  assert.equal(campaignCli(["--report"], { root: dir, ...q }), 0);
  assert.equal(q.out[0], text);
});
