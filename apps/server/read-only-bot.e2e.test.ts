import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import type { WireMessage } from "../../packages/shared/wire.ts";
import { launchVerificationServer } from "../../scripts/control-tako.ts";
import { READ_ONLY_STEP } from "./ask-first.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import type { LinkedServer } from "./testing/linked-servers.ts";
import { setMode } from "./testing/permission-mode.ts";
import { launchScriptedBots, type ScriptedBots } from "./testing/scripted-bots.ts";
import { signInAsPerson } from "./testing/your-computer.ts";

const homeOutsideBefore = process.env.TAKO_VERIFY_HOME_OUTSIDE;
let bots: ScriptedBots, home: LinkedServer, desk: LinkedServer, person: Record<string, string>;

const asPerson = async (method: string, path: string, body: object) => {
  const response = await fetch(`${home.url}/api/${path}`, { method, headers: { "content-type": "application/json", ...person }, body: JSON.stringify(body) });
  expect(response.status, await response.text()).toBeLessThan(300);
};

const apiOf = (url: string) => async (method: string, path: string, body?: object) => {
  const response = await fetch(`${url}/api/${path}`, { method, headers: { origin: url, "sec-fetch-site": "same-origin", "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const said = await response.json() as any;
  expect(response.status, JSON.stringify(said)).toBeLessThan(300);
  return said;
};

beforeAll(async () => {
  process.env.TAKO_VERIFY_HOME_OUTSIDE = "1";
  bots = await launchScriptedBots(["server-a", "desktop-d"], { env: {
    TAKO_SELF_HOSTED: "1", TAKO_TEST_DESKTOP_COMPUTER_USE: "1", TAKO_AGENT_DESKTOP_PATH: join(dirname(fileURLToPath(import.meta.url)), "testing", "fake-agent-desktop.ts"),
  } });
  [home, desk] = bots.servers as [LinkedServer, LinkedServer];
  for (const { dataDir } of bots.servers) mkdirSync(`${dataDir}-home`, { recursive: true });
  person = await signInAsPerson(home.url);
}, 120_000);

afterAll(async () => {
  await bots?.close();
  if (homeOutsideBefore === undefined) delete process.env.TAKO_VERIFY_HOME_OUTSIDE; else process.env.TAKO_VERIFY_HOME_OUTSIDE = homeOutsideBefore;
}, 60_000);

it("looks at a computer the person let it use, and presses, types and opens nothing there", async () => {
  await setMode(home.url, "auto");
  const bot = await bots.bot(home, "Basil");
  await asPerson("PATCH", `bots/${bot.id}`, { approvals: "read-only" });
  const step = (tool: string) => (args: object) => ({ server: "computer", tool, arguments: args, anyOutcome: true });
  const looks = [{ command: "find", name: "Hours" }, { command: "screenshot" }, { command: "list-windows" }, { command: "clipboard-get" }].map(step("desktop_observe"));
  const inputs = [
    { command: "set-value", ref_id: "@s1:e1", value: "closed" }, { command: "clear", ref_id: "@s1:e1" }, { command: "type", ref_id: "@s1:e1", text: "closed" }, { command: "press", combo: "tab" }, { command: "click", ref_id: "@s1:e1" }, { command: "right-click", ref_id: "@s1:e1" },
    { command: "scroll", ref_id: "@s1:e1" }, { command: "launch", app: "Notes" }, { command: "minimize", app: "Notes" }, { command: "clipboard-set", text: "x" }, { command: "clipboard-clear" }, { command: "dismiss-all-notifications" },
  ].map(step("desktop_act"));
  bots.script(bot, { key: "LOOK", match: ["Look at the hours"], timeoutMs: 80_000, reply: "Done.", steps: [{ tool: "select_computer", arguments: { computer: "desktop-d" }, anyOutcome: true }, ...looks, ...inputs] });
  await bots.say(bot, "Look at the hours");
  const open = async () => (await bots.messages(home, bot.threadId)).find(({ card }: WireMessage) => card?.requestId && !card.answered)?.card;
  await expect.poll(open, { timeout: 60_000 }).toBeDefined();
  await asPerson("POST", `threads/${bot.threadId}/respond`, { requestId: (await open())!.requestId, behavior: "allow" });
  await expect.poll(() => bots.ran("LOOK"), { timeout: 80_000 }).toBe(1);

  const told = bots.told("LOOK").slice(1);
  for (const [index, { arguments: args }] of looks.entries()) expect.soft(told[index], JSON.stringify(args)).not.toContain("Read-only");
  for (const [index, { arguments: args }] of inputs.entries()) expect.soft(told[looks.length + index], JSON.stringify(args)).toContain(READ_ONLY_STEP);
  const asked = readFileSync(join(`${desk.dataDir}-home`, ".agent-desktop", "asked.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line).tool);
  expect(asked).toEqual(expect.arrayContaining(["desktop_find", "desktop_screenshot", "desktop_list_windows", "desktop_clipboard_get"]));
  for (const { arguments: { command } } of inputs as { arguments: { command: string } }[]) expect.soft(asked).not.toContain(`desktop_${command.replaceAll("-", "_")}`);
}, 180_000);

it.skipIf(process.platform === "win32")("changes files in its chat's folder, except those its AI engine takes settings from", async () => {
  const fixture = await launchVerificationServer({ FAKE_CLAUDE_MODE: "hang" });
  const { url, dataDir } = fixture.info, api = apiOf(url);
  try {
    const { bot } = await api("POST", "bots", { name: "Basil", modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } });
    await setMode(url, "auto");
    const dump = join(dataDir, "fake-claude-dump.json");
    await api("POST", `bots/${bot.id}/messages`, { threadId: bot.threadId, text: "Keep notes." });
    await expect.poll(() => existsSync(dump), { timeout: 15_000 }).toBe(true);
    const { askSocket } = JSON.parse(readFileSync(dump, "utf8"));
    const folder = join(dataDir, "task-workspaces", bot.id, bot.threadId);
    const write = (file: string) => {
      const id = randomUUID(), socket = connect(askSocket);
      return new Promise<string>((resolve, reject) => {
        socket.once("error", reject).once("data", (line) => { socket.destroy(); resolve(JSON.parse(String(line)).behavior); });
        socket.write(`${JSON.stringify({ t: "ask", id, tool: "Write", input: { file_path: join(folder, file), content: "x" } })}\n`);
      });
    };
    await api("PATCH", `bots/${bot.id}`, { approvals: "read-only" });
    expect(await write("notes.md")).toBe("allow");
    for (const file of [".claude/settings.json", ".mcp.json", "CLAUDE.md", "opencode.json", ".git/hooks/pre-commit"]) expect.soft(await write(file), file).toBe("deny");
    await api("POST", `bots/${bot.id}/interrupt`, { threadId: bot.threadId });
  } finally {
    await fixture.close();
  }
}, 120_000);

it.skipIf(process.platform === "win32")("tells the bot why, on an engine that hears only yes or no", async () => {
  const scratch = mkdtempSync(join(tmpdir(), "tako-read-only-why-")), dump = join(scratch, "codex.json");
  const fixture = await launchVerificationServer({ TAKO_TEST_INSTANCES: JSON.stringify({ codex: {
    driver: "codex", config: { cli: fileURLToPath(new URL("./testing/fake-codex-app-server.ts", import.meta.url)) }, environment: { FAKE_CODEX_MODE: "approval", FAKE_CODEX_DUMP: dump },
  } }) });
  const { url } = fixture.info, api = apiOf(url);
  try {
    const { instances } = await api("GET", "instances");
    const model = instances.find(({ instanceId }: { instanceId: string }) => instanceId === "codex").models.options[0].id;
    const { bot } = await api("POST", "bots", { name: "Basil", modelSelection: { instanceId: "codex", model } });
    await setMode(url, "auto");
    await api("PATCH", `bots/${bot.id}`, { approvals: "read-only" });
    await api("POST", `bots/${bot.id}/messages`, { threadId: bot.threadId, text: "Clear the scratch folder." });
    const steered = () => existsSync(dump) ? JSON.parse(readFileSync(dump, "utf8")).calls.filter(({ method }: { method: string }) => method === "turn/steer").map(({ params }: { params: { input: { text: string }[] } }) => params.input[0]!.text) : [];
    await expect.poll(steered, { timeout: 30_000 }).toEqual([`[Tako app: ${READ_ONLY_STEP}]`]);
  } finally {
    await fixture.close();
    await removeTempDir(scratch);
  }
}, 120_000);
