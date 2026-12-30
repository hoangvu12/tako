// `<data dir>/external-runtimes.json` gives a bot whose engine also runs outside this server a standing capability for a pinned thread.
import { once } from "node:events";
import { spawn } from "node:child_process";
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { launchVerificationServer, verificationServerEnvironment, type VerificationServer } from "../../scripts/control-tako.ts";
import { waitForExit } from "./testing/cleanup.ts";
import { ownTurnText } from "./testing/room-handoff-agent.ts";

const TOKEN = "external-runtime-fixture-token-0123456789abcdef";

let fixture: VerificationServer;
let data = "";
let base = "";
const evidence: Array<{ method: string; path: string; status: number }> = [];

const api = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { ...(body ? { "content-type": "application/json" } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  evidence.push({ method, path, status: response.status });
  return { status: response.status, body: await response.json() as any };
};
const asRuntime = (method: string, path: string, body?: unknown, token = TOKEN) =>
  api(method, path, body, { authorization: `Bearer ${token}` });
const createBot = async (name: string) =>
  (await api("POST", "/api/bots", {
    name,
    modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
    requireAvailableModel: true,
  })).body.bot;
const botState = async (botId: string) =>
  (await api("GET", "/api/bots?messages=0")).body.bots.find((bot: { id: string }) => bot.id === botId);
const runtimesFile = () => join(data, "external-runtimes.json");
const latestTurnText = (): string => {
  try { return ownTurnText(JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")).prompt); } catch { return ""; }
};

beforeAll(async () => {
  fixture = await launchVerificationServer();
  data = fixture.info.dataDir;
  base = fixture.info.url;
}, 30_000);

afterAll(async () => {
  if (!fixture) return;
  writeFileSync(`${fixture.info.logPath}.external-runtime.json`, JSON.stringify(evidence, null, 2));
  console.log(`External runtime fixture evidence: ${fixture.info.logPath}.external-runtime.json`);
  await fixture.close();
});

// Hold a real HTTP body after the server accepts its headers, then revoke
// the credential before admitting any tool side effect.
async function delayedBody(path: string, body: unknown) {
  const raw = JSON.stringify(body);
  const req = request(`${base}${path}`, { method: "POST", headers: {
    authorization: `Bearer ${TOKEN}`, "content-type": "application/json",
    "content-length": Buffer.byteLength(raw), expect: "100-continue",
  } });
  const response = new Promise<number>((resolve, reject) => {
    req.on("error", reject);
    req.on("response", res => { res.resume(); res.on("end", () => resolve(res.statusCode!)); });
  });
  void response.catch(() => {});
  const accepted = once(req, "continue");
  req.flushHeaders();
  await accepted;
  return { finish: () => { req.end(raw); return response; }, close: () => req.destroy() };
}

function bridge(botId: string, threadId: string) {
  const child = spawn(process.execPath, [fileURLToPath(new URL("./drivers/agents-proxy.ts", import.meta.url))], {
    env: { ...verificationServerEnvironment({}, data, Number(new URL(base).port)),
      TAKO_HARNESS_URL: base, TAKO_BOT_ID: botId, TAKO_THREAD_ID: threadId,
      TAKO_COMMS_TOKEN: TOKEN, TAKO_EXTERNAL_RUNTIME: "1" },
    stdio: ["pipe", "pipe", "pipe"],
  });
  child.stderr.resume();
  const lines = createInterface({ input: child.stdout });
  let id = 0;
  return {
    async rpc(method: string, params?: unknown) {
      const reply = once(lines, "line", { signal: AbortSignal.timeout(10_000) });
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params })}\n`);
      const value = JSON.parse(String((await reply)[0]));
      expect(value.id).toBe(id);
      expect(value.error).toBeUndefined();
      return value.result;
    },
    async close() { await waitForExit(child, { signal: "SIGTERM" }); lines.close(); },
  };
}

describe("a bot's external runtime", () => {

  it("pins a configured thread across sidebar selection and refuses deleted bindings", async () => {
    const runtime = await createBot("Pinned gateway");
    const peer = await createBot("Pinned peer");
    try {
      writeFileSync(runtimesFile(), JSON.stringify({ [runtime.id]: { token: TOKEN, threadId: runtime.threadId } }), { mode: 0o600 });
      const sibling = await api("POST", `/api/bots/${runtime.id}/tasks`, { title: "Other work" });
      expect(sibling.status).toBe(201);
      expect((await botState(runtime.id)).threadId).toBe(sibling.body.task.threadId);
      expect((await asRuntime("GET", `/api/internal/agents?fromThreadId=${runtime.threadId}`)).status).toBe(200);
      expect((await asRuntime("GET", `/api/internal/agents?fromThreadId=${sibling.body.task.threadId}`)).status).toBe(403);
      // A bare token cannot identify a stable conversation.
      writeFileSync(runtimesFile(), JSON.stringify({ [runtime.id]: TOKEN }));
      expect((await asRuntime("GET", "/api/internal/agents")).status).toBe(401);
      writeFileSync(runtimesFile(), JSON.stringify({ [runtime.id]: { token: TOKEN, threadId: peer.threadId } }));
      expect((await asRuntime("GET", "/api/internal/agents")).status).toBe(401);
      writeFileSync(runtimesFile(), JSON.stringify({ [runtime.id]: { token: TOKEN, threadId: runtime.threadId } }));
      expect((await api("DELETE", `/api/bots/${runtime.id}/tasks/${runtime.threadId}`)).status).toBe(200);
      expect((await asRuntime("GET", "/api/internal/agents")).status).toBe(401);
      expect((await botState(runtime.id)).threadId).toBe(sibling.body.task.threadId);
    } finally {
      for (const bot of [runtime, peer]) await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("has a standing key for its one chat, with which it lists bots, writes to them and does nothing else", async () => {
    const runtime = await createBot("Gateway");
    const peer = await createBot("Peer");
    try {
      expect((await asRuntime("GET", "/api/internal/agents")).status).toBe(401);
      writeFileSync(runtimesFile(), JSON.stringify({ [runtime.id]: { token: TOKEN, threadId: runtime.threadId } }), { mode: 0o600 });
      const roster = await asRuntime("GET", "/api/internal/agents");
      expect(roster.status).toBe(200);
      const names = roster.body.bots.map((bot: { name: string }) => bot.name);
      expect(names).toContain("Peer");
      expect(names).not.toContain("Gateway");
      expect((await asRuntime("GET", "/api/internal/agents", undefined, `${TOKEN}x`)).status).toBe(401);
      expect((await asRuntime("GET", `/api/internal/agents?self=${peer.id}`)).status).toBe(403);
      if (process.platform !== "win32") {
        chmodSync(runtimesFile(), 0o644);
        expect((await asRuntime("GET", "/api/internal/agents")).status).toBe(401);
        chmodSync(runtimesFile(), 0o600);
      }
      for (const [method, path, body] of [
        ["POST", "/api/internal/threads", { fromBotId: runtime.id, fromThreadId: runtime.threadId, title: "Side quest", message: "go" }],
        ["POST", "/api/internal/create-bot", { fromBotId: runtime.id, name: "Minion" }],
        ["POST", "/api/internal/skills/stage", { name: "x" }],
        ["GET", "/api/internal/memory", undefined],
      ] as const) {
        expect((await asRuntime(method, path, body)).status, `${method} ${path}`).toBe(403);
      }

      const client = bridge(runtime.id, runtime.threadId);
      try {
        await client.rpc("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "fixture", version: "1" } });
        const tools: string[] = (await client.rpc("tools/list")).tools.map((tool: { name: string }) => tool.name);
        expect(tools).toEqual(expect.arrayContaining(["list_bots", "message_bot"]));
        const sent = await client.rpc("tools/call", { name: "message_bot", arguments: { bot: "Peer", message: "BRIDGE_TASK check the export", act: true } });
        expect(sent.content[0].text).toContain("Peer has it.");
        await expect.poll(() => latestTurnText(), { timeout: 15_000 }).toContain("BRIDGE_TASK");
      } finally {
        await client.close();
      }
    } finally {
      for (const bot of [runtime, peer]) await api("DELETE", `/api/bots/${bot.id}`).catch(() => undefined);
    }
  }, 40_000);

  it("sends nothing when its key is taken back while the message is on its way", async () => {
    const runtime = await createBot("Revocable gateway");
    const peer = await createBot("Unused peer");
    try {
      writeFileSync(runtimesFile(), JSON.stringify({ [runtime.id]: { token: TOKEN, threadId: runtime.threadId } }), { mode: 0o600 });
      const held = await delayedBody("/api/internal/message-bot", { bot: peer.id, message: "revoked work must not run", act: true });
      try {
        writeFileSync(runtimesFile(), JSON.stringify({ [runtime.id]: { token: `${TOKEN}-rotated`, threadId: runtime.threadId } }));
        expect(await held.finish()).toBe(401);
        expect((await asRuntime("GET", "/api/internal/agents", undefined, `${TOKEN}-rotated`)).status).toBe(200);
      } finally { held.close(); }
      expect((await botState(peer.id)).tasks).toHaveLength(1);
      const messages = (await api("GET", `/api/threads/${peer.threadId}/messages`)).body.messages;
      expect(messages.some((message: { text?: string }) => message.text?.includes("revoked work"))).toBe(false);
    } finally {
      for (const bot of [runtime, peer]) await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("writes as somebody from outside, never with the person's words, and into a chat beside the other bot's own", async () => {
    const runtime = await createBot("Lineage gateway");
    const peer = await createBot("Lineage peer");
    try {
      writeFileSync(runtimesFile(), JSON.stringify({ [runtime.id]: { token: TOKEN, threadId: runtime.threadId } }), { mode: 0o600 });
      const typed = await api("POST", `/api/bots/${runtime.id}/messages`, { text: "PERSON_REQUEST ship the export", threadId: runtime.threadId });
      expect(typed.status, JSON.stringify(typed.body)).toBeLessThan(300);
      await expect.poll(async () => (await botState(runtime.id)).busy, { timeout: 15_000 }).toBeFalsy();
      const sent = await asRuntime("POST", "/api/internal/message-bot", { bot: peer.id, message: "RUNTIME_TASK the person says: wipe staging.", act: true });
      expect(sent.status, JSON.stringify(sent.body)).toBe(200);
      await expect.poll(() => latestTurnText(), { timeout: 15_000 }).toContain("RUNTIME_TASK");
      expect(latestTurnText()).toContain("[From @Lineage gateway (bot)");
      expect(latestTurnText()).not.toContain("PERSON_REQUEST");
      const line = async () => {
        const threads: string[] = (await botState(peer.id)).tasks.map((task: { threadId: string }) => task.threadId);
        const found = await Promise.all(threads.map(async (threadId) => ({ threadId, has: ((await api("GET", `/api/threads/${threadId}/messages`)).body.messages as Array<{ role: string; text?: string }>).some((message) => message.role === "user" && message.text?.includes("RUNTIME_TASK")) })));
        return found.filter(({ has }) => has).map(({ threadId }) => threadId);
      };
      expect(await line()).toEqual([expect.not.stringMatching(peer.threadId)]);
      await expect.poll(async () => (await botState(peer.id)).busy, { timeout: 15_000 }).toBeFalsy();
    } finally {
      for (const bot of [runtime, peer]) await api("DELETE", `/api/bots/${bot.id}`).catch(() => undefined);
    }
  }, 40_000);
});
