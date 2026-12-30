import { SERVER_DIR, ROOT, FAKE_CLAUDE_CLI, TEST_CAPABILITY_KEY, readJsonFileWhenReady } from "./http-fixture.ts";
import { DOCKER_NAMES } from "../../desktop/app-names.mjs";
import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer, request, type Server } from "node:http";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { afterAll, afterEach, beforeAll, expect } from "vite-plus/test";
import { z } from "zod";
import { removeTempDir, waitForExit } from "./cleanup.ts";
import { setMode, startIn } from "./permission-mode.ts";
import { workerPort } from "./worker-port.ts";
import { createTeamVpsFixture } from "../../../scripts/testing/team-vps-fixture.ts";
import { askMountedComputer, LOOK } from "./mounted-computer.ts";

export const FAKE_MCP_SERVER = join(SERVER_DIR, "testing", "fake-mcp-server.ts");
export const PORT = workerPort();
export const BASE = `http://127.0.0.1:${PORT}`;
const WEBHOOK_PORT = PORT + 1;
export const WEBHOOK_BASE = `http://127.0.0.1:${WEBHOOK_PORT}`;
export let child: ChildProcess;
let integrationStub: Server;
let integrationStubPort = 0;
type DeferredGate = {
  wait: Promise<void>;
  release: () => void;
  entered: Promise<void>;
  enter: () => void;
};
export const deferredGate = (): DeferredGate => {
  let enter!: () => void;
  const entered = new Promise<void>((resolve) => {
    enter = resolve;
  });
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { wait, release, entered, enter };
};
export const slowConfig: { gate: DeferredGate | null } = { gate: null };
export let home: string;
export let staticDir: string;
export let fakeClaudeDump: string;
let fakeClaudePrompts: string;
/** While this file exists, the hanging fake engine ends its turn normally: a finished turn, never a Stop. */
let fakeClaudeRelease: string;
/** While this file exists, every fake engine turn fails with the file's text as its API error. */
export let fakeClaudeApiError: string;
export let oneShotTextFile: string;
export let oneShotTextDump: string;
export let setupAnswersFile: string;
export let setupAnswersDump: string;
export let fakeVpsFixture: string;
export let fakeDockerLog: string;
let fakeDockerDir: string;
export let fakeSharedVpsFixture: string;
export let sharedVps: Awaited<ReturnType<typeof createTeamVpsFixture>>;
export let stderr = "";

export const managedVpsNameForFixture = (botId: string): string => {
  const botPrefix = botId.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 12) || "bot";
  const botHash = createHash("sha256").update(botId).digest("hex").slice(0, 12);
  return `${DOCKER_NAMES.vpsPrefix}-${botPrefix}-${botHash}`;
};

