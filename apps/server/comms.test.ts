import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { removeTempDir, waitForExit } from "./testing/cleanup.ts";
import { readHandoffs } from "./testing/handoff-rows.ts";
import { startIn } from "./testing/permission-mode.ts";
import { workerPort } from "./testing/worker-port.ts";

const SERVER_DIR = dirname(fileURLToPath(import.meta.url));
const FAKE_CLI = join(SERVER_DIR, "testing", "fake-acp-cli.ts");
const TEST_CAPABILITY_KEY = "comms-test-capability-key-0123456789abcdef";
const PORT = workerPort();
const BASE = `http://127.0.0.1:${PORT}`;
// A fresh connection per request: a request sent on an idle kept-alive socket while the server's event loop is busy
// (seconds, on a Windows runner) is reset when Node's keep-alive timeout fires before the server reads it (Node 24).
const request = (path: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) =>
  fetch(`${BASE}${path}`, { ...init, headers: { ...init.headers, connection: "close" } });

describe("other AIs on the real server (fake ACP fleet)", () => {
  let child: ChildProcess;
  let home: string;
  let stderr = "";
  let compat: Server;
  let compatUrl = "";
  let compatAnswer: "hang" | "ping" | "steps" | "limit" = "hang";

  const waitUntil = async (predicate: () => Promise<boolean>, timeout: number, what: string): Promise<void> => {
    const deadline = Date.now() + timeout;
    for (;;) {
      if (await predicate()) return;
      if (Date.now() > deadline) {
        const state = await request("/api/bots").then((res) => res.json()).catch(() => ({ bots: [] })) as any;
        const tails = (state.bots ?? []).filter((candidate: any) => !candidate.hidden).map((candidate: any) => ({
          name: candidate.name, busy: candidate.busy,
          tail: (candidate.messages ?? []).slice(-6).map((m: any) => ({ role: m.role, kind: m.kind, text: m.text?.slice(0, 300), tool: m.tool?.name, from: m.from?.name })),
        }));
        const rows = readHandoffs(join(home, ".tako")).map(({ id, botId, status, outcome, result }) => ({ id, botId, status, outcome, result: result.slice(0, 200) }));
        throw new Error(`${what}.\nbots: ${JSON.stringify(tails)}\nrows: ${JSON.stringify(rows)}\nstderr: ${stderr.slice(-1500)}`);
      }
      await new Promise((r) => setTimeout(r, 250));
    }
  };
  const api = async (method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> => {
    const res = await request(path, {
      method,
      headers: body ? { "content-type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() };
  };
  const bot = async (botId: string): Promise<any> => (await api("GET", "/api/bots")).body.bots.find((candidate: any) => candidate.id === botId);
  const rows = () => readHandoffs(join(home, ".tako"));
  const hideAll = async () => {
    for (const existing of (await api("GET", "/api/bots")).body.bots) {
      await api("PATCH", `/api/bots/${existing.id}`, { hidden: true });
    }
  };
  const awaitIdle = () => waitUntil(async () => !rows().some((node) => ["source", "queued", "running", "resume"].includes(node.status))
    && (await api("GET", "/api/bots?messages=0")).body.bots.every((candidate: any) => !candidate.busy), 30_000, "the fleet never went idle");
  const named = async (name: string, patch: Record<string, unknown>) => {
    const created = (await api("POST", "/api/bots")).body.bot;
    if (patch.section !== undefined) await awaitIdle();
    const patched = await api("PATCH", `/api/bots/${created.id}`, { name, ...patch });
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);
    return created;
  };

  beforeAll(async () => {
    chmodSync(FAKE_CLI, 0o755);
    home = mkdtempSync(join(tmpdir(), "tako-comms-test-"));
    compat = createServer(async (req, res) => {
      for await (const _ of req) {}
      if (req.url?.endsWith("/models")) {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ data: [{ id: "fake-model" }] }));
        return;
      }
      if (compatAnswer === "hang") return;
      if (compatAnswer === "limit") {
        res.writeHead(429, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: { message: "Rate limit reached for fake-model: 30 requests per minute" } }));
        return;
      }
      const steps = compatAnswer === "steps";
      const delta = steps
        ? { content: "Still exporting.", tool_calls: [{ index: 0, id: `call_${randomUUID()}`, type: "function", function: { name: `missing_tool_${randomUUID().slice(0, 8)}`, arguments: JSON.stringify({ call: randomUUID() }) } }] }
        : { content: "ping from fake" };
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end(`data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: steps ? "tool_calls" : "stop" }] })}\n\ndata: [DONE]\n\n`);
    });
    await new Promise<void>((resolve) => compat.listen(0, "127.0.0.1", resolve));
    compatUrl = `http://127.0.0.1:${(compat.address() as AddressInfo).port}/v1`;
    mkdirSync(join(home, ".tako"), { recursive: true });
    writeFileSync(
      join(home, ".tako", "config.json"),
      JSON.stringify({
        features: { llmThreadTitles: false },
        threads: { maxConcurrentPerBot: 3 },
        openaiCompat: { key: "comms-compat-key", url: compatUrl },
        instances: {
          grok: {
            driver: "grokAgent",
            environment: { FAKE_ACP_MODE: "happy" },
            config: { cli: FAKE_CLI, fullAuto: true },
          },
          // Hermes shape: keeps the first agents proxy it is offered for the life of the process
          poolLister: {
            driver: "hermesAgent",
            environment: { FAKE_ACP_MODE: "list-peers" },
            config: { cli: FAKE_CLI, fullAuto: true },
          },
          helperCompat: { driver: "openai-compat", config: { model: "fake-model" } },
        },
      }),
    );

    const env: NodeJS.ProcessEnv = {
      TAKO_DISABLE_MODEL_CATALOG_FETCH: "1", TAKO_DEV_TRUST_LOCAL_BROWSER: "1",
      ...startIn("full"),
      NODE_COMPILE_CACHE: process.env.NODE_COMPILE_CACHE,
      HOME: home,
      USERPROFILE: home,
      TAKO_PORT: String(PORT),
      TAKO_TEST_INTERNAL_CAPABILITY_KEY: TEST_CAPABILITY_KEY,
      FAKE_CHAT_RETRY_SCALE: "0.01",
    };
    if (process.env.PATH) env.PATH = process.env.PATH;
    // Without SystemRoot, winsock fails to initialize in the child.
    if (process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
    child = spawn(process.execPath, [join(SERVER_DIR, "index.ts")], {
      cwd: join(SERVER_DIR, "..", ".."),
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stderr!.on("data", (c) => (stderr += c));

    const deadline = Date.now() + 20_000;
    for (;;) {
      try {
        const res = await request("/api/health");
        if (res.ok) break;
      } catch {
      }
      if (Date.now() > deadline) throw new Error(`server never came up. stderr:\n${stderr}`);
      if (child.exitCode !== null) throw new Error(`server exited ${child.exitCode}. stderr:\n${stderr}`);
      await new Promise((r) => setTimeout(r, 150));
    }
    const starter = (await api("GET", "/api/bots")).body.bots[0];
    expect(starter).toBeDefined();
    expect((await api("PATCH", `/api/bots/${starter.id}`, { name: "Comms fixture starter" })).status).toBe(200);
  }, 30_000);

  afterAll(async () => {
    await waitForExit(child, { signal: "SIGTERM" });
    compat.closeAllConnections();
    await new Promise((resolve) => compat.close(resolve));
    await removeTempDir(home);
  });

  it(
    "keeps Tako tools authorized for Hermes after Stop issues a new bearer",
    async () => {
      // Stop issues a new bearer; a pooled Hermes keeps its first agents server, so the next turn must run on a fresh process.
      for (const existing of (await api("GET", "/api/bots")).body.bots) {
        await api("PATCH", `/api/bots/${existing.id}`, { hidden: true });
      }
      const helper = (await api("POST", "/api/bots")).body.bot;
      await api("PATCH", `/api/bots/${helper.id}`, { name: "PoolHelper", modelSelection: { instanceId: "grok", model: "fake-model" } });
      const asker = (await api("POST", "/api/bots")).body.bot;
      await api("PATCH", `/api/bots/${asker.id}`, { name: "PoolAsker", modelSelection: { instanceId: "poolLister", model: "fake-model" } });

      const replies = async (count: number) => {
        const deadline = Date.now() + 25_000;
        for (;;) {
          const bot = (await api("GET", "/api/bots")).body.bots.find((b: any) => b.id === asker.id);
          const done = bot.messages.filter((m: any) => m.kind === "text" && m.role === "bot" && m.text?.startsWith("peers"));
          if (done.length >= count && !bot.busy) return done;
          if (Date.now() > deadline) {
            throw new Error(`turn ${count} never settled: ${JSON.stringify(bot.messages.slice(-4))}\nstderr: ${stderr.slice(-1500)}`);
          }
          await new Promise((r) => setTimeout(r, 250));
        }
      };
      const send = async (text: string) =>
        expect((await api("POST", `/api/bots/${asker.id}/messages`, { text })).status).toBe(202);

      await send("first: who is on the team?");
      expect((await replies(1))[0].text).toContain("PoolHelper");
      await send("second: and now?");
      expect((await replies(2))[1].text).toContain("PoolHelper");

      expect((await api("POST", `/api/bots/${asker.id}/interrupt`)).status).toBe(200);
      await send("third: after stopping, who is on the team?");
      const third = (await replies(3))[2];
      expect(third.text).not.toContain("unauthorized");
      expect(third.text).toContain("PoolHelper");
    },
    60_000,
  );

  it(
    "answers the person when their own chat spends its steps, as a finished reply and never a failed row",
    async () => {
      compatAnswer = "steps";
      try {
        await hideAll();
        const solo = await named("StepBot", { modelSelection: { instanceId: "helperCompat", model: "fake-model" } });
        expect((await api("POST", `/api/bots/${solo.id}/messages`, { text: "export every report" })).status).toBe(202);
        const summary = /^I reached the step limit for one reply before I finished, so I stopped here\. I ran 64 steps/;
        await waitUntil(async () => (await bot(solo.id)).messages.some((m: any) => m.kind === "text" && summary.test(m.text ?? "")), 90_000, "the capped chat never answered");
        const shown = (await bot(solo.id)).messages.filter((m: any) => m.role === "bot" && (m.kind === "text" || m.tool?.ok === false));
        const answered = shown.findIndex((m: any) => m.kind === "text" && summary.test(m.text ?? ""));
        expect(shown.slice(0, answered).filter((m: any) => m.tool?.errorRef)).toEqual([]);
        await waitUntil(async () => rows().some((node) => node.botId === solo.id && node.executions >= 3), 90_000, "the capped chat stopped continuing");
        expect(rows().filter((node) => node.botId === solo.id && node.status === "failed")).toEqual([]);
        expect((await bot(solo.id)).messages.filter((m: any) => m.kind === "activity" && /Stopped after 64 steps/.test(m.tool?.name ?? ""))).toEqual([]);
        compatAnswer = "ping";
        await waitUntil(async () => !(await bot(solo.id)).busy && !rows().some((node) => node.botId === solo.id && ["source", "queued", "running", "resume"].includes(node.status)), 60_000, "the capped chat never settled");
      } finally {
        compatAnswer = "hang";
      }
    },
    120_000,
  );
});
