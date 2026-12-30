#!/usr/bin/env -S node --experimental-strip-types
// The tako headless verbs for verifying an isolated fixture. A verb that
// changes something never runs on a server it merely found.
import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, isAbsolute, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs, type ParseArgsOptionsConfig } from "node:util";

import { EXIT, HeadlessError } from "../apps/server/headless/args.ts";
import { runHeadlessCommand } from "../apps/server/headless/main.ts";
import type { handleToolCall, request } from "./mcp-server.ts";
import { fixtureSealingKeyFile, removeTempDir, waitForExit } from "../apps/server/testing/cleanup.ts";
import { nodeOnlyFolder } from "../apps/server/testing/engine-free-path.ts";
import { hostTimeout } from "../apps/server/testing/host-timeout.ts";
import { freePortBlock } from "../apps/server/testing/ports.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
/** Outside the bot name pool, so no suite can plan a bot that collides with the
 * starter. */
export const FIXTURE_STARTER_BOT_NAME = "Fixture Starter";
const FAKE_CLI = join(ROOT, "apps", "server", "testing", "fake-claude-cli.ts");

export class ControlTakoError extends HeadlessError {
  constructor(message: string, hint?: string) {
    super(message, EXIT.failed, hint);
  }
}

export interface ControlTakoDependencies {
  callTool?: typeof handleToolCall;
  request?: typeof request;
  env?: NodeJS.ProcessEnv;
}

export const HELP_UI = `renderer (needs a ui launch handle; every verb takes --ui HANDLE, never discovery):
  node --experimental-strip-types scripts/control-tako.ts ui launch [--entry threads] [--tool-calls JSON] [--script JSON] [--mode happy] [--engine codex]
  ui snapshot --ui HANDLE [--interactive]
  ui click --ui HANDLE (--ref @eN | --name NAME)
  ui type --ui HANDLE (--ref @eN | --name NAME) --text TEXT
  ui press --ui HANDLE --keys KEYS
  ui screenshot --ui HANDLE --out PATH.png
  ui console --ui HANDLE
  ui eval --ui HANDLE --js CODE
  ui flag --ui HANDLE --set features.NAME=VALUE [--dry-run]
  ui wait-settle --ui HANDLE [--timeout 30]
  ui help`;

export const HELP = `control-tako — the tako headless verbs (docs/headless-cli.md), for verifying a fixture

read-only (every verb also takes --url URL):
  doctor
  bots
  models
  messages --bot ID [--task ID] [--limit 30]
  wait --bot ID [--task ID] [--timeout 30] [--for job|turn]
  export --thread ID --out DIR
  events --job THREAD_ID --until-settled

mutating (an explicit --url or TAKO_URL/TAKO_PORT is required):
  new-bot --name NAME [--section TEAM]
  send --bot ID --text TEXT [--task ID] [--dry-run]
  run --bot ID --text TEXT [--wait job|turn|none] [--timeout 5m] [--export DIR]
  interrupt --bot ID [--task ID] [--tree] [--dry-run]
  edit --bot ID --message ID --text TEXT [--task ID] [--dry-run]
  set-model --bot ID --instance ID --model ID [--task ID] [--effort LEVEL] [--dry-run]
  team apply FILE [--dry-run | --check]

${HELP_UI}

isolated fixture:
  node --experimental-strip-types scripts/control-tako.ts launch

Output is JSON. wait defaults to 30 seconds here. launch and ui launch own a temporary fake-engine server until interrupted.`;

const commonOptions = {
  url: { type: "string" },
} satisfies ParseArgsOptionsConfig;

export function parse(
  command: string,
  args: string[],
  options: ParseArgsOptionsConfig = {},
): Record<string, unknown> & { url?: string } {
  try {
    return parseArgs({
      args,
      options: { ...commonOptions, ...options },
      strict: true,
      allowPositionals: false,
    }).values as Record<string, unknown> & { url?: string };
  } catch (error) {
    throw new ControlTakoError(
      error instanceof Error ? error.message : String(error),
      `run control-tako help for the ${command} syntax`,
    );
  }
}

export async function runControlTako(
  argv: string[],
  dependencies: ControlTakoDependencies = {},
): Promise<unknown> {
  const [command = "help", ...args] = argv;
  if (command === "help" || command === "--help" || command === "-h") return HELP;
  if (command === "launch") throw new ControlTakoError("launch is available only from the executable CLI");
  if (command === "ui") return (await import("./testing/control-tako-ui.ts")).runControlTakoUi(args);
  return runHeadlessCommand(argv, {
    env: dependencies.env ?? process.env,
    ...(dependencies.callTool ? { callTool: dependencies.callTool } : {}),
    ...(dependencies.request ? { request: dependencies.request } : {}),
    requireExplicitForMutations: true,
    defaultWaitMs: 30_000,
  });
}

