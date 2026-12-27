import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";

import { launchVerificationServer } from "../../scripts/control-tako.ts";
import type { LaunchDump } from "./testing/launch-dumps.ts";
import { agentsEnv } from "./testing/mounted-mcp.ts";
import { setMode, type TestMode } from "./testing/permission-mode.ts";

const MESSAGE = "The deck is ready.";

it("holds a message the person declined on a new card at Full access, and never asks twice for one approval", async () => {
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
    const level = (mode: TestMode) => setMode(url, mode);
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
      const engineAsks = async (behavior: "allow" | "deny") => {
        const socket = connect(launch.askSocket!);
        sockets.push(socket);
        const id = randomUUID();
        const reply = new Promise<any>((resolve, reject) => {
          socket.once("error", reject);
          socket.once("data", (chunk) => resolve(JSON.parse(String(chunk).split("\n")[0]!)));
        });
        socket.write(JSON.stringify({ t: "ask", id, tool: "mcp__agents__message_person", input: { message: MESSAGE } }) + "\n");
        await expect.poll(async () => (await rows()).some((row) => row.card?.requestId === id), { timeout: 10_000 }).toBe(true);
        await respond(id, behavior);
        expect(await reply).toMatchObject({ behavior });
      };
      return { engineAsks, send: () => request("POST", "/api/internal/people/message", { message: MESSAGE }, token) };
    };
    const openCard = async () => {
      let card: any;
      await expect.poll(async () => {
        card = (await rows()).findLast((row) => row.card?.outboundRequest && !row.card.answered)?.card;
        return card?.title;
      }, { timeout: 5_000 }).toBe("Send on your behalf?");
      return card;
    };

    await level("supervised");
    const first = await personWrites("Tell me when the deck is ready.");
    await first.engineAsks("deny");
    expect((await first.send()).status).toBe(409);
    await stop();

    const second = await personWrites("Thanks, go on.");
    await second.engineAsks("allow");
    expect((await second.send()).status).toBe(200);
    expect(await delivered()).toEqual([MESSAGE]);
    await stop();

    await level("full");
    const third = await personWrites("What else is new?");
    const held = third.send();
    const card = await openCard();
    expect(await delivered()).toEqual([MESSAGE]);
    await respond(card.requestId, "allow");
    expect((await held).status).toBe(200);
    expect(await delivered()).toEqual([MESSAGE, MESSAGE]);

    const repeated = third.send();
    await respond((await openCard()).requestId, "deny");
    expect((await repeated).status).toBe(409);
    expect(await delivered()).toEqual([MESSAGE, MESSAGE]);
    await stop();
  } finally {
    for (const socket of sockets) socket.destroy();
    await fixture.close();
  }
}, 90_000);
