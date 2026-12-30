import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";

import { launchVerificationServer } from "../../scripts/control-tako.ts";
import type { LaunchDump } from "./testing/launch-dumps.ts";
import { agentsEnv } from "./testing/mounted-mcp.ts";
import { setMode } from "./testing/permission-mode.ts";

const MESSAGE = "The deck is ready.";

const TO_THE_PERSON = { tool: "mcp__agents__message_person", input: { message: MESSAGE } };
const TO_THE_TEAM = { tool: "mcp__teamchat__send_message", input: { channel: "general", text: MESSAGE } };

it("lets a bot write to the person without a yes, and holds a message to others that the person declined until the person writes again, each yes for one send", async () => {
  const fixture = await launchVerificationServer({ FAKE_CLAUDE_MODE: "hang" });
  const { url, dataDir } = fixture.info;
  const sockets: Socket[] = [];
  const request = async (method: string, path: string, body?: unknown, token?: string) => {
    const response = await fetch(url + path, { method, signal: AbortSignal.timeout(20_000),
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : { origin: url }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() as any };
  };
  const api = async (method: string, path: string, body?: unknown) => {
    const answer = await request(method, path, body);
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
    return answer.body;
  };
  try {
    const bot = (await api("POST", "/api/bots", { name: "Declined message fixture", modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } })).bot;
    const thread = `/api/threads/${bot.threadId}`;
    const rows = async (): Promise<any[]> => (await api("GET", `${thread}/messages?limit=100`)).messages;
    const delivered = async () => (await rows()).filter((row) => row.inbox?.kind === "message").map((row) => row.text);
    const respond = (requestId: string, behavior: "allow" | "deny") => api("POST", `${thread}/respond`, { requestId, behavior });
    const stop = async () => {
      await api("POST", `/api/bots/${bot.id}/interrupt`, { threadId: bot.threadId });
      await expect.poll(async () => (await api("GET", "/api/bots")).bots.find((row: any) => row.id === bot.id).busy, { timeout: 10_000 }).toBe(false);
    };
    const personWrites = async (text: string) => {
      const dump = join(dataDir, "fake-claude-dump.json");
      rmSync(dump, { force: true });
      await api("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text });
      await expect.poll(() => existsSync(dump), { timeout: 15_000 }).toBe(true);
      const launch = JSON.parse(readFileSync(dump, "utf8")) as LaunchDump;
      const token = agentsEnv(launch.mcpConfig!.mcpServers.agents).TAKO_COMMS_TOKEN!;
      const engineAsks = async ({ tool, input }: { tool: string; input: object }, answer?: "allow" | "deny") => {
        const socket = connect(launch.askSocket!);
        sockets.push(socket);
        const id = randomUUID();
        const reply = new Promise<any>((resolve, reject) => {
          socket.once("error", reject);
          socket.once("data", (chunk) => resolve(JSON.parse(String(chunk).split("\n")[0]!)));
        });
        const card = async () => (await rows()).find((row) => row.card?.requestId === id)?.card;
        socket.write(JSON.stringify({ t: "ask", id, tool, input }) + "\n");
        if (answer) {
          await expect.poll(card, { timeout: 10_000 }).toBeDefined();
          await respond(id, answer);
        }
        const { behavior, message } = await reply;
        return { behavior, wasAsked: await card() !== undefined, ...(behavior === "deny" && !answer ? { reason: message } : {}) };
      };
      return { engineAsks, send: () => request("POST", "/api/internal/people/message", { message: MESSAGE }, token) };
    };

    await setMode(url, "supervised");
    const first = await personWrites("Tell me when the deck is ready.");
    expect(await first.engineAsks(TO_THE_PERSON)).toEqual({ behavior: "allow", wasAsked: false });
    expect((await first.send()).status).toBe(200);
    expect(await delivered()).toEqual([MESSAGE]);

    expect(await first.engineAsks(TO_THE_TEAM, "deny")).toEqual({ behavior: "deny", wasAsked: true });
    const held = await first.engineAsks(TO_THE_TEAM);
    expect(held).toMatchObject({ behavior: "deny", wasAsked: false });
    expect(held.reason).toContain("the person already said no to this exact message");
    await stop();

    const second = await personWrites("Thanks, go on.");
    expect(await second.engineAsks(TO_THE_TEAM, "allow")).toEqual({ behavior: "allow", wasAsked: true });
    expect(await second.engineAsks(TO_THE_TEAM, "deny")).toEqual({ behavior: "deny", wasAsked: true });
    await stop();

    await setMode(url, "full");
    const third = await personWrites("What else is new?");
    expect((await third.send()).status).toBe(200);
    expect(await delivered()).toEqual([MESSAGE, MESSAGE]);
    await stop();
  } finally {
    for (const socket of sockets) socket.destroy();
    await fixture.close();
  }
}, 90_000);
