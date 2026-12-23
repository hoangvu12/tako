import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vite-plus/test";

import { removeTempDir, waitForExit } from "./testing/cleanup.ts";
import { freePortBlock } from "./testing/ports.ts";

const SERVER_DIR = dirname(fileURLToPath(import.meta.url));
const FAKE_CLAUDE_CLI = join(SERVER_DIR, "testing", "fake-claude-cli.ts");
const TEST_CAPABILITY_KEY = "coordination-claims-capability";

let PORT = 0;
let WEBHOOK_PORT = 0;
let BASE = "";
let child: ChildProcess;
let home: string;
let stderr = "";

interface ApiResult {
  status: number;
  body: Record<string, unknown>;
}

const api = async (method: string, path: string, body?: unknown): Promise<ApiResult> => {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const parsed: unknown = await res.json().catch(() => ({}));
  return { status: res.status, body: (parsed ?? {}) as Record<string, unknown> };
};

const startTurn = async (botId: string, threadId: string): Promise<string> => {
  const minted = await fetch(`${BASE}/api/testing/internal-capability`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-dusk-test-capability": TEST_CAPABILITY_KEY },
    body: JSON.stringify({ botId, threadId, kind: "agents", skillAuthoring: true }),
  });
  return (await minted.json() as { token: string }).token;
};

const internal = async (method: string, path: string, body?: unknown): Promise<ApiResult> => {
  const url = new URL(path, BASE);
  const claims = body && typeof body === "object" && !Array.isArray(body)
    ? body as Record<string, unknown>
    : {};
  const botId = String(claims.fromBotId ?? claims.botId ?? url.searchParams.get("fromBotId") ?? url.searchParams.get("botId") ?? "");
  const threadId = String(claims.fromThreadId ?? claims.threadId ?? url.searchParams.get("fromThreadId") ?? "");
  return asTurn(await startTurn(botId, threadId), method, path, body);
};

const asTurn = async (token: string, method: string, path: string, body?: unknown): Promise<ApiResult> => {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const parsed: unknown = await res.json().catch(() => ({}));
  return { status: res.status, body: (parsed ?? {}) as Record<string, unknown> };
};

const field = (body: Record<string, unknown>, ...path: string[]): unknown => {
  let cursor: unknown = body;
  for (const key of path) {
    if (cursor === null || typeof cursor !== "object") return undefined;
    cursor = (cursor as Record<string, unknown>)[key];
  }
  return cursor;
};

const str = (value: unknown): string => (typeof value === "string" ? value : "");

interface StoredMessage {
  id: string;
  role: string;
  kind: string;
  text?: string;
  from?: { botId: string; name: string };
  tool?: { name: string; ok?: boolean };
  card?: { requestId?: string; tool?: string; title?: string };
}

const messagesOf = async (threadId: string): Promise<StoredMessage[]> => {
  const { body } = await api("GET", `/api/threads/${threadId}/messages`);
  const messages = field(body, "messages");
  return Array.isArray(messages) ? (messages as StoredMessage[]) : [];
};

const noBotBusy = async (): Promise<void> => {
  await expect.poll(async () => {
    const { body } = await api("GET", "/api/bots?messages=0");
    const bots = Array.isArray(body.bots) ? body.bots as Array<{ name: string; busy?: boolean }> : [];
    return bots.filter((bot) => bot.busy).map((bot) => bot.name);
  }, { timeout: 30_000, interval: 100 }).toEqual([]);
};

const makeBot = async (
  name: string,
  section: string,
  instanceId = "claude",
): Promise<{ id: string; threadId: string }> => {
  await noBotBusy();
  const created = await api("POST", "/api/bots");
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const id = str(field(created.body, "bot", "id"));
  const patched = await api("PATCH", `/api/bots/${id}`, {
    name,
    section,
    modelSelection: { instanceId, model: "claude-sonnet-5" },
  });
  expect(patched.status, JSON.stringify(patched.body)).toBe(200);
  return { id, threadId: str(field(created.body, "bot", "threadId")) };
};

