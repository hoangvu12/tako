import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";

import { runControlTako } from "../../scripts/control-tako.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";

const POLL = { timeout: 20_000, interval: 250 };
const FAKE_CLAUDE = join(import.meta.dirname, "testing", "fake-claude-cli.ts");

let linked: LinkedServers;
let desktop: LinkedServer;
let home: LinkedServer;
let gates: string;
let release: string;

const api = async (server: LinkedServer, method: string, path: string, body?: unknown, token?: string, headers: Record<string, string> = {}): Promise<{ status: number; body: any }> => {
  const res = await fetch(`${server.url}${path}`, {
    method,
    headers: { ...headers, ...(body === undefined ? {} : { "content-type": "application/json" }), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
};

const pairedPerson = async (server: LinkedServer): Promise<string> => {
  const opened = await api(server, "POST", "/api/auth/pairing", {});
  const paired = await fetch(`${server.url}/api/auth/pair`, {
    method: "POST",
    headers: { "content-type": "application/json", "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Safari/605.1" },
    body: JSON.stringify({ code: opened.body.code }),
  });
  return ((await paired.json()) as { token: string }).token;
};

const messages = async (server: LinkedServer, threadId: string): Promise<any[]> => (await api(server, "GET", `/api/threads/${threadId}/messages?limit=200`)).body.messages ?? [];

beforeAll(async () => {
  gates = mkdtempSync(join(tmpdir(), "tako-quick-elsewhere-"));
  release = join(gates, "release");
  linked = await launchLinkedServers(["desktop", "home"], {
    instances: {
      claude: {
        driver: "claudeAgent",
        config: { cli: FAKE_CLAUDE },
        environment: {
          FAKE_CLAUDE_VERSION: "2.1.354",
          FAKE_CLAUDE_SIDE_QUESTION: "answer",
          FAKE_CLAUDE_RELEASE: release,
          FAKE_CLAUDE_TOOL_PROGRESS_MS: "1000",
          FAKE_CLAUDE_TOOL_CALLS: JSON.stringify([{ name: "mcp__agents__run_command", input: { device: "PC", command: "Get-ChildItem -Recurse" }, ok: true, output: "no match", hold: true }]),
        },
      },
    },
  });
  [desktop, home] = linked.servers as [LinkedServer, LinkedServer];
  expect((await api(desktop, "PUT", "/api/home", { home: home.id })).status).toBe(200);
}, 120_000);

afterAll(async () => {
  writeFileSync(release, "");
  await linked?.close();
  await removeTempDir(gates);
}, 60_000);

const busyBotOnHome = async (name: string, token?: string): Promise<{ id: string; threadId: string }> => {
  const { id } = (await runControlTako(["new-bot", "--name", name, "--url", home.url]) as { bot: { id: string } }).bot;
  const threadId = await vi.waitFor(async () => {
    const listed = (await api(desktop, "GET", "/api/bots?messages=0")).body.bots?.find((bot: { id: string }) => bot.id === id);
    if (!listed) throw new Error("the desktop does not list the home's bot yet");
    return listed.threadId as string;
  }, POLL);
  expect((await api(desktop, "POST", `/api/bots/${id}/messages`, { text: "find that chat on my PC", threadId }, token)).status).toBe(202);
  await vi.waitFor(async () => {
    if (!(await messages(home, threadId)).some((message) => message.kind === "activity" && /run_command/.test(message.tool?.name ?? ""))) throw new Error("the long tool has not started");
  }, POLL);
  return { id, threadId };
};

describe("reply while working, for a bot on another of the person's devices", () => {
  it("a message the person sends from this device while the bot runs a long tool gets its quick reply under it", async () => {
    const person = await pairedPerson(desktop);
    const { id, threadId } = await busyBotOnHome("Koi", person);

    const asked = await api(desktop, "POST", `/api/bots/${id}/messages`, { text: "whats taking so long?", threadId }, person);
    expect(asked.status).toBe(202);
    expect(asked.body.steered).toBe(true);
    const row = async () => (await messages(desktop, threadId)).find((message) => message.id === asked.body.message.id);
    await expect.poll(async () => (await row())?.quickReply, { timeout: 15_000, interval: 250 }).toMatch(/^Going by what I read: /);
    expect((await api(desktop, "GET", "/api/bots?messages=0")).body.bots.find((bot: { id: string }) => bot.id === id).busy).toBe(true);
  }, 90_000);

  it("a message from a program on this headless device is steered in with no quick reply, even when it claims to be the person", async () => {
    const { id, threadId } = await busyBotOnHome("Pip");

    const asked = await api(desktop, "POST", `/api/bots/${id}/messages`, { text: "are you done yet?", threadId }, undefined, { "x-tako-person": "1" });
    expect(asked.status).toBe(202);
    expect(asked.body.steered).toBe(true);
    await vi.waitFor(() => {
      if (!readFileSync(home.logPath, "utf8").includes(`quick reply: none in ${threadId} (not the person's own typed message)`)) throw new Error("the home has not decided on a quick reply yet");
    }, POLL);
    expect((await messages(desktop, threadId)).find((message) => message.id === asked.body.message.id)?.quickReply).toBeUndefined();
  }, 90_000);
});
