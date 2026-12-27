import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { expect, it, onTestFinished } from "vite-plus/test";

import type { OptionCardData } from "../../../packages/shared/wire.ts";
import { WORK_KINDS } from "../open-card-rows.ts";
import { RUN_MARKER } from "../run-health.ts";
import { removeTempDir } from "./cleanup.ts";

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));
const ROOT = path("../../..");
const DELETE_CARD: OptionCardData = { requestId: "r1", requestType: "permission", tool: "delete_bot", title: "Delete a bot", subtitle: "bot: Patch", options: ["Allow", "Deny"] };

const SERVER = `require("node:fs").writeFileSync(require("node:path").join(process.env.TAKO_DATA_DIR, ${JSON.stringify(RUN_MARKER)}), JSON.stringify({ pid: process.pid })); setTimeout(() => {}, 60_000)`;

function serverFolder(folder: string, name: string, card: OptionCardData, openedAt: number): string {
  const dataDir = join(folder, name);
  mkdirSync(dataDir);
  const database = new DatabaseSync(join(dataDir, "messages.db"));
  database.exec(`CREATE TABLE messages (thread_id TEXT, id TEXT, at INTEGER, kind TEXT, json TEXT); CREATE INDEX messages_work_at ON messages(kind, at) WHERE ${WORK_KINDS}`);
  database.prepare("INSERT INTO messages VALUES ('t1', 'm1', ?, 'options', ?)").run(openedAt, JSON.stringify({ card }));
  database.close();
  writeFileSync(join(dataDir, "bots.json"), JSON.stringify([{ name: "Chief", threadId: "t0" }, { name: "Mira", threadId: "t1" }]));
  return dataDir;
}

it("stops a test at an ask card nobody answers and names the card, and lets a test wait on when its card is meant to stay, waits for a bot or was open before the test, or when other tests run beside it", async () => {
  const folder = mkdtempSync(join(tmpdir(), "tako-unanswered-card-"));
  onTestFinished(() => removeTempDir(folder));
  const fixture = (name: string, waitsMs: number, { first = "", it = "it", card = DELETE_CARD, openedAt = Date.now() + 60_000 } = {}) => writeFileSync(join(folder, `${name}.test.mjs`), `
import { spawn } from "node:child_process";
import { leaveCardsOpen } from ${JSON.stringify(path("leave-cards-open.ts"))};
${it}(${JSON.stringify(name)}, async () => {
  ${first}
  const server = spawn(process.execPath, ["-e", ${JSON.stringify(SERVER)}], { env: { TAKO_DATA_DIR: ${JSON.stringify(serverFolder(folder, name, card, openedAt))} } });
  onTestFinished(() => { server.kill(); });
  await new Promise((resolve) => setTimeout(resolve, ${waitsMs}));
}, 50_000);
`);
  fixture("waits for its bot", 40_000);
  fixture("keeps its card", 13_000, { first: "leaveCardsOpen();" });
  fixture("has a bot to answer it", 13_000, { card: { ...DELETE_CARD, requestType: "question", decider: "Chief" } });
  fixture("began after the card", 13_000, { openedAt: 1 });
  fixture("has tests beside it", 13_000, { it: "it.concurrent" });
  const report = join(folder, "report.json"), config = join(folder, "vitest.config.mjs");
  writeFileSync(config, `export default { test: { globals: true, include: ["*.test.mjs"], maxWorkers: 5, runner: ${JSON.stringify(path("../../../scripts/testing/ci-retry-runner.ts"))} } };\n`);
  await new Promise<void>((resolve) => {
    execFile(process.execPath, [join(ROOT, "node_modules/vite-plus/bin/vp"), "test", "run", "--root", folder, "--config", config, "--reporter=json", `--outputFile=${report}`], { cwd: ROOT }, () => resolve());
  });
  const files: Array<{ assertionResults: Array<{ title: string; status: string; duration: number; failureMessages: string[] }> }> = JSON.parse(readFileSync(report, "utf8")).testResults;
  const tests = files.flatMap(({ assertionResults }) => assertionResults), stopped = tests.find(({ title }) => title === "waits for its bot")!;
  expect(Object.fromEntries(tests.map(({ title, status }) => [title, status]))).toEqual({ "waits for its bot": "failed", "keeps its card": "passed", "has a bot to answer it": "passed", "began after the card": "passed", "has tests beside it": "passed" });
  expect(stopped.failureMessages[0]).toContain('"Delete a bot"\nbot: Patch\nIt stands in a chat of Mira (t1).');
  expect(stopped.duration).toBeLessThan(25_000);
}, 90_000);
