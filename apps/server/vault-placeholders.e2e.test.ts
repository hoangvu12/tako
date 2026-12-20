import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { runControlDusk } from "../../scripts/control-dusk.ts";
import type { HomeView } from "../../packages/shared/home.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";

const TESTING = join(dirname(fileURLToPath(import.meta.url)), "testing");
const TOKEN_MARKER = "FAKET60TOKENMARKER";
const PASSWORD_MARKER = "FAKET60PASSWORDMARKER";
const TOKEN = `fake-token-${TOKEN_MARKER}-0000`;
const PASSWORD = `fake-pass-${PASSWORD_MARKER}-0000`;
const PASTED_USERNAME = "pasted.player";
const PASTED_PASSWORD = `fake pasted "FAKET60PASTEDMARKER" 0000`;
const USERNAME = "person@example.test";
const CAPABILITY_KEY = "vault-placeholders-fixture-capability-key";
const PLACEHOLDER = /⟦dusk:[A-Z0-9_]+:[0-9a-f]{16}⟧/gu;
const MASK = "••••••";

let root = "";
let engine = "";
let unsearchedDir = "";
let fakeWinuse = "";
let linked: LinkedServers;
let serverA: LinkedServer;
let laptopC: LinkedServer;
type Bot = { id: string; threadId: string; name: string };
const bots = {} as Record<"atlas" | "hermes" | "vega" | "orion" | "rook", Bot>;
const file = (name: string) => join(engine, name);

