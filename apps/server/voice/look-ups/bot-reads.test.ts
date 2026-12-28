import { createServer } from "node:http";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { agentsServerEnv } from "../../agents-turn.ts";
import { APP_TOOLS } from "../../app-door/tools.ts";
import { availableTools } from "../../drivers/agents-catalog.ts";
import { EMAIL_TOOLS } from "../../email/tools.ts";
import { createBotReads } from "./bot-reads.ts";
import { agentsDoor, type ReadingDoor } from "./doors.ts";

const CALL = { botId: "b1", threadId: "t1" };
const stops: Array<() => void> = [];
afterEach(() => { for (const stop of stops.splice(0)) stop(); });

async function botWith({ scope, answer = "{}" }: { scope?: object; answer?: string } = {}) {
  const asked: string[] = [];
  let open = 0;
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk: Buffer) => { body += chunk; });
    request.on("end", () => {
      asked.push(`${request.method} ${request.url} ${body}`);
      response.end(answer);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  stops.push(() => server.close());
  const { port } = server.address() as { port: number };
  const env = agentsServerEnv({ threadId: "t1", bot: { id: "b1" }, host: { skillAuthoring: true, voiceNotes: true, x: true, research: true, devices: true, browser: true } }, { generation: "call", depth: 0, skillAuthoring: true }, () => "pass", `http://127.0.0.1:${port}`);
  const reads = createBotReads(() => [agentsDoor({ env, scope, pass: () => { open += 1; return { env, end: () => { open -= 1; } }; } })]);
  return { asked, passesOpen: () => open, names: () => reads.tools(CALL).map(({ name }) => name), tools: () => reads.tools(CALL), looksUp: (name: string, args: unknown = {}) => reads.answer({ name, args }, CALL) };
}

const doorThat = (answer: ReadingDoor<unknown>["call"]) => createBotReads(() => [{ tools: [{ name: "list_bots", description: "List the bots.", inputSchema: { type: "object", properties: {} } }], call: answer }]);

const EVERYTHING = availableTools({ skillAuthoring: true, voiceNotes: true, xResearch: true, research: true, memoryEnabled: true, readsOtherChats: true, chief: true, botId: "b1", tako: true, pageReader: true, devices: true, builtInBrowser: true, scripts: true });

describe("what the voice looks up with its bot's own tools", () => {
  it("is offered the bot's look-ups and runs none of the tools that do something", async () => {
    const bot = await botWith(), offered = bot.names();
    expect(offered).toEqual(expect.arrayContaining(["list_bots", "get_bot", "list_threads", "session_search", "recall_memory", "web_search_many", "read_pages", "x_search", "read_file"]));
    const others = [...EVERYTHING, ...APP_TOOLS, ...EMAIL_TOOLS].map(({ name }) => name).filter((name) => !offered.includes(name));
    expect(others).toEqual(expect.arrayContaining(["set_status", "send_message", "submit_output", "tako_action", "coordinate_bots", "memory_update", "vault_contact", "research_call", "EMAIL_SEND_MESSAGE"]));
    for (const name of [...others, "create_trigger", "delegate", "constructor"]) expect(await bot.looksUp(name, { text: "hello" }), name).toContain("Nothing was done");
    expect(bot.asked).toEqual([]);
  });

  it("changes nothing with a look-up: each reaches the server only to read", async () => {
    const bot = await botWith();
    const given = { id: "a1", bot_id: "b2", bot: "b2", thread_id: "t2", path: "/bot/person", query: "sam", name: "sam", queries: ["boats"], job: "boats", document_id: "d1", design_id: "d1", trigger_id: "r1", assignment_id: "a1" };
    for (const { name, parameters } of bot.tools()) {
      if (name === "read_pages") continue;
      await bot.looksUp(name, Object.fromEntries(Object.entries(given).filter(([field]) => field in parameters.properties)));
    }
    expect(bot.asked.length).toBeGreaterThan(10);
    const posts = bot.asked.flatMap((one) => {
      const [method, path = "", ...body] = one.split(" ");
      return method === "GET" || /\/(x|research)\//.test(path) ? [] : [[path.replace("/api/internal/", ""), JSON.parse(body.join(" ")).action]];
    });
    expect(posts.toSorted()).toEqual([["designs", "read"], ["document-text", undefined], ["tako-manage", undefined], ["tracked-tasks", "list"], ["worker-threads", "read"]]);
    expect(bot.passesOpen()).toBe(0);
  });

  it("neither offers nor passes on a field with which a look-up writes a file, waits or shows a secret address", async () => {
    const bot = await botWith();
    const fields = bot.tools().flatMap(({ parameters }) => Object.keys(parameters.properties));
    expect(fields).not.toEqual(expect.arrayContaining(["wait_ms"]));
    expect(fields).not.toEqual(expect.arrayContaining(["export_as"]));
    expect(fields).not.toEqual(expect.arrayContaining(["include_address"]));
    await bot.looksUp("list_documents", { document_id: "d1", export_as: "pdf" });
    await bot.looksUp("trigger_info", { action: "list", include_address: true });
    expect(bot.asked.length).toBeGreaterThan(0);
    expect(bot.asked.join("\n")).not.toMatch(/pdf|include_?address/i);
  });

  it("keeps to what the person lets this bot use", async () => {
    const bot = await botWith({ scope: { deny: ["mcp:agents:list_bots"] } });
    expect(bot.names()).not.toContain("list_bots");
    expect(bot.names()).toContain("get_bot");
    expect(await bot.looksUp("list_bots")).toContain("Nothing was done");
    expect(bot.asked).toEqual([]);
  });

  it("is described in a few words, with fields every voice service takes", async () => {
    const plain = (schema: any): void => {
      expect(Object.keys(schema).filter((key) => !["type", "description", "enum", "items", "properties", "required"].includes(key))).toEqual([]);
      expect(typeof schema.type).toBe("string");
      if (schema.items) plain(schema.items);
      for (const field of Object.values(schema.properties ?? {})) plain(field);
    };
    const tools = (await botWith()).tools();
    for (const { name, description, parameters } of tools) {
      expect(description.length, name).toBeGreaterThan(20);
      expect(description.length).toBeLessThanOrEqual(200);
      plain(parameters);
    }
    expect(JSON.stringify(tools).length).toBeLessThan(16_000);
  });

  it("asks for the input again when it cannot be read", async () => {
    const bot = await botWith();
    expect(await bot.looksUp("list_bots", "{bot:")).toContain("could not be read");
    expect(bot.asked).toEqual([]);
  });

  it("answers in what can be spoken: cut when long, and without a key", async () => {
    const key = `sk-ant-api03-${"a1B2c3D4".repeat(10)}`;
    expect(await doorThat(async () => `The spare key is ${key}`).answer({ name: "list_bots", args: {} }, CALL)).not.toContain(key);
    const long = await doorThat(async () => "word ".repeat(5_000)).answer({ name: "list_bots", args: {} }, CALL);
    expect(long.length).toBeLessThanOrEqual(4_000);
    expect(long).toContain("left out");
  });

  it("gives up on a look-up that takes too long, and ends it", async () => {
    vi.useFakeTimers();
    stops.push(() => vi.useRealTimers());
    let ended = false;
    const looks = doorThat((_name, _args, { signal }) => new Promise(() => { signal.addEventListener("abort", () => { ended = true; }); })).answer({ name: "list_bots", args: {} }, CALL);
    const failed = expect(looks).rejects.toThrow("too long");
    await vi.advanceTimersByTimeAsync(8_000);
    await failed;
    expect(ended).toBe(true);
  });
});
