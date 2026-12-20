import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { ensureDirs } from "../config.ts";
import type { ProviderInstance } from "../contracts.ts";
import { withScratchFolders } from "../scratch-folders.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { recordEvents } from "../testing/events.ts";
import { GrokAgentDriver } from "./acp/grok.ts";
import { createOpenCodeDriver } from "./acp/opencode-go.ts";
import { ClaudeDriver } from "./claude.ts";
import { CodexDriver } from "./codex.ts";

const TESTING = join(dirname(fileURLToPath(import.meta.url)), "..", "testing");
const FAKE_ACP = join(TESTING, "fake-acp-cli.ts");
const FAKE_CLAUDE = join(TESTING, "fake-claude-cli.ts");
const FAKE_CODEX = join(TESTING, "fake-codex-app-server.ts");
const BOT = "bot-a";

let scratch: string;
let root: string;
let instance: ProviderInstance | undefined;

beforeEach(() => {
  ensureDirs();
  for (const cli of [FAKE_ACP, FAKE_CLAUDE, FAKE_CODEX]) chmodSync(cli, 0o755);
  scratch = mkdtempSync(join(tmpdir(), "dusk-turn-scratch-"));
  root = join(scratch, "takodachi-scratch");
});

afterEach(async () => {
  await instance?.dispose?.();
  instance = undefined;
  await removeTempDir(scratch);
});

async function turnEnv(created: ProviderInstance, threadId: string, dump: string): Promise<Record<string, string | undefined>> {
  instance = withScratchFolders(created, root);
  const recorder = recordEvents(instance.adapter);
  const { turnId } = await instance.adapter.sendTurn({ threadId, botId: BOT, text: "go" });
  await recorder.until((event) => event.type === "turn.completed" && event.turnId === turnId);
  return (JSON.parse(readFileSync(dump, "utf8")) as { env: Record<string, string | undefined> }).env;
}

function expectScratchTemp(env: Record<string, string | undefined>, threadId: string): void {
  const folder = join(root, BOT, threadId);
  expect(existsSync(folder)).toBe(true);
  expect({ TMPDIR: env.TMPDIR, TEMP: env.TEMP, TMP: env.TMP }).toEqual({ TMPDIR: folder, TEMP: folder, TMP: folder });
}

const linuxOrMac = describe.skipIf(process.platform === "win32");

linuxOrMac("a turn's engine gets its conversation's scratch folder as its temp folder", () => {
  it("Claude", async () => {
    const dump = join(scratch, "claude.json");
    const created = await ClaudeDriver.create({
      instanceId: "claude-scratch", displayName: "Claude", environment: { FAKE_CLAUDE_DUMP: dump }, enabled: true,
      config: { cli: FAKE_CLAUDE, permissionMode: "acceptEdits" },
    });
    expectScratchTemp(await turnEnv(created, "claude-thread", dump), "claude-thread");
  });

  it("Codex, with no app server shared by two conversations in one folder", async () => {
    const dump = join(scratch, "codex.json");
    const folder = join(scratch, "project");
    mkdirSync(folder);
    instance = withScratchFolders(await CodexDriver.create({
      instanceId: "codex-scratch", displayName: "Codex", enabled: true, config: { cli: FAKE_CODEX, fullAuto: false },
      environment: { HOME: scratch, CODEX_HOME: join(scratch, ".codex"), FAKE_CODEX_DUMP: dump, FAKE_CODEX_DUMP_TURNS_ONLY: "1" },
    }), root);
    const recorder = recordEvents(instance.adapter);
    for (const threadId of ["codex-first", "codex-second"]) {
      const { turnId } = await instance.adapter.sendTurn({ threadId, botId: BOT, text: "go", cwd: folder });
      await recorder.until((event) => event.type === "turn.completed" && event.turnId === turnId);
      expectScratchTemp((JSON.parse(readFileSync(dump, "utf8")) as { env: Record<string, string | undefined> }).env, threadId);
    }
  });

  it("Grok", async () => {
    const dump = join(scratch, "grok.json");
    const created = await GrokAgentDriver.create({
      instanceId: "grok-scratch", displayName: "Grok", environment: { FAKE_ACP_DUMP: dump }, enabled: true, config: { cli: FAKE_ACP, fullAuto: false },
    });
    expectScratchTemp(await turnEnv(created, "grok-thread", dump), "grok-thread");
  });

  it("keeps a temp folder the engine's own settings chose", async () => {
    const dump = join(scratch, "own-temp.json");
    const ownTemp = join(scratch, "own-temp");
    const created = await GrokAgentDriver.create({
      instanceId: "grok-own-temp", displayName: "Grok", environment: { FAKE_ACP_DUMP: dump, TMPDIR: ownTemp }, enabled: true, config: { cli: FAKE_ACP, fullAuto: false },
    });
    const env = await turnEnv(created, "own-temp-thread", dump);
    expect(env.TMPDIR).toBe(ownTemp);
    expect(env.TEMP).toBe(process.env.TEMP);
  });

  it("leaves an OpenCode process that several conversations share on the system temp folder", async () => {
    const dump = join(scratch, "opencode.json");
    const created = await createOpenCodeDriver(async () => ({ default: "opencode-go/minimax-m3", options: [{ id: "opencode-go/minimax-m3", label: "MiniMax" }] })).create({
      instanceId: "opencode-scratch", displayName: "OpenCode", environment: { FAKE_ACP_DUMP: dump }, enabled: true, config: { cli: FAKE_ACP, fullAuto: false },
    });
    const env = await turnEnv(created, "opencode-thread", dump);
    expect(env.TMPDIR).toBe(process.env.TMPDIR);
    expect(env.TEMP).toBe(process.env.TEMP);
  });
});