export function verificationHome(parentEnv: NodeJS.ProcessEnv, dataDir: string): string {
  return parentEnv.TAKO_VERIFY_HOME_OUTSIDE === "1" ? `${dataDir}-home` : dataDir;
}

export interface VerificationServer {
  info: { url: string; pid: number; dataDir: string; logPath: string };
  fixtureDumpPath: string;
  child: ChildProcess;
  close(): Promise<void>;
}

/** A temporary home in `dataDir` (beside it, as on a person's computer, with TAKO_VERIFY_HOME_OUTSIDE=1: a workspace
 * backup refuses a home inside the folder it backs up), the fake engine's knobs from `parentEnv`, node on PATH, and
 * nothing else from the parent shell or this machine's CLIs. */
const isInTempFolder = (path: string | undefined): boolean => isAbsolute(path ?? "") && !relative(tmpdir(), path!).startsWith("..");

export function verificationServerEnvironment(parentEnv: NodeJS.ProcessEnv, dataDir: string, port: number): NodeJS.ProcessEnv {
  const childEnv: NodeJS.ProcessEnv = {};
  const platformKeys = new Set(["SYSTEMROOT", "WINDIR", "COMSPEC", "PATHEXT", "LANG", "LC_ALL", "TZ"]);
  for (const [key, value] of Object.entries(parentEnv)) {
    const normalized = key.toUpperCase();
    if (value && platformKeys.has(normalized)) childEnv[normalized] = value;
  }
  if (parentEnv.TAKO_EXTRA_PATH) childEnv.TAKO_EXTRA_PATH = parentEnv.TAKO_EXTRA_PATH;
  const fixtureTemp = join(dataDir, "tmp");
  const home = verificationHome(parentEnv, dataDir);
  Object.assign(childEnv, {
    TAKO_DISABLE_MODEL_CATALOG_FETCH: "1",
    HOME: home,
    USERPROFILE: home,
    APPDATA: join(home, "AppData", "Roaming"),
    LOCALAPPDATA: join(home, "AppData", "Local"),
    XDG_CONFIG_HOME: join(home, ".config"),
    XDG_CACHE_HOME: join(home, ".cache"),
    XDG_DATA_HOME: join(home, ".local", "share"),
    TEMP: fixtureTemp,
    TMP: fixtureTemp,
    TMPDIR: fixtureTemp,
    HERMES_HOME: join(home, ".hermes"),
    TAKO_DATA_DIR: dataDir,
    TAKO_PORT: String(port),
    TAKO_WEBHOOK_PORT: String(port + 1),
    // A caller's FAKE_CLAUDE_MODE overrides this below to drive failure paths.
    FAKE_CLAUDE_MODE: parentEnv.FAKE_CLAUDE_MODE || "happy",
    FAKE_CLAUDE_DUMP: join(dataDir, "fake-claude-dump.json"),
    // POSIX resolves the fake CLI's `#!/usr/bin/env node` shebang through PATH;
    // Windows resolves it through spawnCli without a shell.
    PATH: nodeOnlyFolder(fixtureTemp),
    // Without it the server also scans /opt/homebrew/bin, /usr/local/bin and the
    // login shell's PATH, finding a developer's own engine CLIs that CI lacks.
    TAKO_TEST_SEALED_PATH: "1",
  });
  // The fake engines' knobs are the one thing a caller may script into the child.
  for (const [key, value] of Object.entries(parentEnv)) {
    // FAKE_CLAUDE_DUMP stays the launcher's: assertions read fixtureDumpPath.
    if ((key.startsWith("FAKE_CLAUDE_") || key.startsWith("FAKE_CODEX_TEXT_") || key.startsWith("FAKE_CODEX_COMMAND") || key === "FAKE_ACP_HANG_ON") && key !== "FAKE_CLAUDE_DUMP" && value) childEnv[key] = value;
  }
  // One log line per browser call and preview frame.
  if (parentEnv.TAKO_BROWSER_TIMING === "1") childEnv.TAKO_BROWSER_TIMING = "1";
  for (const key of ["TAKO_CODEX_WARM", "TAKO_QUOTA_SWITCH", "TAKO_DISK_RESERVE_MB", "TAKO_IDLE_COMPACT_AFTER_MS", "TAKO_OUTBOUND_HOLD_MS"]) if (parentEnv[key]) childEnv[key] = parentEnv[key];
  const startingMode = parentEnv.TAKO_DEFAULT_PERMISSION_MODE ?? process.env.TAKO_DEFAULT_PERMISSION_MODE;
  if (startingMode) childEnv.TAKO_DEFAULT_PERMISSION_MODE = startingMode;
  // OpenAI-compatible chat engines' retry waits, scaled down so a fixture provider's rate limit fails in milliseconds.
  if (/^0?\.\d+$/.test(parentEnv.FAKE_CHAT_RETRY_SCALE ?? "")) childEnv.FAKE_CHAT_RETRY_SCALE = parentEnv.FAKE_CHAT_RETRY_SCALE;
  // The built-in voice's downloaded models, so a fixture with a throwaway home does not fetch them again.
  if (parentEnv.TAKO_VOICE_MODELS_DIR) childEnv.TAKO_VOICE_MODELS_DIR = parentEnv.TAKO_VOICE_MODELS_DIR;
  // A loopback fake only: the key never reaches a real provider.
  const callUrl = parentEnv.TAKO_DEEPGRAM_AGENT_URL?.trim() ?? "";
  const callApi = parentEnv.TAKO_DEEPGRAM_API?.trim() ?? "";
  if (/^ws:\/\/127\.0\.0\.1:\d{1,5}(?:\/|$)/.test(callUrl) && /^http:\/\/127\.0\.0\.1:\d{1,5}(?:\/|$)/.test(callApi)) {
    childEnv.TAKO_DEEPGRAM_AGENT_URL = callUrl;
    childEnv.TAKO_DEEPGRAM_API = callApi;
    if (parentEnv.TAKO_DEEPGRAM_API_KEY) childEnv.TAKO_DEEPGRAM_API_KEY = parentEnv.TAKO_DEEPGRAM_API_KEY;
  }
  for (const key of ["TAKO_GEMINI_LIVE_URL", "TAKO_GEMINI_API", "TAKO_ELEVENLABS_CALLS_API", "TAKO_OPENAI_LIVE_URL", "TAKO_XAI_REALTIME_URL", "TAKO_XAI_VOICE_API", "TAKO_DICTATION_API", "TAKO_SPEAKING_API"]) if (/^(?:ws|http):\/\/127\.0\.0\.1:\d{1,5}(?:\/|$)/.test(parentEnv[key]?.trim() ?? "")) childEnv[key] = parentEnv[key]!.trim();
  // Loopback chat-app fakes only (apps/server/testing/fake-telegram.ts, fake-discord.ts): a test token never reaches the real ones.
  for (const key of ["TAKO_TELEGRAM_API_URL", "TAKO_DISCORD_API_URL", "TAKO_E2B_API_URL"]) if (/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(parentEnv[key]?.trim() ?? "")) childEnv[key] = parentEnv[key]!.trim();
  // A public hook origin on the reserved .invalid domain only (RFC 6761): it can never resolve, so nothing leaves the machine.
  if (/^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.invalid$/.test(parentEnv.TAKO_WEBHOOK_PUBLIC_URL?.trim() ?? "")) childEnv.TAKO_WEBHOOK_PUBLIC_URL = parentEnv.TAKO_WEBHOOK_PUBLIC_URL!.trim();
  if (/^\d{1,2}$/.test(parentEnv.TAKO_TELEGRAM_POLL_SECONDS ?? "")) childEnv.TAKO_TELEGRAM_POLL_SECONDS = parentEnv.TAKO_TELEGRAM_POLL_SECONDS!;
  // A Tailscale CLI in the temp folder only (a fake): a fixture never joins this machine's tailnet.
  if (isInTempFolder(parentEnv.TAKO_TAILSCALE_CLI)) childEnv.TAKO_TAILSCALE_CLI = parentEnv.TAKO_TAILSCALE_CLI;
  if (/^\d{1,5}$/.test(parentEnv.TAKO_LINK_PORT ?? "")) childEnv.TAKO_LINK_PORT = parentEnv.TAKO_LINK_PORT;
  if (isInTempFolder(parentEnv.TAKO_TEST_RECORDED_PAGES)) childEnv.TAKO_TEST_RECORDED_PAGES = parentEnv.TAKO_TEST_RECORDED_PAGES;
  if (parentEnv.TAKO_APP_CATALOG_DIR) childEnv.TAKO_APP_CATALOG_DIR = parentEnv.TAKO_APP_CATALOG_DIR;
  childEnv.TAKO_SAVED_SECRETS_KEY_FILE = fixtureSealingKeyFile(dataDir);
  const keyFile = parentEnv.TAKO_SAVED_SECRETS_KEY_FILE?.trim() ?? "";
  if (isAbsolute(keyFile) && relative(dataDir, keyFile).startsWith("..")) childEnv.TAKO_SAVED_SECRETS_KEY_FILE = keyFile;
  // Routine probe checks may read this one loopback page server (apps/server/host/routine-quiet-host.ts), and nothing else local.
  const probeOrigin = parentEnv.TAKO_PROBE_LOOPBACK_ORIGIN?.trim() ?? "";
  if (/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(probeOrigin)) childEnv.TAKO_PROBE_LOOPBACK_ORIGIN = probeOrigin;
  const fcmHost = parentEnv.TAKO_FCM_HOST?.trim() ?? "";
  const fcmAccount = parentEnv.TAKO_FCM_SERVICE_ACCOUNT_FILE?.trim() ?? "";
  if (/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(fcmHost) && isAbsolute(fcmAccount) && !relative(tmpdir(), fcmAccount).startsWith("..")) {
    childEnv.TAKO_FCM_HOST = fcmHost;
    childEnv.TAKO_FCM_SERVICE_ACCOUNT_FILE = fcmAccount;
  }
  const extraCa = parentEnv.NODE_EXTRA_CA_CERTS?.trim() ?? "";
  if (isAbsolute(extraCa)) childEnv.NODE_EXTRA_CA_CERTS = extraCa;
  const tregUrl = parentEnv.TAKO_TREG_URL?.trim() ?? "";
  if (/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(tregUrl)) childEnv.TAKO_TREG_URL = tregUrl;
  // Loopback only, for harness mechanics: a fake ElevenLabs the measurement
  // substrate can drive without a key. Never a real address.
  const elevenApi = parentEnv.TAKO_ELEVENLABS_API?.trim() ?? "";
  if (/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(elevenApi)) childEnv.TAKO_ELEVENLABS_API = elevenApi;
  // Live calls need Pro; without it the fixture refuses a call with 402 needsPro.
  if (parentEnv.TAKO_PRO_PLAN?.trim() === "1") childEnv.TAKO_PRO_PLAN = "1";
  // The Claude broker's approval deadline fires on a marker file, not after 15 minutes.
  if (parentEnv.TAKO_TEST_APPROVAL_CLOCK === "1") childEnv.TAKO_TEST_APPROVAL_CLOCK = "1";
  // The stall watchdog fires on a marker file, not after 20 minutes of silence.
  if (parentEnv.TAKO_TEST_STALL_CLOCK === "1") childEnv.TAKO_TEST_STALL_CLOCK = "1";
  // Date.now() jumps when a marker file says so, as it does when a suspended machine wakes; timers don't.
  if (parentEnv.TAKO_TEST_RESUME_CLOCK === "1") childEnv.TAKO_TEST_RESUME_CLOCK = "1";
  if (parentEnv.TAKO_TEST_DUE_CLOCK === "1") childEnv.TAKO_TEST_DUE_CLOCK = "1";
  if (parentEnv.TAKO_TEST_MOVED_CLOCK === "1") childEnv.TAKO_TEST_MOVED_CLOCK = "1";
  if (parentEnv.TAKO_TEST_VPS_IDLE_CLOCK === "1") childEnv.TAKO_TEST_VPS_IDLE_CLOCK = "1";
  if (/^[1-9][0-9]?$/.test(parentEnv.TAKO_VPS_MAX_DESKTOPS ?? "")) childEnv.TAKO_VPS_MAX_DESKTOPS = parentEnv.TAKO_VPS_MAX_DESKTOPS;
  if (parentEnv.TAKO_TEST_LOCAL_BROWSER_GUARD === "1") childEnv.TAKO_TEST_LOCAL_BROWSER_GUARD = "1";
  // The first-reply rescue's delay in ms, so a check need not sit through 20 s of silence.
  if (/^\d{1,6}$/.test(parentEnv.TAKO_FIRST_REPLY_NOTICE_MS ?? "")) childEnv.TAKO_FIRST_REPLY_NOTICE_MS = parentEnv.TAKO_FIRST_REPLY_NOTICE_MS;
  // The quiet-status knobs in ms, so a long tool call shows its sign of life without a minute's wait.
  for (const knob of ["TAKO_ACP_QUIET_NOTICE_MS", "TAKO_ACP_QUIET_TICK_MS"] as const) {
    if (/^\d{1,7}$/.test(parentEnv[knob] ?? "")) childEnv[knob] = parentEnv[knob];
  }
  // The UI checks drive this fixture from a real browser, as `pnpm dev` does; TAKO_DEV_TRUST_LOCAL_BROWSER=0 tests the sign-in.
  if (parentEnv.TAKO_DEV_TRUST_LOCAL_BROWSER !== "0") childEnv.TAKO_DEV_TRUST_LOCAL_BROWSER = "1";
  // Desktop mode: the owner capability the app would hand the server.
  if (parentEnv.TAKO_TEST_DESKTOP_OWNER_TOKEN) {
    childEnv.TAKO_TEST_DESKTOP_OWNER_TOKEN = parentEnv.TAKO_TEST_DESKTOP_OWNER_TOKEN;
    childEnv.TAKO_DESKTOP_PARENT = "1";
  }
  if (parentEnv.TAKO_ALLOW_REAL_ENGINES === "1") childEnv.TAKO_ALLOW_REAL_ENGINES = "1";
  const worker = process.env.VITEST_POOL_ID;
  if (worker && /^\d+$/.test(worker)) childEnv.TAKO_SERVER_COMPILE_CACHE = join(ROOT, "node_modules", ".cache", "tako-server", worker);
  return childEnv;
}