beforeAll(async () => {
  const base = await freePortBlock([0, 1]);
  PORT = base;
  WEBHOOK_PORT = base + 1;
  BASE = `http://127.0.0.1:${PORT}`;
  home = mkdtempSync(join(tmpdir(), "dusk-coordination-claims-"));
  mkdirSync(join(home, ".duskbot"), { recursive: true });
  writeFileSync(
    join(home, ".duskbot", "config.json"),
    JSON.stringify({
      features: { llmThreadTitles: false },
      instances: {
        claude: { driver: "claudeAgent", displayName: "Fixture Claude", config: { cli: FAKE_CLAUDE_CLI } },
      },
    }),
  );
  child = spawn(process.execPath, [join(SERVER_DIR, "index.ts")], {
    cwd: join(SERVER_DIR, "..", ".."),
    env: {
      DUSK_DISABLE_MODEL_CATALOG_FETCH: "1",
      ...(process.env.PATH ? { PATH: process.env.PATH } : {}),
      ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
      HOME: home,
      USERPROFILE: home,
      DUSK_PORT: String(PORT),
      DUSK_WEBHOOK_PORT: String(WEBHOOK_PORT),
      DUSK_TEST_INTERNAL_CAPABILITY_KEY: TEST_CAPABILITY_KEY,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stderr?.on("data", (chunk) => (stderr += String(chunk)));
  const deadline = Date.now() + 20_000;
  for (;;) {
    try {
      if ((await fetch(`${BASE}/api/health`)).ok) break;
    } catch {
    }
    if (Date.now() > deadline) throw new Error(`server never came up. stderr:\n${stderr}`);
    await new Promise((wake) => setTimeout(wake, 150));
  }

}, 60_000);

afterEach(async () => {
  const { body } = await api("GET", "/api/bots?messages=0");
  for (const bot of field(body, "bots") as Array<{ id: string }>) await api("DELETE", `/api/bots/${bot.id}`);
});

afterAll(async () => {
  await waitForExit(child, { signal: "SIGTERM" });
  await removeTempDir(home);
});

describe("a conversation another bot claims", () => {
  it("refuses a conversation the sender does not belong to", async () => {
    const outsider = await makeBot("Outsider", "Claims");
    const insider = await makeBot("Insider", "Claims");
    const helper = await makeBot("Private Helper", "Claims");

    const throughPeerTask = await internal("POST", "/api/internal/coordinate-bots", {
      fromBotId: outsider.id,
      fromThreadId: insider.threadId,
      botIds: [helper.id],
      message: "borrowing your thread",
      consult: true,
    });
    expect(throughPeerTask.status).toBe(403);
    expect(str(throughPeerTask.body.error)).toMatch(/does not belong to sender|your own conversation|no longer exists/);
    expect((await messagesOf(helper.threadId)).some((m) => m.role === "user")).toBe(false);
  }, 40_000);
});

describe("limits counted per turn on a bearer that outlives the turn", () => {
  it("reads an assignment's status in the turn that handed it out, and in the next", async () => {
    const from = await makeBot("Turn Delegator", "Turn delegations");
    const to = await makeBot("Turn Delegate", "Turn delegations");
    const token = await startTurn(from.id, from.threadId);
    const delegated = await asTurn(token, "POST", "/api/internal/coordinate-bots", {
      botIds: [to.id], message: "Write the summary.",
    });
    expect(delegated.status, JSON.stringify(delegated.body)).toBe(200);
    const receipts = Array.isArray(delegated.body.receipts) ? delegated.body.receipts : [];
    const requestId = str(field(receipts[0] as Record<string, unknown>, "requestId"));
    expect(requestId).not.toBe("");
    const early = await asTurn(token, "GET", `/api/internal/assignment-status?id=${requestId}`);
    expect(early.status, JSON.stringify(early.body)).toBe(200);
    expect(field(early.body, "assignment", "id")).toBe(requestId);

    expect(await startTurn(from.id, from.threadId)).toBe(token);
    const later = await asTurn(token, "GET", `/api/internal/assignment-status?id=${requestId}`);
    expect(later.status, JSON.stringify(later.body)).toBe(200);
    expect(field(later.body, "assignment", "id")).toBe(requestId);
    expect(field(later.body, "assignment", "botId")).toBe(to.id);
  }, 40_000);
});