async function api<T = any>(server: LinkedServer, path: string, init: { method?: string; body?: unknown; token?: string } = {}): Promise<{ status: number; body: T }> {
  const response = await fetch(`${server.url}${path}`, {
    method: init.method ?? (init.body === undefined ? "GET" : "POST"),
    headers: { "content-type": "application/json", ...(init.token ? { authorization: `Bearer ${init.token}` } : {}) },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
  return { status: response.status, body: await response.json().catch(() => null) as T };
}

const messages = async (bot: Bot): Promise<any[]> => (await api(laptopC, `/api/threads/${bot.threadId}/messages?limit=500`)).body.messages;

async function turn(bot: Bot, text: string): Promise<any[]> {
  const before = (await messages(bot)).length;
  await runControlDusk(["send", "--bot", bot.id, "--task", bot.threadId, "--text", text, "--url", laptopC.url]);
  let rows: any[] = [];
  await until(`${bot.name}'s reply to "${text}"`, async () => {
    await runControlDusk(["wait", "--bot", bot.id, "--task", bot.threadId, "--timeout", "30", "--url", laptopC.url]);
    rows = (await messages(bot)).slice(before);
    return rows.some((row) => row.role === "bot" && row.kind === "text") ? { done: true } : { waitingOn: rows };
  });
  return rows;
}

async function useSecret(bot: Bot, name: string): Promise<string> {
  const minted = await fetch(`${laptopC.url}/api/testing/internal-capability`, {
    method: "POST", headers: { "content-type": "application/json", "x-dusk-test-capability": CAPABILITY_KEY },
    body: JSON.stringify({ botId: bot.id, threadId: bot.threadId }),
  });
  const { token } = await minted.json() as { token: string };
  const issued = await api<{ placeholder: string }>(laptopC, "/api/internal/use-secret", { body: { name }, token });
  expect(issued.status).toBe(200);
  return issued.body.placeholder;
}

const usedLine = (bot: Bot, secret: string) => `🔑 ${bot.name} used ${secret} on ${laptopC.host}`;
const keyLines = (rows: any[]) => rows.filter((row) => row.kind === "activity" && String(row.tool?.name).startsWith("🔑")).map((row) => row.tool.name);
const lastShell = () => readFileSync(file("shell.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line) as { command: string; output: string }).at(-1)!;
const receiving = (name: string) => `printf %s "$GH_TOKEN" > '${join(unsearchedDir, name)}'; echo "token is $GH_TOKEN"`;
const ABSOLUTE_SH = "/bin/sh";
const callBash = (command: string) => writeFileSync(file("tool-calls.json"), JSON.stringify([{ name: "Bash", input: { command } }]));

async function until(what: string, check: () => Promise<{ done: true } | { waitingOn: unknown }>): Promise<void> {
  for (const deadline = Date.now() + 60_000; ;) {
    const answer = await check();
    if ("done" in answer) return;
    if (Date.now() > deadline) throw new Error(`${what} timed out waiting on ${JSON.stringify(answer.waitingOn)}; see ${laptopC.logPath} and ${serverA.logPath}`);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

function readUnlessRenamedAway(path: string): string {
  try {
    return readFileSync(path).toString("latin1");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw error;
  }
}

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name));
}

describe.skipIf(process.platform === "win32")("Vault secrets by placeholder", () => {
  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), "dusk-placeholders-"));
    engine = join(root, "engine");
    unsearchedDir = join(root, "received");
    const bin = join(root, "bin");
    fakeWinuse = join(bin, "winuse");
    for (const dir of [engine, unsearchedDir, bin]) mkdirSync(dir);
    writeFileSync(join(bin, "winuse"), `#!/bin/sh\nfor arg in "$@"; do printf '%s\\n' "$arg" >> '${join(unsearchedDir, "winuse.log")}'; done\n`, { mode: 0o755 });
    linked = await launchLinkedServers(["server-a", "laptop-c"], {
      pathFirst: bin,
      env: { DUSK_TEST_INTERNAL_CAPABILITY_KEY: CAPABILITY_KEY, DUSK_SAVED_SECRETS_KEY_FILE: join(root, "saved-secrets.key") },
      instances: {
        claude: { driver: "claudeAgent", displayName: "Fixture Claude", config: { cli: join(TESTING, "fake-claude-cli.ts") }, environment: {
          FAKE_CLAUDE_TOOL_RESULTS: file("tool-results.jsonl"),
          FAKE_CLAUDE_TOOL_CALLS_FILE: file("tool-calls.json"), FAKE_CLAUDE_RUN_BASH: "1", FAKE_CLAUDE_SHELL_LOG: file("shell.jsonl"),
          FAKE_CLAUDE_DUMP: file("claude-dump.json"),
        } },
        codex: { driver: "codex", displayName: "Fixture Codex", config: { cli: join(TESTING, "fake-codex-app-server.ts"), fullAuto: true }, environment: {
          FAKE_CODEX_COMMAND_FILE: file("codex-command.sh"), FAKE_CODEX_RUN_COMMAND: "1", FAKE_CODEX_DUMP: file("codex-dump.json"),
        } },
        pi: { driver: "piAgent", displayName: "Fixture Pi", config: { cli: join(TESTING, "fake-pi-cli.ts"), fullAuto: true }, environment: {
          FAKE_PI_MODE: "command", FAKE_PI_COMMAND_FILE: file("pi-command.sh"), FAKE_PI_DUMP: file("pi-dump.jsonl"),
        } },
      },
    });
    [serverA, laptopC] = linked.servers as [LinkedServer, LinkedServer];
    expect((await api(laptopC, "/api/home", { method: "PUT", body: { home: serverA.id } })).status).toBe(200);
    await until("Home is reachable", async () => {
      const home = (await api<HomeView>(laptopC, "/api/home")).body;
      return home.reachable ? { done: true } : { waitingOn: home };
    });
    const create = async (name: string, instanceId: string, model: string, settings: Record<string, unknown> = {}): Promise<Bot> => {
      const { bot } = (await api(laptopC, "/api/bots", { body: { name, modelSelection: { instanceId, model }, settings } })).body;
      expect(bot?.id, laptopC.logPath).toBeTruthy();
      return { id: bot.id, threadId: bot.threadId, name };
    };
    bots.atlas = await create("Atlas", "claude", "claude-sonnet-5");
    bots.hermes = await create("Hermes", "claude", "claude-sonnet-5");
    bots.vega = await create("Vega", "codex", "fake-model");
    bots.orion = await create("Orion", "pi", "ollama-cloud/glm-5.2");
    bots.rook = await create("Rook", "claude", "claude-sonnet-5", { approvalMode: "full" });
    const owners = [bots.atlas.id, bots.vega.id, bots.orion.id];
    await until("Home keeps the token", async () => {
      const saved = await api(serverA, "/api/saved-secrets", { body: { label: "GITHUB_TOKEN", bots: owners, value: TOKEN } });
      return saved.status === 200 ? { done: true } : { waitingOn: saved };
    });
    expect((await api(serverA, "/api/logins", { body: { site: "example.test", username: USERNAME, password: PASSWORD, bots: "all" } })).status).toBe(201);
  }, 180_000);

  afterAll(async () => {
    await linked?.close();
    if (root) await removeTempDir(root);
  }, 60_000);

  it("types a saved login through winuse by placeholders: winuse gets the password, the bot only the placeholder", async () => {
    writeFileSync(file("tool-calls.json"), JSON.stringify([
      { server: "agents", name: "use_secret", input: { name: "example.test", field: "username" } },
      { server: "agents", name: "use_secret", input: { name: "example.test", field: "password" } },
    ]));
    await turn(bots.atlas, "Sign in to example.test on my laptop");
    const [user, password] = [...new Set(readFileSync(file("tool-results.jsonl"), "utf8").match(PLACEHOLDER))] as [string, string];
    expect(user).toMatch(/^⟦dusk:EXAMPLE_TEST_LOGIN_USERNAME:/u);
    expect(password).toMatch(/^⟦dusk:EXAMPLE_TEST_LOGIN_PASSWORD:/u);
    const command = `tako-secret winuse type "${user}" && tako-secret winuse press Tab && tako-secret winuse type "${password}" && tako-secret winuse press Enter`;
    callBash(command);
    const rows = await turn(bots.atlas, "Go on");
    expect(readFileSync(join(unsearchedDir, "winuse.log"), "utf8").split("\n").filter(Boolean)).toEqual(["type", USERNAME, "press", "Tab", "type", PASSWORD, "press", "Enter"]);
    expect(lastShell()).toEqual({ command, output: "" });
    expect(keyLines(rows)).toEqual([usedLine(bots.atlas, "example.test login"), usedLine(bots.atlas, "example.test login")]);
  }, 90_000);

  it("signs in to a desktop app on another device: run_command there types the saved login through tako-secret winuse, the bot sees only placeholders", async () => {
    writeFileSync(file("tool-calls.json"), JSON.stringify([
      { server: "agents", name: "use_secret", input: { name: "example.test", field: "username" } },
      { server: "agents", name: "use_secret", input: { name: "example.test", field: "password" } },
    ]));
    await turn(bots.rook, "Sign in to the example.test app on server-a");
    const [user, password] = [...new Set(readFileSync(file("tool-results.jsonl"), "utf8").trim().split("\n").slice(-2).join("\n").match(PLACEHOLDER))] as [string, string];
    expect(user).toMatch(/^⟦dusk:EXAMPLE_TEST_LOGIN_USERNAME:/u);
    writeFileSync(join(unsearchedDir, "winuse.log"), "");
    const shellEnv = join(unsearchedDir, "device-shell-env"), siblingEnv = join(unsearchedDir, "device-sibling-env"), wrappedEnv = join(unsearchedDir, "device-wrapped-env");
    const command = `/usr/bin/env > '${shellEnv}'; /bin/sh -c /usr/bin/env > '${siblingEnv}' & wait; tako-secret /usr/bin/env "TYPED=${password}" > '${wrappedEnv}' && tako-secret '${fakeWinuse}' type-text 1 --into id:user "${user}" && tako-secret '${fakeWinuse}' type-text 1 --into id:pw "${password}" && tako-secret /usr/bin/printf 'typed %s\\n' "${password}"`;
    writeFileSync(file("tool-calls.json"), JSON.stringify([{ server: "agents", name: "run_command", input: { device: "server-a", command } }]));
    const rows = await turn(bots.rook, "Go on");
    const result = readFileSync(file("tool-results.jsonl"), "utf8").trim().split("\n").at(-1)!;
    expect(result).toContain("Ran on server-a: exit code 0");
    expect(result).toContain(`typed ${MASK}`);
    expect(readFileSync(join(unsearchedDir, "winuse.log"), "utf8").split("\n").filter(Boolean))
      .toEqual(["type-text", "1", "--into", "id:user", USERNAME, "type-text", "1", "--into", "id:pw", PASSWORD]);
    expect(keyLines(rows)).toEqual([usedLine(bots.rook, "example.test login")]);
    for (const seen of [readFileSync(shellEnv, "utf8"), readFileSync(siblingEnv, "utf8")]) {
      expect(seen).toContain("DUSK_PLACEHOLDER_TOKEN=");
      expect(seen).not.toContain(USERNAME);
      expect(seen).not.toContain(PASSWORD_MARKER);
    }
    const wrapped = readFileSync(wrappedEnv, "utf8");
    expect(wrapped).toContain(`TYPED=${MASK}`);
    expect(wrapped).not.toMatch(/^DUSK_PLACEHOLDER_(TOKEN|URL)=/mu);
  }, 90_000);

  it("refuses a run_command on another device whose placeholder does not go through tako-secret, and types nothing", async () => {
    writeFileSync(file("tool-calls.json"), JSON.stringify([{ server: "agents", name: "use_secret", input: { name: "example.test", field: "password" } }]));
    await turn(bots.rook, "Get the password placeholder");
    const password = readFileSync(file("tool-results.jsonl"), "utf8").match(PLACEHOLDER)!.at(-1)!;
    writeFileSync(join(unsearchedDir, "winuse.log"), "");
    writeFileSync(file("tool-calls.json"), JSON.stringify([{ server: "agents", name: "run_command", input: { device: "server-a", command: `winuse type-text 1 "${password}"` } }]));
    const rows = await turn(bots.rook, "Type it");
    expect(readFileSync(file("tool-results.jsonl"), "utf8").trim().split("\n").at(-1)).toContain("does not go through tako-secret");
    expect(readFileSync(join(unsearchedDir, "winuse.log"), "utf8")).toBe("");
    expect(keyLines(rows)).toEqual([]);
  }, 90_000);

  it("saves a login the person pasted as two bare lines and types it from its placeholder", async () => {
    writeFileSync(file("tool-calls.json"), JSON.stringify([
      { server: "agents", name: "request_credential", input: { credential_id: "login", site: "game.test", pasted_as: "game.test" } },
      { server: "agents", name: "use_secret", input: { name: "game.test", field: "password" } },
    ]));
    const rows = await turn(bots.rook, `${PASTED_USERNAME}\n${PASTED_PASSWORD}`);
    expect(rows.filter((row) => row.kind === "secret")).toEqual([]);
    const results = readFileSync(file("tool-results.jsonl"), "utf8").trim().split("\n").slice(-2).join("\n");
    expect(results).toContain("saved the login the person wrote in their message");
    expect(results).not.toContain(PASTED_PASSWORD);
    const password = results.match(PLACEHOLDER)!.at(-1)!;
    expect(password).toMatch(/^⟦dusk:GAME_TEST_LOGIN_PASSWORD:/u);
    writeFileSync(join(unsearchedDir, "winuse.log"), "");
    callBash(`tako-secret winuse type-text 1 "${password}"`);
    await turn(bots.rook, "Type it in");
    expect(readFileSync(join(unsearchedDir, "winuse.log"), "utf8").split("\n").filter(Boolean)).toEqual(["type-text", "1", PASTED_PASSWORD]);
  }, 90_000);

  it("runs a command with a saved token on Claude: the program gets the token, and its output shows ••••••", async () => {
    writeFileSync(file("tool-calls.json"), JSON.stringify([{ server: "agents", name: "use_secret", input: { name: "GITHUB_TOKEN" } }]));
    await turn(bots.atlas, "Get a token placeholder");
    const placeholder = readFileSync(file("tool-results.jsonl"), "utf8").match(PLACEHOLDER)!.at(-1)!;
    expect(placeholder).toMatch(/^⟦dusk:GITHUB_TOKEN:/u);
    const command = `GH_TOKEN="${placeholder}" tako-secret ${ABSOLUTE_SH} -c '${receiving("claude")}'`;
    callBash(command);
    const rows = await turn(bots.atlas, "Use it");
    expect(readFileSync(join(unsearchedDir, "claude"), "utf8")).toBe(TOKEN);
    expect(lastShell()).toEqual({ command, output: `token is ${MASK}\n` });
    expect(keyLines(rows)).toEqual([usedLine(bots.atlas, "GITHUB_TOKEN")]);
    const prompt = JSON.parse(readFileSync(file("claude-dump.json"), "utf8")).systemPrompt as string;
    expect(prompt).toContain(`Saved in the person's Vault for you: "GITHUB_TOKEN", example.test (${USERNAME}) login.`);
  }, 90_000);

  it.each([
    ["Codex", "vega", "codex-command.sh"],
    ["Pi", "orion", "pi-command.sh"],
  ] as const)("runs a command with a saved token on %s: the program gets the token, and its output shows ••••••", async (engineName, key, commandFile) => {
    const bot = bots[key];
    writeFileSync(file(commandFile), `GH_TOKEN="${await useSecret(bot, "GITHUB_TOKEN")}" tako-secret ${ABSOLUTE_SH} -c '${receiving(key)}'`);
    const rows = await turn(bot, `Use the token on ${engineName}`);
    expect(readFileSync(join(unsearchedDir, key), "utf8")).toBe(TOKEN);
    expect(JSON.stringify(rows)).toContain(`token is ${MASK}`);
    expect(keyLines(rows)).toEqual([usedLine(bot, "GITHUB_TOKEN")]);
  }, 90_000);

  it("refuses a placeholder copied into another bot's call and one dusk never issued, and runs nothing", async () => {
    const copied = await useSecret(bots.atlas, "GITHUB_TOKEN");
    for (const [name, placeholder] of [["copied", copied], ["made-up", "⟦dusk:GITHUB_TOKEN:0123456789abcdef⟧"]] as const) {
      callBash(`GH_TOKEN="${placeholder}" tako-secret ${ABSOLUTE_SH} -c '${receiving(name)}'`);
      const rows = await turn(bots.hermes, "Use that token");
      expect(lastShell().output).toContain("unknown or expired secret");
      expect(existsSync(join(unsearchedDir, name))).toBe(false);
      expect(keyLines(rows)).toEqual([]);
    }
  }, 90_000);

  it("leaves ordinary text with dusk: or square brackets untouched", async () => {
    const text = "dusk: [notes] [dusk:GITHUB_TOKEN:0123456789abcdef] ⟦b⟧ dusk:x";
    const command = `tako-secret /usr/bin/printf '%s\\n' '${text}'`;
    callBash(command);
    const rows = await turn(bots.atlas, "Print it");
    expect(lastShell()).toEqual({ command, output: `${text}\n` });
    expect(keyLines(rows)).toEqual([]);
  }, 90_000);

  it("with Home stopped, a placeholder fails with Home is offline and nothing runs", async () => {
    const placeholder = await useSecret(bots.atlas, "GITHUB_TOKEN");
    await serverA.stop();
    await expect.poll(async () => (await api<HomeView>(laptopC, "/api/home")).body.reachable, { timeout: 20_000 }).toBe(false);
    callBash(`GH_TOKEN="${placeholder}" tako-secret ${ABSOLUTE_SH} -c '${receiving("offline")}'`);
    await turn(bots.atlas, "Use it again");
    expect(lastShell().output).toContain("Home is offline");
    expect(existsSync(join(unsearchedDir, "offline"))).toBe(false);
  }, 90_000);

  it("leaves neither value in any transcript, event, log, tool output or engine input", () => {
    const searched = [...filesUnder(dirname(serverA.dataDir)), ...filesUnder(dirname(laptopC.dataDir)), serverA.logPath, laptopC.logPath, ...filesUnder(engine)];
    const holding = (marker: string) => searched.filter((path) => readUnlessRenamedAway(path).includes(marker));
    expect(searched.length).toBeGreaterThan(20);
    expect(holding(TOKEN_MARKER)).toEqual([]);
    expect(holding(PASSWORD_MARKER)).toEqual([]);
  });
});
