import { spawn, type ChildProcess } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, expect, it } from "vite-plus/test";

import { removeTempDir, waitForExit } from "./testing/cleanup.ts";
import { workerPort } from "./testing/worker-port.ts";

const fake = fileURLToPath(new URL("./testing/fake-codex-app-server.ts", import.meta.url));
const base = `http://127.0.0.1:${workerPort()}`;
let home: string | undefined;
let server: ChildProcess | undefined;

afterEach(async () => {
  if (server) await waitForExit(server, { signal: "SIGTERM" });
  if (home) await removeTempDir(home);
});

it("answers the next message on the same Codex after the bot sent its last reply", async () => {
  chmodSync(fake, 0o755);
  home = mkdtempSync(join(tmpdir(), "tako-codex-kept-"));
  mkdirSync(join(home, ".tako"));
  const dump = join(home, "codex-dump.json");
  const send = { id: "send-1", type: "dynamicToolCall", tool: "send_message", arguments: { text: "It's 4.2 GB.", end_turn: true } };
  const scope = { threadId: "codex-thread-1", turnId: "turn-1" };
  writeFileSync(join(home, ".tako", "config.json"), JSON.stringify({ instances: { codex: { driver: "codex", config: { cli: fake, fullAuto: false }, environment: {
    FAKE_CODEX_MODE: "resume",
    FAKE_CODEX_PLAIN_TEXT: "1",
    FAKE_CODEX_DUMP: dump,
    FAKE_CODEX_DUMP_TURNS_ONLY: "1",
    FAKE_CODEX_RUN_COMMAND: "1",
    FAKE_CODEX_COMMAND: "true",
    FAKE_CODEX_COMMAND_GATE: join(home, "never-opens"),
    FAKE_CODEX_REVIEW_EVENTS: JSON.stringify([
      { method: "item/started", params: { ...scope, item: { ...send, status: "inProgress" } } },
      { method: "item/completed", params: { ...scope, item: { ...send, status: "completed" } } },
      { method: "item/agentMessage/delta", params: { ...scope, itemId: "m1", delta: "Finished." } },
    ]),
  } } } }));
  server = spawn(process.execPath, [fileURLToPath(new URL("./index.ts", import.meta.url))], {
    env: { ...process.env, HOME: home, USERPROFILE: home, TAKO_PORT: new URL(base).port }, stdio: "ignore",
  });
  await expect.poll(() => fetch(`${base}/api/health`).then((response) => response.ok, () => false), { timeout: 20_000 }).toBe(true);
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(base + path, { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
    expect(response.ok, `${method} ${path}: ${response.status}`).toBe(true);
    return await response.json() as any;
  };
  const { bot } = await api("POST", "/api/bots", { name: "Scout" });
  await api("PATCH", `/api/bots/${bot.id}`, { modelSelection: { instanceId: "codex", model: "fake-model" } });
  await api("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { approvalMode: "full" });
  const replies = async () => {
    const row = (await api("GET", "/api/bots")).bots.find((one: any) => one.id === bot.id);
    return row.busy ? "busy" : row.messages.filter((message: any) => message.role === "bot" && message.text === "It's 4.2 GB.").length;
  };
  for (const answered of [1, 2]) {
    await api("POST", `/api/bots/${bot.id}/messages`, { text: `How big is backup ${answered}?` });
    await expect.poll(replies, { timeout: 20_000 }).toBe(answered);
  }
  const seen = JSON.parse(readFileSync(dump, "utf8")) as { calls: Array<{ method: string }> };
  expect(seen.calls.filter((call) => call.method === "turn/start")).toHaveLength(2);
}, 60_000);