/** The fixture hooks its environment asks for, then the server. */
export function verificationServerArgs(childEnv: NodeJS.ProcessEnv): string[] {
  const hook = (file: string) => ["--import", pathToFileURL(join(ROOT, "apps", "server", "testing", file)).href];
  return [
    "--experimental-strip-types",
    ...(childEnv.TAKO_TEST_DESKTOP_OWNER_TOKEN || childEnv.TAKO_TEST_DESKTOP_COMPUTER_USE ? hook("desktop-parent.mjs") : []),
    ...(childEnv.TAKO_TEST_APPROVAL_CLOCK === "1" ? hook("approval-clock-hooks.mjs") : []),
    ...(childEnv.TAKO_TEST_STALL_CLOCK === "1" ? hook("stall-clock-hooks.mjs") : []),
    ...(childEnv.TAKO_TEST_RESUME_CLOCK === "1" ? hook("resume-clock-hooks.mjs") : []),
    ...(childEnv.TAKO_TEST_DUE_CLOCK === "1" ? hook("due-clock-hooks.mjs") : []),
    ...(childEnv.TAKO_TEST_MOVED_CLOCK === "1" ? hook("moved-clock-hooks.mjs") : []),
    ...(childEnv.TAKO_TEST_LINK_CLOCK === "1" ? hook("link-clock-hooks.mjs") : []),
    ...(childEnv.TAKO_TEST_TAILNET_IN_PROCESS === "1" ? hook("tailnet-in-process-hooks.mjs") : []),
    ...(childEnv.TAKO_TEST_VPS_IDLE_CLOCK === "1" ? hook("vps-idle-clock-hooks.mjs") : []),
    ...(childEnv.TAKO_TEST_LOCAL_BROWSER_GUARD === "1" ? hook("local-browser-guard.mjs") : []),
    ...(childEnv.TAKO_E2B_API_URL ? hook("e2b-endpoint-hooks.mjs") : []),
    ...(childEnv.TAKO_TEST_RECORDED_PAGES ? hook("recorded-pages-hooks.mjs") : []),
    ...(childEnv.TAKO_SERVER_COMPILE_CACHE ? ["--import", new URL("./desktop-server-entry.mjs?preload", import.meta.url).href] : []),
    process.env.TAKO_TEST_SERVER_ENTRY ?? join(ROOT, "apps", "server", "index.ts"),
  ];
}

