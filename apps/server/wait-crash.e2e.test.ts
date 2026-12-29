import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it } from "vite-plus/test";

import { removeTempDir } from "./testing/cleanup.ts";
import { launchRestartableServer } from "./testing/restartable-server.ts";

const POLL = { timeout: 45_000, interval: 200 };
const FOLLOW_UP = "Stretch along.";

const killsItselfOnceAfterSaving = (file: string, saved: string, killed: string) => `
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { basename } from "node:path";
const rename = fs.renameSync;
fs.renameSync = (from, to) => {
  rename(from, to);
  if (basename(String(to)) !== ${JSON.stringify(file)} || fs.existsSync(${JSON.stringify(killed)})) return;
  if (!new RegExp(${JSON.stringify(saved)}).test(fs.readFileSync(to, "utf8"))) return;
  fs.writeFileSync(${JSON.stringify(killed)}, "");
  process.kill(process.pid, "SIGKILL");
};
syncBuiltinESMExports();
`;

it.skipIf(process.platform === "win32").each([
  ["the reminder is taken off the list", "waits.json", String.raw`"waits": \[\]`],
  ["the follow-up is queued", "routines.json", String.raw`\[Wait finished: `],
])("a reminder's follow-up runs exactly once when the server is killed as soon as %s", async (_moment, file, saved) => {
  const folder = mkdtempSync(join(tmpdir(), "tako-wait-crash-"));
  const report = join(folder, "report.txt"), killed = join(folder, "killed"), hook = join(folder, "hook.mjs");
  writeFileSync(hook, killsItselfOnceAfterSaving(file, saved, killed));
  const server = await launchRestartableServer({ scripted: true, env: { NODE_OPTIONS: `--import=${pathToFileURL(hook).href}` } });
  const api = async (method: string, path: string, body?: unknown): Promise<any> => {
    const response = await fetch(`${server.url}/api/${path}`, { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const answer = await response.json();
    expect(response.ok, `${method} ${path}: ${JSON.stringify(answer)}`).toBe(true);
    return answer;
  };
  try {
    const { bot } = await api("POST", "bots", { name: "Dotterel" });
    writeFileSync(server.planPath, JSON.stringify({ [bot.id]: { script: [
      { key: "wait", match: ["Tell me when"], steps: [{ tool: "wait_until", arguments: { label: "the report", kind: "file_exists", path: report, follow_up: FOLLOW_UP } }], reply: "Done." },
      { key: "stretch", match: [FOLLOW_UP], steps: [], reply: "Stretching." },
    ] } }));
    await api("POST", `bots/${bot.id}/messages`, { text: "Tell me when the report is there." });
    await expect.poll(async () => (await api("GET", "waits")).waits.length, POLL).toBe(1);
    await expect.poll(async () => (await api("GET", "bots?messages=0")).bots.find((one: any) => one.id === bot.id).busy, POLL).toBeFalsy();

    writeFileSync(report, "done");
    await expect.poll(() => existsSync(killed), POLL).toBe(true);
    await server.stop();
    await server.start();

    const chat = async (): Promise<any[]> => (await api("GET", `threads/${bot.threadId}/messages?limit=100`)).messages;
    const answers = async () => (await chat()).filter(({ text }) => text === "Stretching.").length;
    await expect.poll(answers, POLL).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 12_000));
    expect(await answers()).toBe(1);
    expect((await chat()).filter(({ wait }) => wait)).toHaveLength(1);
    expect((await chat()).find(({ card }) => card?.waitRequest).card.waitRequest.settled).toBe("fired");
    expect((await api("GET", "waits")).waits).toEqual([]);
  } finally {
    await server.close();
    await removeTempDir(folder);
  }
}, 180_000);