export const api = async (method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> => {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
};

export const releaseTurn = async (botId: string) => {
  writeFileSync(fakeClaudeRelease, "release");
  try {
    await expect.poll(async () => (await api("GET", "/api/bots?messages=0")).body.bots
      .find((candidate: { id: string }) => candidate.id === botId)?.busy, { timeout: 10_000, interval: 20 }).toBe(false);
  } finally {
    rmSync(fakeClaudeRelease, { force: true });
  }
};

export const asPairedPerson = async (label: string) => {
  const opened = await api("POST", "/api/auth/pairing", {});
  expect(opened.status).toBe(200);
  const paired = await fetch(`${BASE}/api/auth/pair`, {
    method: "POST",
    headers: { "content-type": "application/json", "user-agent": label },
    body: JSON.stringify({ code: opened.body.code }),
  });
  const body = await paired.json() as any;
  expect(paired.status).toBe(200);
  return {
    token: body.token as string,
    label: body.session.label as string,
    call: async (method: string, path: string, payload?: unknown) => {
      const res = await fetch(`${BASE}${path}`, {
        method,
        headers: { authorization: `Bearer ${body.token}`, ...(payload ? { "content-type": "application/json" } : {}) },
        body: payload ? JSON.stringify(payload) : undefined,
      });
      return { status: res.status, body: await res.json() as any };
    },
  };
};

export const delayedJsonBody = async (
  method: string,
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
) => {
  const raw = JSON.stringify(body);
  const req = request(`${BASE}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      "content-length": Buffer.byteLength(raw),
      expect: "100-continue",
      ...headers,
    },
  });
  const response = new Promise<{ status: number; body: any }>((resolve, reject) => {
    req.on("error", reject);
    req.on("response", (res) => {
      let data = "";
      res.on("data", (chunk) => { data += chunk; });
      res.on("error", reject);
      res.on("end", () => {
        try {
          resolve({ status: res.statusCode ?? 0, body: JSON.parse(data) });
        } catch (error) {
          reject(error);
        }
      });
    });
  });
  // A failed assertion may destroy the held request before finish is called.
  void response.catch(() => {});
  const accepted = once(req, "continue");
  req.flushHeaders();
  await accepted;
  return {
    finish: () => { req.end(raw); return response; },
    close: () => req.destroy(),
  };
};

export const claudePrompts = (file = fakeClaudePrompts): string[] =>
  existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean) : [];
export const NO_DESKTOP = { deny: ["mcp:computer:*"] };
export const NO_DESKTOP_ROW = "can use doesn't include a desktop";

export const reachForComputer = async (params: unknown = LOOK) => {
  const dump = await readJsonFileWhenReady<{ mcpConfig: { mcpServers: { computer: { env: Record<string, string> } } } }>(fakeClaudeDump);
  return askMountedComputer(dump.mcpConfig.mcpServers.computer, "tools/call", params).catch(() => undefined);
};

export const storedMessageCount = (threadId: string): number => {
  const db = new DatabaseSync(join(home, ".tako", "messages.db"), { readOnly: true });
  try {
    const row = z.object({ count: z.number() }).parse(
      db.prepare("SELECT COUNT(*) AS count FROM messages WHERE thread_id = ?").get(threadId),
    );
    return row.count;
  } finally {
    db.close();
  }
};

export const uploadAvatar = async (mime = "image/png"): Promise<string> => {
  const response = await fetch(`${BASE}/api/attachments`, {
    method: "POST",
    headers: { "content-type": mime },
    body: new Uint8Array(mime === "image/webp" ? Buffer.from("RIFF\0\0\0\0WEBPVP8 ", "latin1") : Buffer.from("89504e470d0a1a0a", "hex")),
  });
  expect(response.status).toBe(201);
  const saved = (await response.json()) as { path: string };
  const name = saved.path.replaceAll("\\", "/").split("/").pop();
  if (!name) throw new Error("attachment response did not include a filename");
  return `/api/attachments/${name}`;
};

export const statusWithHeaders = (headers: Record<string, string>): Promise<number> =>
  new Promise((resolve, reject) => {
    const req = request({ hostname: "127.0.0.1", port: PORT, path: "/api/bots", headers }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on("error", reject);
    req.end();
  });

// The config pins one deliberately unknown driver, so the suite is deterministic with or without agent CLIs installed.
export function startIndexServer(): void {
  beforeAll(async () => {
    home = mkdtempSync(join(tmpdir(), "tako-api-test-"));
    writeFileSync(join(home, "fake-agent-browser"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    staticDir = join(home, "static");
    fakeClaudeDump = join(home, "fake-claude-dump.json");
    fakeClaudePrompts = join(home, "fake-claude-prompts.jsonl");
    fakeClaudeRelease = join(home, "fake-claude-release");
    fakeClaudeApiError = join(home, "fake-claude-api-error.txt");
    oneShotTextFile = join(home, "fake-claude-one-shot.txt");
    oneShotTextDump = join(home, "fake-claude-one-shot-dump.json");
    setupAnswersFile = join(home, "fake-claude-setup-answers.txt");
    setupAnswersDump = join(home, "fake-claude-setup-answers-dump.json");
    sharedVps = await createTeamVpsFixture({ missingInitially: true });
    fakeDockerDir = join(home, "fake-docker-bin");
    const fakeDockerProgram = join(fakeDockerDir, "docker-empty.mjs");
    fakeVpsFixture = join(home, ".tako", "fake-vps-container.json");
    fakeSharedVpsFixture = join(home, ".tako", "fake-shared-vps.json");
    fakeDockerLog = join(home, ".tako", "fake-docker-calls.log");
    mkdirSync(fakeDockerDir, { recursive: true });
    writeFileSync(fakeDockerProgram, [
      'import { appendFileSync, existsSync, readFileSync, rmSync } from "node:fs";',
      'import { spawnSync } from "node:child_process";',
      `import { DOCKER_NAMES } from ${JSON.stringify(new URL("../../desktop/app-names.mjs", import.meta.url).href)};`,
      'const args = process.argv.slice(2);',
      `const vpsFixture = ${JSON.stringify(fakeVpsFixture)};`,
      `const log = ${JSON.stringify(fakeDockerLog)};`,
      `const sharedFixture = ${JSON.stringify(fakeSharedVpsFixture)};`,
      'if (args[0] === "-H" && args[1] === "ssh://fixture-vps" && !existsSync(vpsFixture)) {',
      '  appendFileSync(log, `${args.join(" ")}\\n`);',
      '  const mode = existsSync(sharedFixture) ? JSON.parse(readFileSync(sharedFixture, "utf8")) : {};',
      '  if (mode.hold) { appendFileSync(mode.entered, "entered\\n"); while (!existsSync(mode.release)) await new Promise(resolve => setTimeout(resolve, 10)); }',
      '  if (mode.failure) { process.stderr.write("fixture refused VPS inspection\\n"); process.exit(1); }',
      '  if (mode.missing && args[2] === "inspect") { process.stderr.write("No such container\\n"); process.exit(1); }',
      `  const result = spawnSync(process.execPath, [${JSON.stringify(join(sharedVps.localVm.binDir, "docker"))}, ...args], { stdio: "inherit" });`,
      '  process.exit(result.status ?? 1);',
      '}',
      'if (existsSync(vpsFixture) && args[0] === "-H") {',
      '  appendFileSync(log, `${args.join(" ")}\\n`);',
      '  const spec = JSON.parse(readFileSync(vpsFixture, "utf8"));',
      '  if (args[2] === "container" && args[3] === "ls") { process.stdout.write(`${spec.id.slice(0, 12)}\\n`); process.exit(0); }',
      '  if (args[2] === "container" && args[3] === "inspect") {',
      '    process.stdout.write(JSON.stringify([{ Id: spec.id, Name: `/${spec.name}`, Config: { Labels: { [DOCKER_NAMES.label("vps")]: "1", [DOCKER_NAMES.label("container")]: spec.name } }, State: { Status: "exited", Running: false } }]));',
      '    process.exit(0);',
      '  }',
      '  if (args[2] === "rm" && args[3] === "-f" && args[4] === spec.id) { rmSync(vpsFixture, { force: true }); process.exit(0); }',
      '  process.exit(127);',
      '}',
      'if (args[0] === "-H" && args[2] === "container" && args[3] === "ls") process.exit(0);',
      'process.stderr.write("fixture docker is unavailable for this command\\n");',
      'process.exit(127);',
    ].join("\n"));
    if (process.platform === "win32") {
      writeFileSync(
        join(fakeDockerDir, "docker.cmd"),
        '@echo off\r\nnode "%~dp0\\docker-empty.mjs" %*\r\n',
      );
    } else {
      writeFileSync(
        join(fakeDockerDir, "docker"),
        `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(fakeDockerProgram)} "$@"\n`,
        { mode: 0o755 },
      );
      chmodSync(join(fakeDockerDir, "docker"), 0o755);
    }
    const sshProgram = join(sharedVps.localVm.binDir, "ssh");
    if (process.platform === "win32") writeFileSync(join(fakeDockerDir, "ssh.cmd"), `@echo off\r\n"${process.execPath}" "${sshProgram}" %*\r\n`);
    else writeFileSync(join(fakeDockerDir, "ssh"), `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(sshProgram)} "$@"\n`, { mode: 0o700 });
    // a fleet of exactly one unknown driver: no CLI probes, no network
    mkdirSync(join(home, ".tako"), { recursive: true });
    mkdirSync(join(staticDir, "assets"), { recursive: true });
    writeFileSync(join(staticDir, "index.html"), "<!doctype html><title>Packaged Tako</title>");
    writeFileSync(join(staticDir, "manifest.webmanifest"), '{"name":"Fixture web app","display":"standalone","start_url":"/"}');
    writeFileSync(join(staticDir, "assets", "smoke.css"), "body { color: white; }");
    writeFileSync(
      join(home, ".tako", "config.json"),
      JSON.stringify({
        // generated titles are on by default; this suite owns the one-shot's reply file (FAKE_CLAUDE_TEXT_FILE below); the setup card's tests turn its answers on
        features: { llmThreadTitles: true, browser: false, smartSetupChoices: false },
        instances: {
          ghost: { driver: "not-a-real-driver", displayName: "Ghost" },
          claude: { driver: "claudeAgent", displayName: "Fixture Claude", config: { cli: FAKE_CLAUDE_CLI } },
          // A known Codex target; its missing CLI keeps it unselected.
          codex: { driver: "codex", displayName: "Fixture Codex", config: { cli: join(home, "missing-codex") } },
          // A live engine without computer tools (no key, so never available): places that need a computer refuse it.
          plainApi: { driver: "openai-compat", displayName: "Fixture plain model", config: { tools: false } },
        },
      }),
    );
    writeFileSync(
      join(home, ".tako", "bots.json"),
      JSON.stringify([
        {
          id: "test-bot-seed",
          threadId: "test-bot-seed-thread",
          name: "Seeded fixture bot",
          title: "",
          description: "",
          soul: "",
          soulHash: createHash("sha256").update("").digest("hex"),
          notifications: true,
          color: "purple",
          unread: false,
          modelSelection: { instanceId: "ghost", model: "ghost-1" },
          resumeCursors: {},
          createdAt: 0,
          tasks: [{
            threadId: "test-bot-seed-thread",
            title: "Seeded fixture bot",
            createdAt: 0,
            updatedAt: 0,
            resumeCursors: {},
            modelSelection: { instanceId: "ghost", model: "ghost-1" },
            unread: false,
          }],
        },
        {
          id: "test-bot-a",
          threadId: "test-bot-a-thread",
          name: "Test bot A",
          title: "",
          description: "",
          soul: "",
          soulHash: createHash("sha256").update("").digest("hex"),
          notifications: true,
          color: "purple",
          unread: false,
          modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
          resumeCursors: {},
          createdAt: 1,
          tasks: [{
            threadId: "test-bot-a-thread",
            title: "Test bot A",
            createdAt: 1,
            updatedAt: 1,
            resumeCursors: {},
            modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
            unread: false,
          }],
        },
        {
          id: "test-chat-bot",
          threadId: "test-chat-bot-thread",
          name: "Chat bot",
          title: "",
          description: "",
          soul: "",
          soulHash: createHash("sha256").update("").digest("hex"),
          notifications: true,
          color: "purple",
          unread: false,
          modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
          resumeCursors: {},
          createdAt: 1,
          tasks: [{
            threadId: "test-chat-bot-thread",
            title: "Chat bot",
            createdAt: 1,
            updatedAt: 1,
            resumeCursors: {},
            modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
            unread: false,
          }, {
            threadId: "test-stranded-thread", title: "Stranded approval", createdAt: 3, updatedAt: 3, resumeCursors: {},
            modelSelection: { instanceId: "claude", model: "claude-sonnet-5" }, unread: false,
          }, {
            threadId: "test-cancel-thread", title: "Cancelled approval", createdAt: 4, updatedAt: 4, resumeCursors: {},
            modelSelection: { instanceId: "claude", model: "claude-sonnet-5" }, unread: false,
          }, {
            threadId: "test-linked-file-thread", title: "Linked files", createdAt: 5, updatedAt: 5, resumeCursors: {},
            modelSelection: { instanceId: "claude", model: "claude-sonnet-5" }, unread: false,
          }, {
            threadId: "test-goal-restart-thread", title: "Restarted goal", createdAt: 6, updatedAt: 6, resumeCursors: {},
            modelSelection: { instanceId: "claude", model: "claude-sonnet-5" }, unread: false,
          }],
        },
      ]),
    );
    writeFileSync(
      join(home, ".tako", "messages-test-bot-seed-thread.json"),
      JSON.stringify({
        activeLeafId: "test-bot-seed-greeting",
        messages: [{
          id: "test-bot-seed-greeting",
          at: 1,
          parentId: null,
          role: "bot",
          kind: "text",
          text: "Hi, I'm Seeded fixture bot. What's on your plate?",
        }],
      }),
    );

    const linkedWorkspace = join(home, ".tako", "workspaces", "test-chat-bot");
    const linkedFile = join(linkedWorkspace, "phone report.md");
    const linkedImage = join(linkedWorkspace, "preview.png");
    const privateAttachments = join(home, ".tako", "attachments");
    const userAttachment = join(privateAttachments, "shared-notes.pdf");
    const generatedImage = join(privateAttachments, "generated.png");
    mkdirSync(linkedWorkspace, { recursive: true });
    mkdirSync(privateAttachments, { recursive: true, mode: 0o700 });
    writeFileSync(linkedFile, "# Phone-ready report\n");
    writeFileSync(linkedImage, "png preview bytes");
    writeFileSync(generatedImage, "generated image bytes");
    writeFileSync(userAttachment, "%PDF shared from the phone\n", { mode: 0o600 });
    // A picture a bot saved outside its own folders, and the copy attach_file made of it.
    const outsideImage = join(home, "Downloads", "sideboard.png");
    const deliveredImage = join(privateAttachments, "5e1dbd0a-7c3a-4f1e-9b2d-6a0c4f8e2b71.png");
    mkdirSync(join(home, "Downloads"), { recursive: true });
    writeFileSync(outsideImage, "outside photo bytes");
    writeFileSync(deliveredImage, "delivered photo bytes");
    writeFileSync(
      join(home, ".tako", "messages-test-linked-file-thread.json"),
      JSON.stringify({
        activeLeafId: "user-outside-file-message",
        messages: [
          {
            id: "linked-file-message",
            at: 5,
            parentId: null,
            role: "bot",
            kind: "text",
            text: `[Open the report](<${pathToFileURL(linkedFile).href}>)`,
          },
          {
            id: "prose-file-message",
            at: 6,
            parentId: "linked-file-message",
            role: "bot",
            kind: "text",
            text: `I saved another copy at ${linkedFile}.`,
          },
          {
            id: "linked-image-message",
            at: 6.5,
            parentId: "prose-file-message",
            role: "bot",
            kind: "text",
            text: `![Preview](<${pathToFileURL(linkedImage).href}>)`,
          },
          {
            id: "user-attached-file-message",
            at: 7,
            parentId: "linked-image-message",
            role: "user",
            kind: "text",
            text: `<attached-file path="${userAttachment}" name="Trip notes.exe" />`,
          },
          {
            id: "generated-image-message", at: 7.1, role: "bot", kind: "text",
            parentId: "user-attached-file-message",
            attachments: [{ kind: "image", path: generatedImage, mime: "image/png" }],
          },
          {
            id: "outside-generated-image-message", at: 7.2, role: "bot", kind: "text",
            parentId: "generated-image-message",
            attachments: [{ kind: "image", path: linkedImage, mime: "image/png" }],
          },
          {
            id: "not-image-attachment-message", at: 7.3, role: "bot", kind: "text",
            parentId: "outside-generated-image-message",
            attachments: [{ kind: "image", path: userAttachment, mime: "image/png" }],
          },
          {
            id: "user-outside-file-message",
            at: 8,
            parentId: "not-image-attachment-message",
            role: "user",
            kind: "text",
            text: `<attached-file path="${linkedFile}" />`,
          },
          // A side branch: a reply showing an outside picture, alone and then after attach_file delivered it.
          {
            id: "outside-image-message", at: 9, parentId: "user-outside-file-message", role: "bot", kind: "text",
            text: `Heidi, 51 – Sideboard\n\n![Sideboard](<${pathToFileURL(outsideImage).href}>)\n\nEinschätzung`,
          },
          { id: "photo-request-message", at: 10, parentId: "outside-image-message", role: "user", kind: "text", text: "Show me the photo" },
          {
            id: "delivered-image-message", at: 11, parentId: "photo-request-message", role: "bot", kind: "text", text: "",
            attachments: [{ kind: "image", path: deliveredImage, mime: "image/png", name: "sideboard.png" }],
          },
          {
            id: "delivered-image-reply-message", at: 12, parentId: "delivered-image-message", role: "bot", kind: "text",
            text: `Heidi, 51 – Sideboard\n\n![Sideboard](<${pathToFileURL(outsideImage).href}>)\n\nEinschätzung`,
          },
        ],
      }),
    );

    // Goal orchestration is process-local: this durable card stands for a goal whose process exited before it settled.
    writeFileSync(
      join(home, ".tako", "messages-test-goal-restart-thread.json"),
      JSON.stringify({
        activeLeafId: "settled-routine-goal-card",
        messages: [
          {
            id: "restarted-goal-card",
            at: 5,
            parentId: null,
            role: "bot",
            kind: "goal.run",
            text: "Goal in progress: Chat bot is coordinating this goal.",
            goalRun: {
              runId: "restarted-goal-run",
              goal: "Prepare the report",
              status: "working",
              coordinatorBotId: "test-chat-bot",
              coordinatorName: "Chat bot",
              turnCount: 2,
              maxTurns: 12,
              startedAt: 4,
            },
          },
          {
            id: "settled-routine-goal-card",
            at: 6,
            parentId: "restarted-goal-card",
            role: "bot",
            kind: "goal.run",
            text: "Goal in progress: Chat bot is coordinating this goal.",
            goalRun: {
              runId: "settled-routine-goal-run",
              goal: "Ship the report",
              status: "working",
              coordinatorBotId: "test-chat-bot",
              coordinatorName: "Chat bot",
              turnCount: 3,
              maxTurns: 12,
              startedAt: 5,
            },
          },
        ],
      }),
    );
    writeFileSync(
      join(home, ".tako", "routines.json"),
      JSON.stringify({
        version: 1,
        routines: [],
        runs: [{
          id: "settled-routine-goal-run",
          routineId: "settled-routine",
          routineName: "Settled goal",
          prompt: "Ship the report",
          target: "room-goal",
          goalStatus: "completed",
          botId: "test-chat-bot",
          runOn: "here",
          scheduledFor: 5,
          status: "completed",
          manual: false,
          triggerSource: "schedule",
          threadId: "test-goal-restart-thread",
          startedAt: 5,
          finishedAt: 6,
          output: "The scheduled report shipped successfully.",
          createdAt: 5,
        }],
      }),
    );

    // An approval that outlived its turn: the card is durable, but busyBotId is in-memory only.
    writeFileSync(
      join(home, ".tako", "messages-test-stranded-thread.json"),
      JSON.stringify({
        activeLeafId: "stranded-card",
        messages: [
          {
            id: "stranded-card",
            at: 3,
            parentId: null,
            role: "bot",
            kind: "options",
            card: {
              title: "Approval needed",
              subtitle: "rm -rf /tmp/scratch",
              options: ["Allow", "Deny"],
              requestId: "stranded-request",
              tool: "Bash",
            },
          },
        ],
      }),
    );

    // An unanswered approval, so "Cancel turn" has something open to close.
    writeFileSync(
      join(home, ".tako", "messages-test-cancel-thread.json"),
      JSON.stringify({
        activeLeafId: "cancel-question-card",
        messages: [
          {
            id: "cancel-card",
            at: 4,
            parentId: null,
            role: "bot",
            kind: "options",
            card: {
              title: "Approval needed",
              subtitle: "rm -rf /tmp/scratch",
              options: ["Allow", "Deny"],
              requestId: "cancel-request",
              tool: "Bash",
            },
          },
          {
            id: "cancel-question-card",
            at: 5,
            parentId: "cancel-card",
            role: "bot",
            kind: "options",
            card: {
              title: "Your bot has a question",
              subtitle: "Which file should I update?",
              options: ["README", "Guide"],
              requestId: "cancel-question-request",
              requestType: "question",
            },
          },
        ],
      }),
    );

    integrationStub = createServer(async (req, res) => {
      if (req.headers.authorization === "Token slow-key") {
        slowConfig.gate!.enter();
        await slowConfig.gate!.wait;
        return res.writeHead(200).end("{}");
      }
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "no fixture route" }));
    });
    await new Promise<void>((r) => integrationStub.listen(0, "127.0.0.1", r));
    integrationStubPort = (integrationStub.address() as { port: number }).port;

    // Emulates only our temporary browser executable (also on Windows, where the marker is not executable).
    const browserPrelude = `data:text/javascript,${encodeURIComponent(`
      import childProcess from "node:child_process";
      import { syncBuiltinESMExports } from "node:module";
      const spawn = childProcess.spawn;
      const base = ${JSON.stringify(home)};
      childProcess.spawn = function(command, args, options) {
        if (command !== process.env.TAKO_AGENT_BROWSER_PATH) return spawn(command, args, options);
        const program = 'const fs = require("node:fs"); const path = require("node:path"); '
          + 'const base = ' + JSON.stringify(base) + '; '
          + 'fs.appendFileSync(path.join(base, "browser-calls.jsonl"), JSON.stringify({args: process.argv.slice(1), session: process.env.AGENT_BROWSER_SESSION}) + "\\\\n"); '
          + 'if (process.argv[1] === "session" && process.argv[2] === "list") fs.writeSync(1, JSON.stringify({ success: true, data: { sessions: [] } })); '
          + 'process.exit(fs.existsSync(path.join(base, "browser-clear-fails")) ? 1 : 0);';
        return spawn(process.execPath, ["-e", program, ...args], options);
      };
      syncBuiltinESMExports();
    `)}`;
    child = spawn(process.execPath, ["--import", browserPrelude, join(SERVER_DIR, "index.ts")], {
      cwd: ROOT,
      env: {
        TAKO_DISABLE_MODEL_CATALOG_FETCH: "1", TAKO_DEV_TRUST_LOCAL_BROWSER: "1",
        ...startIn("full"),
        ...(process.env.PATH ? { PATH: process.env.PATH } : {}),
        NODE_COMPILE_CACHE: process.env.NODE_COMPILE_CACHE,
        ...(process.env.PATHEXT ? { PATHEXT: process.env.PATHEXT } : {}),
        ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
        HOME: home,
        USERPROFILE: home,
        TAKO_PORT: String(PORT),
        TAKO_WEBHOOK_PORT: String(WEBHOOK_PORT),
        TAKO_EXTRA_PATH: fakeDockerDir,
        TAKO_DEEPGRAM_API: `http://127.0.0.1:${integrationStubPort}`,
        TAKO_STATIC_DIR: staticDir,
        // A stand-in binary the fake engines never run: the turn only has to mount it.
        TAKO_AGENT_BROWSER_PATH: join(home, "fake-agent-browser"),
        // Production uses 15 s; the real timer path stays, but fast.
        TAKO_SSE_HEARTBEAT_MS: "50",
        FAKE_CLAUDE_MODE: "hang",
        FAKE_CLAUDE_DUMP: fakeClaudeDump,
        FAKE_CLAUDE_PROMPTS: fakeClaudePrompts,
        FAKE_CLAUDE_RELEASE: fakeClaudeRelease,
        FAKE_CLAUDE_API_ERROR_FILE: fakeClaudeApiError,
        // The one-shot text helper fails until a test writes its reply file, and its dump never overwrites a turn's.
        FAKE_CLAUDE_TEXT_FILE: oneShotTextFile,
        FAKE_CLAUDE_TEXT_DUMP: oneShotTextDump,
        FAKE_CLAUDE_SETUP_FILE: setupAnswersFile,
        FAKE_CLAUDE_SETUP_DUMP: setupAnswersDump,
        TAKO_TEST_INTERNAL_CAPABILITY_KEY: TEST_CAPABILITY_KEY,
        BOX_TOKEN: "must-not-reach-a-probe",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stderr!.on("data", (c) => (stderr += c));

    const deadline = Date.now() + 20_000;
    for (;;) {
      try {
        const res = await fetch(`${BASE}/api/health`);
        if (res.ok) break;
      } catch {
      }
      if (Date.now() > deadline) throw new Error(`server never came up. stderr:\n${stderr}`);
      if (child.exitCode !== null) throw new Error(`server exited ${child.exitCode}. stderr:\n${stderr}`);
      await new Promise((r) => setTimeout(r, 150));
    }
  }, 30_000);

  afterAll(async () => {
    integrationStub?.close();
    await waitForExit(child, { signal: "SIGTERM" });
    await sharedVps?.close();
    await removeTempDir(home);
  });
}

