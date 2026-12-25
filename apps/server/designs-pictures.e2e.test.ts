import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import { runControlTako } from "../../scripts/control-tako.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { type FakeOpenAIProvider, sseText, startFakeOpenAIProvider } from "./testing/fake-openai-provider.ts";
import { agentsEnv, connectMcp, type McpMount } from "./testing/mounted-mcp.ts";
import { launchRestartableServer, type RestartableServer } from "./testing/restartable-server.ts";

type Bot = { id: string; threadId: string };
type Content = { type: string; text?: string; mimeType?: string; data?: string };
type Answer = { text: string; images: Buffer[]; isError: boolean };
type Call = (tool: "draw_design" | "read_design", args: Record<string, unknown>) => Promise<Answer>;

const POLL = { timeout: 40_000 };
const testing = (file: string) => fileURLToPath(new URL(`./testing/${file}`, import.meta.url));
const mounts = join(mkdtempSync(join(tmpdir(), "designs-pictures-")), "acp");

const POSTER = `const id = Insert("canvas", { type: "frame", name: "Poster", width: 300, height: 200, children: [
  { type: "text", name: "Title", text: "Extraordinarily", fontSize: 40, width: 120 }] });
TakeScreenshot(id);`;
const TITLE_WARNING = /\nWarnings:\n- text "Title" \(\w+\) needs \d+ px of width, and has 120 px\.\n/;

let server: RestartableServer, provider: FakeOpenAIProvider;

function answerWithOneDrawing({ body }: { body: Record<string, any> }) {
  const useTool = body.tools?.map((tool: any) => tool.function.name).find((name: string) => name.endsWith("use_tool"));
  if (!useTool || body.messages.some((message: any) => message.role === "tool")) return { stream: sseText("The poster is drawn.") };
  const call = { index: 0, id: "draw", type: "function", function: { name: useTool, arguments: JSON.stringify({ name: "draw_design", arguments: { name: "Fair", code: POSTER } }) } };
  return { stream: [`data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [call] }, finish_reason: "tool_calls" }] })}\n\n`, "data: [DONE]\n\n"] };
}

beforeAll(async () => {
  provider = await startFakeOpenAIProvider(answerWithOneDrawing, [{ id: "sees", input_modalities: ["text", "image"] }, { id: "reads", input_modalities: ["text"] }]);
  server = await launchRestartableServer({ instances: {
    claude: { driver: "claudeAgent", displayName: "Shows images", environment: { FAKE_CLAUDE_MODE: "hang" }, config: { cli: testing("fake-claude-cli.ts") } },
    acp: { driver: "customAcp", displayName: "May not show images", environment: { FAKE_ACP_MODE: "echo-gated", FAKE_ACP_GATE_FILE: `${mounts}.never`, FAKE_ACP_DUMP: mounts },
      config: { cli: `${JSON.stringify(process.execPath)} --experimental-strip-types ${JSON.stringify(testing("fake-acp-cli.ts"))}` } },
  } });
  await api("PATCH", "/api/config", { openaiCompat: { key: "synthetic-fixture-key", url: `${provider.origin}/v1`, model: "sees" } });
  await api("POST", "/api/instances/openaiCompat/refresh-models", {});
}, 90_000);
afterAll(async () => {
  await server?.close();
  await provider?.close();
  await removeTempDir(join(mounts, ".."));
});

