import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";
import { launchVerificationServer } from "../../scripts/control-tako.ts";
import { setMode } from "./testing/permission-mode.ts";

async function working(env: NodeJS.ProcessEnv, text: string) {
  const fixture = await launchVerificationServer(env);
  const { url, dataDir } = fixture.info;
  const api = async (method: string, path: string, body?: unknown, status = 200) => {
    const response = await fetch(url + path, { method, headers: { origin: url, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const result = await response.json() as any;
    expect(response.status, `${method} ${path}: ${JSON.stringify(result)}`).toBe(status);
    return result;
  };
  const bot = (await api("POST", "/api/bots", { name: "Typed yes fixture", modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } }, 201)).bot;
  await setMode(url, "supervised");
  const send = (words: string) => api("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text: words }, 202);
  const messages = async (): Promise<any[]> => (await api("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages;
  await send(text);
  return {
    dataDir, send, messages,
    asked: async (requestId: string) => (await messages()).find((message) => message.card?.requestId === requestId),
    allow: (requestId: string, typedYes: string, status = 200) => api("POST", `/api/threads/${bot.threadId}/respond`, { requestId, behavior: "allow", typedYes }, status),
    close: async () => {
      await api("POST", `/api/bots/${bot.id}/interrupt`, { threadId: bot.threadId });
      await fixture.close();
    },
  };
}

it("lets a typed yes allow the one command it names and shows the line, and nothing else", async () => {
  const turn = await working({ FAKE_CLAUDE_MODE: "hang" }, "Make both folders.");
  const sockets: Socket[] = [];
  try {
    const dump = join(turn.dataDir, "fake-claude-dump.json");
    await expect.poll(() => existsSync(dump), { timeout: 15_000 }).toBe(true);
    const askSocket = JSON.parse(readFileSync(dump, "utf8")).askSocket as string;
    const ask = async (command: string) => {
      const socket = connect(askSocket);
      sockets.push(socket);
      const id = randomUUID();
      const answer = new Promise<unknown>((resolve) => socket.once("data", (chunk) => resolve(JSON.parse(String(chunk).split("\n")[0]!))));
      socket.write(`${JSON.stringify({ t: "ask", id, tool: "Bash", input: { command } })}\n`);
      await expect.poll(async () => Boolean(await turn.asked(id)), { timeout: 10_000 }).toBe(true);
      return { id, answer };
    };
    const first = await ask("mkdir one"), second = await ask("mkdir two");

    await turn.allow(second.id, "yes but only the first one", 400);
    expect((await turn.asked(second.id)).card.answered).toBeUndefined();

    await turn.allow(second.id, "Yes!");
    expect(await second.answer).toMatchObject({ behavior: "allow" });
    const settled = await turn.asked(second.id);
    expect(settled.card.answered).toBe("allow");
    expect((await turn.messages()).findLast((message) => message.role === "user")).toMatchObject({ text: "Yes!", replyToId: settled.id, allowedRequest: true });
    expect((await turn.asked(first.id)).card.answered).toBeUndefined();

    await turn.allow(second.id, "yes", 409);
    expect((await turn.messages()).filter((message) => message.text === "yes")).toEqual([]);
  } finally {
    for (const socket of sockets) socket.destroy();
    await turn.close();
  }
}, 60_000);

it("keeps a purchase waiting for its button whatever the person types", async () => {
  const summary = { merchant: "Acme Kitchen", items: [{ name: "Kettle", quantity: 1, price: "$40.00" }], total: "$40.00" };
  const turn = await working({ FAKE_CLAUDE_MCP_TOOLS: JSON.stringify([{ tool: "confirm_purchase", arguments: { summary } }]) }, "Order the kettle.");
  try {
    const purchase = async () => (await turn.messages()).find((message) => message.card?.purchase)?.card;
    await expect.poll(async () => Boolean(await purchase()), { timeout: 20_000 }).toBe(true);
    const { requestId } = await purchase();
    await turn.allow(requestId, "yes", 409);
    await turn.send("no");
    expect((await purchase()).answered).toBeUndefined();
  } finally {
    await turn.close();
  }
}, 60_000);