export function nothingStaysHeldAfterEachTest(): void {
  afterEach(async () => {
    // One shared server and store: drain busy holds between tests so a leak fails in its own test, not the next one's 409.
    slowConfig.gate?.release();
    slowConfig.gate = null;
    await setMode(BASE, "full").catch(() => {});
    const deadline = Date.now() + 15_000;
    let stuck = { bots: [] as string[], computers: [] as string[] };
    while (Date.now() < deadline) {
      const state = (await api("GET", "/api/bots?messages=0")).body;
      // A bare interrupt reaches only the bot's default thread, so interrupt each busy task's thread explicitly.
      const bots = state.bots as Array<{
        id: string;
        busy?: boolean;
        tasks?: Array<{ threadId: string; busy?: boolean }>;
      }>;
      stuck = {
        bots: bots.filter((bot) => bot.busy).map((bot) => bot.id),
        computers: Object.entries((state.computerControl ?? {}) as Record<string, { held?: boolean }>)
          .filter(([, snapshot]) => snapshot?.held).map(([id]) => id),
      };
      if (!stuck.bots.length && !stuck.computers.length) break;
      for (const id of stuck.bots) {
        const busyThreads = bots.find((bot) => bot.id === id)?.tasks
          ?.filter((task) => task.busy).map((task) => task.threadId) ?? [];
        if (busyThreads.length) {
          for (const threadId of busyThreads) {
            await api("POST", `/api/bots/${id}/interrupt`, { threadId }).catch(() => undefined);
          }
        } else {
          await api("POST", `/api/bots/${id}/interrupt`, {}).catch(() => undefined);
        }
      }
      for (const id of stuck.computers) await api("POST", `/api/bots/${id}/computer/control`, { action: "release" }).catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (stuck.bots.length || stuck.computers.length) {
      throw new Error(
        "leaked busy holds past this test (drain timed out): " +
        `bots=[${stuck.bots.join(", ")}] computers=[${stuck.computers.join(", ")}]`,
      );
    }
    // The same 409s defeat the finally blocks that reset config, so scrub a leftover pasted token here too.
    const config = (await api("GET", "/api/config")).body;
    rmSync(fakeSharedVpsFixture, { force: true });
    const records = join(dirname(sharedVps.localVm.binDir), "computers");
    for (const name of readdirSync(records)) rmSync(join(records, name));
    if (config.vps?.configured) await api("PUT", "/api/config", { vps: { sshAlias: "", mode: "shared" } }).catch(() => undefined);
  });
}

export async function workInBrowserThenSwitchItOff(bot: { id: string; threadId: string }) {
  await api("PATCH", "/api/config", { features: { browser: true } });
  try { return await api("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { surface: "browser" }); }
  finally { await api("PATCH", "/api/config", { features: { browser: false } }); }
}
