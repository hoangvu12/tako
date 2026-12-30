import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";

import { launchVerificationServer, runControlTako } from "../../scripts/control-tako.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { MOVED_CLOCK, movedClock } from "./testing/moved-clock.ts";

const MINUTE = 60_000;

async function fixture(name: string, env: Record<string, string>) {
  const folder = mkdtempSync(join(tmpdir(), `tako-polling-${name}-`));
  const server = await launchVerificationServer({ FAKE_CLAUDE_REPLY_STATE: join(folder, "replies"), ...MOVED_CLOCK, ...env });
  const evidence: unknown[] = [];
  const api = async (method: string, path: string, body?: unknown, expected = 200, token?: string) => {
    const response = await fetch(server.info.url + path, {
      method, headers: { "content-type": "application/json", origin: server.info.url, ...(token ? { authorization: `Bearer ${token}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const result = await response.json() as any;
    evidence.push({ method, path, body, status: response.status, result });
    expect(response.status, JSON.stringify(result)).toBe(expected);
    return result;
  };
  const bot = (await api("POST", "/api/bots", { name: "Scout" }, 201)).bot;
  const transcript = async (): Promise<any[]> => (await api("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages;
  const idle = () => expect.poll(async () => (await api("GET", "/api/bots?messages=0")).bots.find((one: any) => one.id === bot.id).busy, { timeout: 30_000 }).toBe(false);
  const send = (text: string) => runControlTako(["send", "--bot", bot.id, "--task", bot.threadId, "--text", text, "--url", server.info.url]);
  const close = async () => {
    writeFileSync(`${server.info.logPath}.polling-${name}.json`, JSON.stringify(evidence, null, 2));
    await server.close();
    await removeTempDir(folder);
  };
  return { api, transcript, idle, send, close, clock: movedClock(server.info.dataDir) };
}

it("a wait_until kind=time follow-up that finds nothing new leaves no visible line and sends no push", async () => {
  const waitCall = { server: "agents", name: "wait_until", input: { label: "the deploy", kind: "time", minutes: 1, follow_up: "Check whether the deploy finished; if nothing changed send nothing." } };
  const f = await fixture("time-wait", {
    FAKE_CLAUDE_REPLIES: JSON.stringify(["I'll check back in a minute.", ""]),
    FAKE_CLAUDE_TOOL_CALLS_BY_TURN: JSON.stringify([[waitCall], []]),
  });
  try {
    const askedAt = f.clock.now();
    await f.send("Check back on the deploy in a minute");
    await f.idle();
    const waitsBy = f.clock.now();
    const card = (await f.transcript()).find((message) => message.card?.waitRequest);
    expect(card.card.title).toBe("Waiting: the deploy");
    const pushes = async () => (await f.api("GET", "/api/notifications")).notifications.filter((n: any) => n.kind === "done" || n.kind === "wait").length;
    const before = await pushes();
    const hasCheckedBack = async () => (await f.transcript()).some((m) => m.role === "user" && m.text?.includes("[Wait finished: the deploy]"));
    await f.clock.happensBy(waitsBy + MINUTE, 15_000, async () => expect(await hasCheckedBack()).toBe(true));
    await f.idle();
    const after = await f.transcript();
    const reply = after.findLast((m) => m.role === "bot" && m.kind === "text");
    expect(reply).toMatchObject({ text: "I'll check back in a minute." });
    expect(after.filter((m) => m.wait)).toEqual([]);
    expect(await pushes()).toBe(before);
    const run = (await f.api("GET", "/api/routines")).runs.find((one: any) => one.eventSource === "wait");
    expect(run).toMatchObject({ status: "completed", report: { state: "quiet" } });
    expect(run.startedAt, "not before the minute is over").toBeGreaterThanOrEqual(askedAt + MINUTE);
  } finally {
    await f.close();
  }
}, 180_000);