async function api(method: string, path: string, body?: unknown, expected = 200): Promise<any> {
  const response = await fetch(server.url + path, {
    method, headers: { "content-type": "application/json", origin: server.url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const answer = await response.json();
  expect(response.status, `${method} ${path}: ${JSON.stringify(answer)}`).toBe(expected);
  return answer;
}

async function askToDraw(name: string, engine: string, model: string): Promise<Bot> {
  const { bot } = await api("POST", "/api/bots", { name }, 201);
  await runControlTako(["set-model", "--bot", bot.id, "--instance", engine, "--model", model, "--url", server.url]);
  await api("POST", `/api/bots/${bot.id}/messages`, { text: "Draw a poster.", threadId: bot.threadId }, 202);
  return bot;
}

const readJson = (file: string): any => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null);

function claudeMount(bot: Bot): McpMount | null {
  const mount = readJson(join(server.dataDir, "fake-claude-dump.json"))?.mcpConfig.mcpServers.agents;
  return agentsEnv(mount).TAKO_BOT_ID === bot.id ? mount : null;
}

function acpMount(bot: Bot): McpMount | null {
  const mount = readJson(`${mounts}.mcp.${bot.id}.json`)?.find((one: { name: string }) => one.name === "agents");
  return mount ? { ...mount, env: Object.fromEntries(mount.env.map(({ name, value }: { name: string; value: string }) => [name, value])) } : null;
}

async function withTools<T>(mountOf: () => McpMount | null, use: (call: Call) => Promise<T>): Promise<T> {
  await expect.poll(mountOf, POLL).not.toBeNull();
  const tools = connectMcp(mountOf()!);
  try {
    await tools.request("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "fixture", version: "1" } });
    return await use(async (name, args) => {
      const { content, isError } = (await tools.request("tools/call", { name, arguments: args })).result!;
      const [said, ...images] = content as Content[];
      expect(images.every(({ type, mimeType }) => type === "image" && mimeType === "image/png")).toBe(true);
      return { text: said!.text!, images: images.map(({ data }) => Buffer.from(data!, "base64")), isError: Boolean(isError) };
    });
  } finally {
    await tools.close();
  }
}

const sizeOf = (png: Buffer) => [png.readUInt32BE(16), png.readUInt32BE(20)];
const idOf = ({ text }: Answer) => /\((dsg_[0-9a-f]{8})\)/.exec(text)![1]!;

it("answers a block with its warnings and the pictures it asked for, and shows them again when read", async () => {
  const bot = await askToDraw("Ada", "claude", "claude-sonnet-5");
  await withTools(() => claudeMount(bot), async (call) => {
    const drawn = await call("draw_design", { name: "Fair", code: POSTER });
    expect(drawn.text).toMatch(/^"Fair" \(dsg_\w+\) is now at revision 1\.\n/);
    expect(drawn.text).toMatch(TITLE_WARNING);
    expect(drawn.text).toMatch(/\nPicture 1: Screen "Poster" \(\w+\), 300 x 200, at 2\.00 times its size\.$/);
    expect(drawn.images.map(sizeOf)).toEqual([[600, 400]]);

    const design = idOf(drawn);
    const whole = await call("read_design", { design, show: "picture" });
    expect(whole.images).toEqual(drawn.images);
    const sizes = await call("read_design", { design, show: "sizes" });
    expect(sizes.text).toMatch(/\n\w+ Screen "Poster" 300 x 200, on the Canvas at 0,0\n {2}\w+ text "Title" "Extraordinarily" 0,0 120 x \d+\n/);
    expect(`${sizes.text}\n`).toMatch(TITLE_WARNING);
    expect(sizes.images).toEqual([]);

    const empty = await call("draw_design", { design, code: `TakeScreenshot(Insert(Get()[0].id, { type: "frame", name: "Line", height: 0 }));` });
    expect(empty).toMatchObject({ isError: false, images: [] });
    expect(empty.text).toMatch(/is now at revision 2\.\n[^]*\nNo picture: frame "Line" \(\w+\) is \d+ x 0, so there is nothing to see\.$/);
  });
}, 120_000);

it("takes another block while a slow picture is made", async () => {
  const bot = await askToDraw("Bea", "claude", "claude-sonnet-5");
  await withTools(() => claudeMount(bot), async (call) => {
    const design = idOf(await call("draw_design", { name: "Slow", code: `
      const sheet = { type: "frame", width: 1000, height: 1000, borderRadius: 300, background: "#29335c03" };
      Insert("canvas", { type: "frame", width: 1000, height: 1000, flexDirection: "column", children: Array.from({ length: 25 }, () => ({ type: "frame", height: 0, children: [sheet] })) });` }));
    const answered: string[] = [];
    const picture = call("draw_design", { design, code: "TakeScreenshot();" }).then(() => answered.push("picture"));
    const block = call("draw_design", { design, code: `Update(Get()[0].id, { name: "First" });` }).then(({ text }) => answered.push(/revision \d/.exec(text)![0]));
    await Promise.all([picture, block]);
    expect(answered).toEqual(["revision 2", "picture"]);
  });
}, 120_000);

it("names a file with the picture where the engine may not show it", async () => {
  const bot = await askToDraw("Cy", "acp", "agent-default");
  await withTools(() => acpMount(bot), async (call) => {
    const { text, images } = await call("draw_design", { name: "Fair", code: POSTER });
    const file = / If you can't see it, open (\/.+\.png)$/.exec(text)![1]!;
    expect(images).toHaveLength(1);
    expect(readFileSync(file)).toEqual(images[0]);
  });
}, 120_000);

it("shows the picture to a model that takes images, and gives any other the warnings without an error", async () => {
  const shownTo = async (model: string): Promise<any[]> => {
    await askToDraw(`Dee ${model}`, "openaiCompat", model);
    const after = () => provider.requests.find(({ body }) => body.model === model && body.messages.some((message: any) => message.role === "tool"));
    await expect.poll(() => Boolean(after()), POLL).toBe(true);
    const { messages } = after()!.body;
    return messages.slice(messages.findIndex((message: any) => message.role === "tool"));
  };
  const [seen, ...pictures] = await shownTo("sees");
  expect(JSON.parse(seen.content)).toMatchObject({ ok: true, result: expect.stringMatching(TITLE_WARNING) });
  expect(pictures.flatMap(({ content }) => content).filter(({ type }) => type === "image_url").map(({ image_url }) => sizeOf(Buffer.from(image_url.url.split(",")[1], "base64")))).toEqual([[600, 400]]);

  const [read, ...more] = await shownTo("reads");
  expect(JSON.parse(read.content)).toMatchObject({ ok: true, result: expect.stringMatching(TITLE_WARNING) });
  expect(JSON.stringify(more)).not.toContain("image_url");
}, 120_000);
