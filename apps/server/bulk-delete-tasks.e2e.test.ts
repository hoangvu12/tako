// POSIX only: the fake engines are shebang scripts.
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { removeTempDir } from "./testing/cleanup.ts";
import { launchRestartableServer, type RestartableServer } from "./testing/restartable-server.ts";

const SERVER_DIR = dirname(fileURLToPath(import.meta.url));
const FAKE_CLAUDE = join(SERVER_DIR, "testing", "fake-claude-cli.ts");
const posixOnly = describe.skipIf(process.platform === "win32");

posixOnly("bulk delete tasks e2e", () => {
  let server: RestartableServer;
  let home: string;
  let finishGate: string;

  const api = async (method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> => {
    const res = await fetch(`${server.url}${path}`, {
      method,
      headers: body !== undefined ? { "content-type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() };
  };
  const getBot = async (id: string) => (await api("GET", "/api/bots")).body.bots.find((b: any) => b.id === id);
  const taskIds = async (botId: string): Promise<string[]> => (await getBot(botId)).tasks.map((t: any) => t.threadId);
  const newBot = async (name: string, selection?: unknown) => {
    const bot = (await api("POST", "/api/bots")).body.bot;
    await api("PATCH", `/api/bots/${bot.id}`, { name, ...(selection ? { modelSelection: selection } : {}) });
    return bot;
  };
  const newTask = async (botId: string): Promise<string> => (await api("POST", `/api/bots/${botId}/tasks`, {})).body.task.threadId;
  const waitUntil = async (predicate: () => Promise<boolean>, timeout: number, what: string): Promise<void> => {
    const deadline = Date.now() + timeout;
    for (;;) {
      if (await predicate()) return;
      if (Date.now() > deadline) throw new Error(`${what}. server log: ${server.logPath}`);
      await new Promise((r) => setTimeout(r, 200));
    }
  };

  beforeAll(async () => {
    chmodSync(FAKE_CLAUDE, 0o755);
    home = mkdtempSync(join(tmpdir(), "tako-bulk-delete-"));
    finishGate = join(home, "finish-turn.gate");
    server = await launchRestartableServer({
      instances: {
        claudeSlow: {
          driver: "claudeAgent",
          environment: { FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: finishGate },
          config: { cli: FAKE_CLAUDE, permissionMode: "bypassPermissions" },
        },
      },
    });
  }, 30_000);

  afterAll(async () => {
    writeFileSync(finishGate, "go");
    await server.close();
    await removeTempDir(home);
  });

  it("deletes the listed tasks, reports unknown ids per thread, and leaves the rest", async () => {
    const bot = await newBot("Bulk A");
    const first = bot.threadId;
    const second = await newTask(bot.id);
    const third = await newTask(bot.id);
    const fourth = await newTask(bot.id);

    const res = await api("POST", `/api/bots/${bot.id}/tasks/delete`, { threadIds: [second, third, "never-existed"] });

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.deleted.sort()).toEqual([second, third].sort());
    expect(res.body.refused).toEqual([{ threadId: "never-existed", reason: "not-found" }]);
    expect(res.body.bot.id).toBe(bot.id);
    expect((await taskIds(bot.id)).sort()).toEqual([first, fourth].sort());
    expect((await getBot(bot.id)).threadId).toBe(fourth);
  });

  it("replaces the conversation with a fresh one when every task is deleted", async () => {
    const bot = await newBot("Bulk B");
    const all = [bot.threadId, await newTask(bot.id), await newTask(bot.id)];

    const res = await api("POST", `/api/bots/${bot.id}/tasks/delete`, { threadIds: all });

    expect(res.status).toBe(200);
    expect(res.body.deleted.sort()).toEqual([...all].sort());
    const remaining = await taskIds(bot.id);
    expect(remaining).toHaveLength(1);
    expect(all).not.toContain(remaining[0]);
    expect((await getBot(bot.id)).threadId).toBe(remaining[0]);
  });

  it("refuses a running task per id but still deletes the others", async () => {
    rmSync(finishGate, { force: true });
    const bot = await newBot("Bulk C", { instanceId: "claudeSlow", model: "claude-fake" });
    const running = bot.threadId;
    expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "go" })).status).toBe(202);
    await waitUntil(async () => (await getBot(bot.id))?.busy === true, 15_000, "turn never started");
    const idle = await newTask(bot.id);

    const res = await api("POST", `/api/bots/${bot.id}/tasks/delete`, { threadIds: [running, idle] });

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.deleted).toEqual([idle]);
    expect(res.body.refused).toEqual([{ threadId: running, reason: "busy" }]);
    expect(await taskIds(bot.id)).toContain(running);
    expect(await taskIds(bot.id)).not.toContain(idle);
    writeFileSync(finishGate, "go");
    await waitUntil(async () => (await getBot(bot.id))?.busy === false, 15_000, "turn never finished");
  });

  it("rejects malformed bodies and unknown bots", async () => {
    const bot = await newBot("Bulk D");
    const url = `/api/bots/${bot.id}/tasks/delete`;
    for (const body of [{}, { threadIds: "x" }, { threadIds: [] }, { threadIds: [1] }, { threadIds: [""] }, [], { threadIds: Array.from({ length: 501 }, (_, i) => `t${i}`) }]) {
      const res = await api("POST", url, body);
      expect(res.status, JSON.stringify(body).slice(0, 60)).toBe(400);
    }
    expect((await api("POST", "/api/bots/no-such-bot/tasks/delete", { threadIds: ["a"] })).status).toBe(404);
    expect(await taskIds(bot.id)).toEqual([bot.threadId]);
  });

  it("keeps the single-task DELETE working on the same helper", async () => {
    const bot = await newBot("Bulk E");
    const extra = await newTask(bot.id);
    expect((await api("DELETE", `/api/bots/${bot.id}/tasks/${extra}`)).status).toBe(200);
    expect(await taskIds(bot.id)).toEqual([bot.threadId]);
    expect((await api("DELETE", `/api/bots/${bot.id}/tasks/${extra}`)).status).toBe(404);
  });
});