it("a reminder's follow-up runs once there is room again when the disk is full as the reminder fires", async () => {
  const folder = mkdtempSync(join(tmpdir(), "tako-wait-full-"));
  const report = join(folder, "report.txt"), full = join(folder, "full"), refused = join(folder, "refused"), hook = join(folder, "hook.mjs");
  writeFileSync(full, "");
  writeFileSync(hook, `
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { basename } from "node:path";
const rename = fs.renameSync;
fs.renameSync = (from, to) => {
  if (basename(String(to)) === "routines.json" && fs.existsSync(${JSON.stringify(full)}) && fs.readFileSync(from, "utf8").includes("[Wait finished: ")) {
    fs.appendFileSync(${JSON.stringify(refused)}, "x");
    throw Object.assign(new Error("ENOSPC: no space left on device, rename"), { code: "ENOSPC" });
  }
  rename(from, to);
};
syncBuiltinESMExports();
`);
  const server = await launchRestartableServer({ scripted: true, env: { NODE_OPTIONS: `--import=${pathToFileURL(hook).href}` } });
  const api = async (method: string, path: string, body?: unknown): Promise<any> => {
    const response = await fetch(`${server.url}/api/${path}`, { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return response.json();
  };
  try {
    const { bot } = await api("POST", "bots", { name: "Dotterel" });
    writeFileSync(server.planPath, JSON.stringify({ [bot.id]: { script: [
      { key: "wait", match: ["Tell me when"], steps: [{ tool: "wait_until", arguments: { label: "the report", kind: "file_exists", path: report, follow_up: FOLLOW_UP } }], reply: "Done." },
      { key: "stretch", match: [FOLLOW_UP], steps: [], reply: "Stretching." },
    ] } }));
    await api("POST", `bots/${bot.id}/messages`, { text: "Tell me when the report is there." });
    await expect.poll(async () => (await api("GET", "waits")).waits.length, POLL).toBe(1);
    await expect.poll(async () => (await api("GET", "bots?messages=0")).bots.find((one: any) => one.id === bot.id).busy, POLL).toBeFalsy();
    writeFileSync(report, "done");
    await expect.poll(() => (existsSync(refused) ? readFileSync(refused, "utf8").length : 0), POLL).toBeGreaterThan(1);
    await removeTempDir(full);
    const chat = async (): Promise<any[]> => (await api("GET", `threads/${bot.threadId}/messages?limit=100`)).messages;
    await expect.poll(async () => (await chat()).filter(({ text }) => text === "Stretching.").length, POLL).toBe(1);
    expect((await chat()).filter(({ wait }) => wait)).toHaveLength(1);
    expect((await chat()).filter(({ tool }) => tool?.name === "notice: “the report” is late because the disk was full.")).toHaveLength(1);
  } finally {
    await server.close();
    await removeTempDir(folder);
  }
}, 180_000);

it("a follow-up cut off half-way goes on once, told what it had already done, and one that already sent something does not run again", async () => {
  const folder = mkdtempSync(join(tmpdir(), "tako-wait-cut-"));
  const server = await launchRestartableServer({ scripted: true });
  const api = async (method: string, path: string, body?: unknown): Promise<any> => {
    const response = await fetch(`${server.url}/api/${path}`, { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const answer = await response.json();
    expect(response.ok, `${method} ${path}: ${JSON.stringify(answer)}`).toBe(true);
    return answer;
  };
  const at = (name: string) => join(folder, name);
  const look = { tool: "list_bots", arguments: {} };
  const send = { tool: "send_report", internal: "/api/internal/tool-output", arguments: { text: "The report." } };
  try {
    const { bot: looker } = await api("POST", "bots", { name: "Dotterel" });
    const { bot: sender } = await api("POST", "bots", { name: "Knot" });
    const script = (name: string, step: unknown) => ({ script: [
      { key: "wait", match: ["Tell me when"], steps: [{ tool: "wait_until", arguments: { label: "the report", kind: "file_exists", path: at("report.txt"), follow_up: FOLLOW_UP } }], reply: "Done." },
      { key: "again", match: [FOLLOW_UP, "Tako restarted"], steps: [], reply: "Went on." },
      { key: "first", match: [FOLLOW_UP], streamTools: true, steps: [step], readyFile: at(`${name}-ready`), gateFile: at("never"), reply: "Never said." },
    ] });
    writeFileSync(server.planPath, JSON.stringify({ [looker.id]: script("looker", look), [sender.id]: script("sender", send) }));
    for (const bot of [looker, sender]) await api("POST", `bots/${bot.id}/messages`, { text: "Tell me when the report is there." });
    await expect.poll(async () => (await api("GET", "waits")).waits.length, POLL).toBe(2);
    writeFileSync(at("report.txt"), "done");
    for (const name of ["looker", "sender"]) await expect.poll(() => existsSync(at(`${name}-ready`)), POLL).toBe(true);
    await server.stop("SIGKILL");
    await server.start();

    const turns = (bot: any) => readFileSync(`${server.planPath}.evidence.jsonl`, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)).filter((turn) => turn.botId === bot.id && turn.planKey !== "wait");
    await expect.poll(() => turns(looker).map((turn) => turn.planKey), POLL).toContain("again");
    expect(JSON.stringify(turns(looker).find((turn) => turn.planKey === "again").prompt)).toMatch(/had already done this: 1\. .*list_bots.*Never repeat a step that changed something/);
    const runOf = async (bot: any) => (await api("GET", "routines")).runs.filter((run: any) => run.botId === bot.id);
    await expect.poll(() => runOf(looker), POLL).toMatchObject([{ status: "completed" }]);
    expect(await runOf(sender)).toMatchObject([{ status: "failed", failedFor: "restarted", error: expect.stringContaining("not resumed, so nothing is done twice") }]);
    expect(turns(sender).filter((turn) => turn.planKey === "again")).toEqual([]);
  } finally {
    await server.close();
    await removeTempDir(folder);
  }
}, 180_000);