/** Start one foreground-owned, fake-engine server with no access to user data. */
export async function launchVerificationServer(
  parentEnv: NodeJS.ProcessEnv = process.env,
  signal?: AbortSignal,
  localVm?: { binDir: string; host: string; sshKey: string; staticDir: string },
  browser?: { binaryPath: string; executablePath: string },
  room?: { scripted: boolean },
  /** Optional repository-owned fake providers for multi-engine setup checks. */
  extraProviders: Array<"codex" | "cline" | "copilot" | "customAcp" | "cursorLogin" | "hermes"> = [],
  /** Programmatic web UI qualification against the fixture's static server. */
  staticDir?: string,
): Promise<VerificationServer> {
  if (localVm) {
    const endpoint = new URL(localVm.host);
    if (endpoint.protocol !== "ssh:" || endpoint.hostname !== "127.0.0.1" || endpoint.password) {
      throw new ControlTakoError("VPS verification requires an explicit loopback Podman machine");
    }
  }
  // TAKO_TEST_PORTS=19975-19999 keeps a recipe's fixture in a range of its own.
  const range = /^(\d+)-(\d+)$/.exec((parentEnv.TAKO_TEST_PORTS ?? process.env.TAKO_TEST_PORTS)?.trim() ?? "");
  const port = range ? await freePortBlock([0, 1], Number(range[1]), Number(range[2]) - Number(range[1])) : await freePortBlock([0, 1]);
  if (signal?.aborted) throw new ControlTakoError("verification launch cancelled");
  const url = `http://127.0.0.1:${port}`;
  // Native browser daemons use UNIX sockets, and a macOS temp home can exceed
  // their path limit.
  const dataDir = mkdtempSync(join(browser && process.platform !== "win32" ? "/tmp" : tmpdir(), "tako-verify-data-"));
  const fixtureTemp = join(dataDir, "tmp");
  const fixtureDumpPath = join(dataDir, "fake-claude-dump.json");
  mkdirSync(fixtureTemp, { recursive: true });
  const home = verificationHome(parentEnv, dataDir);
  mkdirSync(home, { recursive: true });
  const evidenceDir = join(tmpdir(), "tako-verification-evidence");
  mkdirSync(evidenceDir, { recursive: true });
  const logPath = join(evidenceDir, `server-${Date.now()}-${process.pid}.log`);
  if (extraProviders.includes("hermes")) {
    mkdirSync(join(dataDir, "hermes-fixture"), { recursive: true });
    writeFileSync(join(dataDir, "hermes-fixture", "config.yaml"), "model:\n  provider: openrouter\n  default: fixture/first\n");
    writeFileSync(join(dataDir, "hermes-fixture", ".env"), "OPENROUTER_API_KEY=fixture-only\n");
    writeFileSync(join(dataDir, "hermes-servable.txt"), "openrouter:fixture/first,openrouter:fixture/second");
  }
  writeFileSync(join(dataDir, "config.json"), JSON.stringify({
    // A setup card's answers would be one more engine call at every new bot, taking replies a test scripts for its turns;
    // a generated title is one more at every first message. A test about either turns it on.
    features: { smartSetupChoices: false, llmThreadTitles: false },
    instances: {
      // the engines every server lists by default, off unless a fixture stands in below: never the real CLIs on PATH
      ...Object.fromEntries(["codex", "cursor", "githubCopilot", "qwen", "hermes", "pi", "grok", "kimi", "droid", "antigravity", "opencodeGo"].map((id) => [id, { driver: "not-a-real-driver" }])),
      ...(extraProviders.includes("codex") ? { codex: {
        driver: "codex", displayName: "Verification Codex", config: { cli: fileURLToPath(new URL("../apps/server/testing/fake-codex-app-server.ts", import.meta.url)) },
        // a model new upstream: write ids into this file and Codex's model/list offers them
        environment: { FAKE_CODEX_MODELS_FILE: join(dataDir, "codex-upstream-models.txt") },
      } } : {}),
      ...(extraProviders.includes("cline") ? { cline: {
        driver: "clineAgent", displayName: "Verification Cline",
        config: { cli: fileURLToPath(new URL("../apps/server/testing/fake-acp-cli.ts", import.meta.url)) },
        environment: { CLINE_PROVIDER: "openai-compatible", CLINE_MODEL: "fixture-model", CLINE_API_KEY: "fixture-only",
          FAKE_ACP_DUMP: join(dataDir, "cline-launch.json") },
      } } : {}),
      ...(extraProviders.includes("copilot") ? { githubCopilot: {
        driver: "copilotAgent", displayName: "Verification Copilot",
        config: { cli: fileURLToPath(new URL("../apps/server/testing/fake-acp-cli.ts", import.meta.url)) },
        environment: { FAKE_ACP_MODELS: "auto,claude-haiku-4.5,gpt-5.6-luna", FAKE_ACP_REJECT_STDIO_MCP: "1",
          FAKE_ACP_DUMP: join(dataDir, "copilot-launch.json") },
      } } : {}),
      // Cursor signed out, whose own sign-in prints its link and then never finishes (apps/server/testing/fake-login-cli.ts).
      ...(extraProviders.includes("cursorLogin") ? { cursor: {
        driver: "cursorAgent", displayName: "Cursor",
        config: { cli: fileURLToPath(new URL("../apps/server/testing/fake-login-cli.ts", import.meta.url)) },
        environment: { FAKE_LOGIN_PROVIDER: "cursor", FAKE_LOGIN_OUTCOME: "never" },
      } } : {}),
      // Hermes' session/new, session/load and set_model model handling (apps/server/testing/fake-hermes-acp.ts); the fixture
      // edits hermes-fixture/config.yaml and hermes-servable.txt to switch or retire models.
      ...(extraProviders.includes("hermes") ? { hermes: {
        driver: "hermesAgent", displayName: "Verification Hermes",
        config: { cli: fileURLToPath(new URL("../apps/server/testing/fake-hermes-acp.ts", import.meta.url)) },
        environment: { HERMES_HOME: join(dataDir, "hermes-fixture"), FAKE_HERMES_SERVABLE_FILE: join(dataDir, "hermes-servable.txt"),
          FAKE_HERMES_LOG: join(dataDir, "hermes-rpc.jsonl") },
      } } : {}),
      ...(extraProviders.includes("customAcp") ? { myAgent: {
        driver: "customAcp", displayName: "Verification custom ACP",
        config: { cli: fileURLToPath(new URL("../apps/server/testing/fake-acp-cli.ts", import.meta.url)) },
        environment: { FAKE_ACP_MODELS: "fixture-fast,fixture-deep", FAKE_ACP_DUMP: join(dataDir, "custom-acp-launch.json") },
      } } : {}),
      claude: {
        driver: "claudeAgent",
        displayName: "Verification fixture",
        config: { cli: FAKE_CLI },
        ...(room?.scripted ? { environment: { FAKE_CLAUDE_ROOM_PLAN: join(dataDir, "room-plan.json") } } : {}),
      },
      ...JSON.parse(parentEnv.TAKO_TEST_INSTANCES ?? "{}"),
    },
  }, null, 2));

  const log = openSync(logPath, "a", 0o600);
  const childEnv = verificationServerEnvironment(parentEnv, dataDir, port);
  if (localVm) Object.assign(childEnv, {
    TAKO_EXTRA_PATH: [localVm.binDir, ...(process.platform === "win32" ? [join(childEnv.SYSTEMROOT || "C:\\Windows", "System32")] : [])].join(delimiter),
    CONTAINER_HOST: localVm.host,
    CONTAINER_SSHKEY: localVm.sshKey,
    TAKO_STATIC_DIR: localVm.staticDir,
  });
  if (browser) Object.assign(childEnv, {
    TAKO_AGENT_BROWSER_PATH: browser.binaryPath,
    AGENT_BROWSER_EXECUTABLE_PATH: browser.executablePath,
  });
  if (staticDir) childEnv.TAKO_STATIC_DIR = staticDir;
  const child = spawn(process.execPath, verificationServerArgs(childEnv), {
    cwd: ROOT,
    env: childEnv,
    stdio: ["ignore", log, log],
  });
  closeSync(log);
  // A test process that ends before it closes the fixture (a timeout, a crash, an exit in a hook) would leave the
  // server running: 'exit' handlers are synchronous, so the last thing they can do is kill it.
  const killOnExit = () => { try { child.kill("SIGKILL"); } catch { /* already gone */ } };
  process.once("exit", killOnExit);
  child.once("close", () => process.removeListener("exit", killOnExit));

  // A CI runner's temporary folder goes with the runner, so a failed start carries the end of the server's log.
  const logTail = () => {
    try {
      return `\n${readFileSync(logPath, "utf8").slice(-2_000)}`;
    } catch {
      return "";
    }
  };
  const deadline = Date.now() + hostTimeout(20_000);
  try {
    for (;;) {
      if (signal?.aborted) throw new ControlTakoError("verification launch cancelled");
      if (child.exitCode !== null || child.signalCode !== null) {
        throw new Error(`verification server exited before it was ready (${child.signalCode ?? `code ${child.exitCode}`}); see ${logPath}${logTail()}`);
      }
      try {
        const timeout = AbortSignal.timeout(1_000);
        const response = await fetch(`${url}/api/health`, {
          headers: { origin: url },
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        });
        const body = response.ok ? await response.json() as { pid?: number } : null;
        if (body?.pid === child.pid) break;
      } catch {
      }
      if (Date.now() >= deadline) throw new Error(`verification server did not become ready; see ${logPath}${logTail()}`);
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  } catch (error) {
    await waitForExit(child, { signal: "SIGTERM" });
    await removeTempDir(dataDir);
    if (home !== dataDir) await removeTempDir(home);
    throw error;
  }

  // Pinned: the random starter name shares a pool with names e2e suites plan.
  try {
    // First-run filesystem work can exceed a second on Windows.
    const timeout = AbortSignal.timeout(Math.max(1, deadline - Date.now()));
    const list = await fetch(`${url}/api/bots`, {
      headers: { origin: url },
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    const body = list.ok ? await list.json() as { bots?: Array<{ id: string }> } : null;
    const seeded = body?.bots;
    if (!Array.isArray(seeded) || seeded.length !== 1) {
      throw new Error(`verification fixture did not seed exactly one starter bot; see ${logPath}`);
    }
    const renameTimeout = AbortSignal.timeout(Math.max(1, deadline - Date.now()));
    const rename = await fetch(`${url}/api/bots/${seeded[0].id}/profile`, {
      method: "PATCH",
      headers: { "content-type": "application/json", origin: url },
      body: JSON.stringify({ name: FIXTURE_STARTER_BOT_NAME }),
      signal: signal ? AbortSignal.any([signal, renameTimeout]) : renameTimeout,
    });
    if (!rename.ok) throw new Error(`verification starter rename failed (${rename.status}); see ${logPath}`);
  } catch (error) {
    await waitForExit(child, { signal: "SIGTERM" });
    await removeTempDir(dataDir);
    if (home !== dataDir) await removeTempDir(home);
    throw error;
  }

  let closed = false;
  return {
    info: { url, pid: child.pid!, dataDir, logPath },
    fixtureDumpPath,
    child,
    async close() {
      if (closed) return;
      closed = true;
      await waitForExit(child, { signal: "SIGTERM" });
      await removeTempDir(dataDir);
      if (home !== dataDir) await removeTempDir(home);
    },
  };
}

export function controlResultSucceeded(command: string, result: unknown): boolean {
  if (command === "doctor") return (result as { ok?: unknown })?.ok === true;
  if (command === "wait") return (result as { status?: unknown })?.status === "settled";
  if (command === "ui" || command === "run" || command === "team") return (result as { ok?: unknown })?.ok !== false;
  return true;
}

/** pnpm swallows Ctrl-C; a launcher that owns processes must get the signal itself. */
function requireForegroundTerminal(command: string): void {
  if (process.env.npm_lifecycle_event === "control:tako") {
    throw new ControlTakoError(
      `${command} must own the terminal directly so Ctrl-C can clean up its children`,
      `run \`node --experimental-strip-types scripts/control-tako.ts ${command}\``,
    );
  }
}

async function main() {
  const command = process.argv[2] ?? "help";
  if (command === "ui" && process.argv[3] === "launch") {
    requireForegroundTerminal("ui launch");
    await (await import("./testing/control-tako-ui.ts")).launchUi(process.argv.slice(4));
    return;
  }
  if (command === "launch") {
    requireForegroundTerminal("launch");
    const startup = new AbortController();
    const cancelStartup = () => startup.abort();
    process.once("SIGINT", cancelStartup);
    process.once("SIGTERM", cancelStartup);
    let session: VerificationServer;
    try {
      session = await launchVerificationServer(process.env, startup.signal);
    } finally {
      process.removeListener("SIGINT", cancelStartup);
      process.removeListener("SIGTERM", cancelStartup);
    }
    process.stdout.write(`${JSON.stringify({ ok: true, ...session.info }, null, 2)}\n`);
    await new Promise<void>((resolve) => {
      let stopping = false;
      const stop = () => {
        if (stopping) return;
        stopping = true;
        void session.close().finally(resolve);
      };
      process.once("SIGINT", stop);
      process.once("SIGTERM", stop);
      session.child.once("close", () => {
        if (!stopping) {
          stopping = true;
          process.exitCode = 1;
          process.stderr.write(`${JSON.stringify({
            ok: false,
            error: `verification server exited unexpectedly; see ${session.info.logPath}`,
          }, null, 2)}\n`);
          void removeTempDir(session.info.dataDir).finally(resolve);
        }
      });
    });
    return;
  }
  const result = await runControlTako(process.argv.slice(2));
  process.stdout.write(typeof result === "string" ? `${result}\n` : `${JSON.stringify(result, null, 2)}\n`);
  if (!controlResultSucceeded(command, result)) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    const failure = error instanceof HeadlessError
      ? { ok: false, error: error.message, ...(error.hint ? { hint: error.hint } : {}) }
      : { ok: false, error: error instanceof Error ? error.message : String(error) };
    process.stderr.write(`${JSON.stringify(failure, null, 2)}\n`);
    process.exitCode = 1;
  });
}
