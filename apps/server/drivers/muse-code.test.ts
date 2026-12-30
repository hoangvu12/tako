import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Connection } from "@muse-code/sdk";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import type { RuntimeEvent, SendTurnInput } from "../contracts.ts";
import * as procs from "../procs.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { recordEvents } from "../testing/events.ts";
import {
  MuseCodeDriver, museApprovalMode, museCatalog, museChoice, museModelLabel, museQuestions, museServeArgs,
  museToolOutput, museToolStart,
} from "./muse-code.ts";
import { museMcpConfig } from "./muse-mcp.ts";
import { turnStdioMcpServers } from "./turn-mcp.ts";

const choices = [
  { choiceId: "c-once", label: "Allow once", decision: "approved", scope: "once" },
  { choiceId: "c-session", label: "Allow for this session", decision: "approvedForSession", scope: "session" },
  { choiceId: "c-abort", label: "Reject", decision: "abort", scope: "once" },
];

describe("Muse Code driver", () => {
  it("builds the picker from the account's own model list", () => {
    // Muse Code 1.4.9 without a sessionId: isActive marks a session's model, so it is false on every row.
    const listed = museCatalog({ models: [
      { modelId: "muse-wonder-1.0", displayLabel: "muse-wonder-1.0", isDefault: true, isActive: false, contextLimit: null },
      { modelId: "muse-wonder-full-1.0", displayLabel: "muse-wonder-full-1.0", isDefault: false, isActive: false },
      { modelId: "muse-spark-1.3", displayLabel: "Muse Spark 1.3", isActive: false, contextLimit: 500_000 },
      { modelId: "muse-spark-1.3" }, { modelId: 7 }, null,
    ] });
    expect(listed).toEqual({ default: "muse-wonder-1.0", options: [
      { id: "muse-wonder-1.0", label: "Muse Wonder 1.0", contextWindow: 1_048_576 },
      { id: "muse-wonder-full-1.0", label: "Muse Wonder Full 1.0", contextWindow: 1_048_576 },
      { id: "muse-spark-1.3", label: "Muse Spark 1.3", contextWindow: 500_000 },
    ] });
    expect(museCatalog({ models: [{ modelId: "muse-spark-1.3" }] }, "muse-next")?.default).toBe("muse-next");
    expect(museCatalog({ models: [] })).toBeNull();
    expect(museCatalog(null)).toBeNull();
    expect(museModelLabel("muse-spark-1.3-contributor")).toBe("Muse Spark 1.3 Contributor");
  });

  it("runs Full without asking or sandbox, and lets Muse ask in every other mode", () => {
    expect(museApprovalMode("full")).toBe("allowAll");
    expect(museServeArgs("full")).toEqual(["serve", "--trust-workspace", "--disable-sandbox"]);
    for (const mode of ["supervised", "read-only", "auto", undefined] as const) {
      expect(museApprovalMode(mode)).toBe("promptUnmatched");
      expect(museServeArgs(mode)).toEqual(["serve", "--trust-workspace"]);
    }
  });

  it("answers an approval with the narrowest matching native choice", () => {
    expect(museChoice(choices, "allow")?.choiceId).toBe("c-once");
    expect(museChoice(choices, "allow", true)?.choiceId).toBe("c-session");
    // A shell ask offers no deny, only Reject.
    expect(museChoice(choices, "deny")?.choiceId).toBe("c-abort");
    expect(museChoice([...choices, { choiceId: "c-deny", label: "Deny", decision: "denied", scope: "once" }], "deny")?.choiceId).toBe("c-deny");
    expect(museChoice(choices.slice(2), "allow")).toBeUndefined();
  });

  it("shows a shell call as its command and reports its exit", () => {
    const item = { itemId: "i1", kind: "toolCall", status: "completed", tool: "bash", args: JSON.stringify({ command: "echo hi\nls" }), visibleOutput: "hi", exitCode: 0 };
    expect(museToolStart(item)).toMatchObject({ title: "bash", summary: "echo hi ls" });
    expect(museToolOutput(item)).toEqual({ ok: true, output: "hi" });
    expect(museToolOutput({ ...item, exitCode: 1 })).toMatchObject({ ok: false });
    expect(museToolOutput({ ...item, status: "failed", failureReason: "denied by policy", visibleOutput: undefined }))
      .toEqual({ ok: false, output: "denied by policy" });
    expect(museToolStart({ itemId: "i2", kind: "subagent", status: "inProgress", objective: "Review the diff" }).title).toBe("Review the diff");
  });

  it("turns Muse's questions into card questions keyed by Muse's ids", () => {
    const parsed = museQuestions([
      { id: "q1", header: "City", question: "Which city?", options: [{ label: "Pune" }, { label: "Mumbai" }], selection: { mode: "single" } },
      { id: "q2", header: "Days", question: "Which days?", options: [{ label: "Mon" }, { label: "Tue" }], selection: { mode: "multiple" } },
    ]);
    expect(parsed?.map(({ id, question }) => [id, question.question, question.multiSelect ?? false])).toEqual([
      ["q1", "Which city?", false], ["q2", "Which days?", true],
    ]);
    expect(museQuestions("nope")).toBeNull();
  });
});

const FAKE_MUSE_SERVE = join(import.meta.dirname, "..", "testing", "fake-muse-serve.mjs");

describe("Muse Code's process", () => {
  let root = "";
  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await removeTempDir(root);
  });

  const fakeMuse = () => {
    root = mkdtempSync(join(tmpdir(), "tako-muse-launch-"));
    const log = join(root, "launches.jsonl");
    const cli = join(root, process.platform === "win32" ? "muse.cmd" : "muse");
    const launcher = process.platform === "win32"
      ? `@"${process.execPath}" "${FAKE_MUSE_SERVE}" %*\r\n`
      : `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(FAKE_MUSE_SERVE)} "$@"\n`;
    writeFileSync(cli, launcher, { mode: 0o755 });
    vi.stubEnv("FAKE_MUSE_LOG", log);
    return { cli, log };
  };

  it.skipIf(process.platform === "win32")("starts through the shared launcher, with the instance's HOME, and stops with the instance", async () => {
    const { cli, log } = fakeMuse();
    const home = join(root, "home");
    mkdirSync(home);
    const spawned = vi.spyOn(procs, "spawnCli");

    const instance = await MuseCodeDriver.create({ instanceId: "museCode", displayName: "Muse Code", enabled: true,
      environment: { HOME: home }, config: MuseCodeDriver.decodeConfig({ cli }) });
    let engine: ReturnType<typeof procs.spawnCli> | undefined;
    try {
      const { until } = recordEvents(instance.adapter);
      await instance.adapter.sendTurn({ threadId: "t-bob", text: "hi", cwd: root });
      expect(await until((event) => event.type === "turn.completed")).toMatchObject({ ok: true });

      const bot = spawned.mock.calls.findIndex((call) => call[3] === "bot");
      expect(bot).toBeGreaterThanOrEqual(0);
      expect(spawned.mock.calls[bot]![1]).toEqual(["serve", "--trust-workspace"]);
      expect(spawned.mock.calls[bot]![2]).toMatchObject({ cwd: root });
      engine = spawned.mock.results[bot]!.value;
      const launches = readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line) as { argv: string[]; home: string });
      expect(launches.find((launch) => launch.argv.includes("--trust-workspace"))?.home).toBe(home);
    } finally {
      await instance.dispose();
    }
    expect(engine!.exitCode !== null || engine!.signalCode !== null).toBe(true);
  }, 20_000);

  it.skipIf(process.platform === "win32")("marks a Muse agent's call as that subagent's, and a plain call as the bot's own", async () => {
    const { cli } = fakeMuse();
    vi.stubEnv("FAKE_MUSE_TURN", "subagent");
    const instance = await MuseCodeDriver.create({ instanceId: "museCode", displayName: "Muse Code", enabled: true,
      environment: { HOME: root }, config: MuseCodeDriver.decodeConfig({ cli }) });
    try {
      const started: RuntimeEvent[] = [];
      const completed = new Promise<void>((resolve) => instance.adapter.onEvent((event) => {
        if (event.type === "item.started") started.push(event);
        if (event.type === "turn.completed") resolve();
      }));
      await instance.adapter.sendTurn({ threadId: "t-review", text: "Review it", cwd: root });
      await completed;
      expect(started.map(({ itemId, subagentId }) => ({ itemId, subagentId }))).toEqual([
        { itemId: "a1", subagentId: "a1" },
        { itemId: "c1", subagentId: undefined },
      ]);
    } finally {
      await instance.dispose();
    }
  }, 20_000);

  it.skipIf(process.platform === "win32")("lets the turn go on after a question that has no text to show", async () => {
    const { cli } = fakeMuse();
    vi.stubEnv("FAKE_MUSE_TURN", "unreadable-question");
    const instance = await MuseCodeDriver.create({ instanceId: "museCode", displayName: "Muse Code", enabled: true,
      environment: { HOME: root }, config: MuseCodeDriver.decodeConfig({ cli }) });
    try {
      const completed = new Promise<RuntimeEvent>((resolve) => instance.adapter.onEvent((event) => { if (event.type === "turn.completed") resolve(event); }));
      await instance.adapter.sendTurn({ threadId: "t-ask", text: "Ask me", cwd: root });
      expect(await completed).toMatchObject({ ok: true });
    } finally {
      await instance.dispose();
    }
  }, 10_000);

  it("refuses a call that must have no tools, since Muse Code cannot prove it, and starts no host", async () => {
    const { cli, log } = fakeMuse();
    const instance = await MuseCodeDriver.create({ instanceId: "museCode", displayName: "Muse Code", enabled: true,
      environment: { HOME: root }, config: MuseCodeDriver.decodeConfig({ cli }) });
    try {
      await expect(instance.generateMemoryText!("what time is it there?", { toolFree: true })).rejects.toThrow("cannot prove a call has no tools");
      const launches = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line) as { argv?: string[] }) : [];
      expect(launches.filter((launch) => launch.argv?.includes("--trust-workspace"))).toEqual([]);
    } finally {
      await instance.dispose();
    }
  });

  it.skipIf(process.platform === "win32")("writes background text as a hidden turn in an empty folder and ends its host", async () => {
    const { cli } = fakeMuse();
    const spawned = vi.spyOn(procs, "spawnCli");
    const instance = await MuseCodeDriver.create({ instanceId: "museCode", displayName: "Muse Code", enabled: true,
      environment: { HOME: root }, config: MuseCodeDriver.decodeConfig({ cli }) });
    const events: RuntimeEvent[] = [];
    instance.adapter.onEvent((event) => events.push(event));
    try {
      expect(await instance.generateMemoryText!("Read the chat and answer in JSON.")).toBe("hello");
      expect(events).toEqual([]);
      const host = spawned.mock.calls.findIndex((call) => call[3] === "bot");
      expect(String(spawned.mock.calls[host]![2]?.cwd)).toMatch(/tako-background-text-/);
      const child = spawned.mock.results[host]!.value as ReturnType<typeof procs.spawnCli>;
      expect(child.exitCode !== null || child.signalCode !== null || child.killed).toBe(true);
    } finally {
      await instance.dispose();
    }
  }, 20_000);

  describe("session MCP names", () => {
    const injected = { command: "fixture-mcp", args: ["serve"], env: { FIXTURE_MODE: "local", FIXTURE_FORMAT: "json" } };
    const remote = { type: "streamable-http", url: "https://example.invalid/mcp" };
    const retainedProject = { sentry: remote, sentry_tako: remote };
    const notFound = { error: { code: -32020, message: "session not found", data: { kind: "sessionNotFound" } } };
    const scenarios: Array<{
      name: string;
      saved: Record<string, unknown>;
      project?: Record<string, unknown>;
      linkedWorkspace?: boolean;
      legacyUser?: boolean;
      legacyProject?: Record<string, unknown>;
      resumeProject?: Record<string, unknown>;
      missingAt?: "read" | "resume";
      legacyNotFound?: boolean;
      scoped?: boolean;
      mounts: NonNullable<NonNullable<SendTurnInput["integrations"]>["custom"]>;
      expected: string[];
      resumeCursor?: string;
      system?: string;
      expectedSystem?: string;
    }> = [
      { name: "keeps a free name", saved: {}, mounts: { sentry: injected }, expected: ["sentry"] },
      { name: "reuses the same enabled stdio connection", saved: { sentry: { ...injected, env: { FIXTURE_FORMAT: "json", FIXTURE_MODE: "local" } } },
        mounts: { sentry: injected }, expected: [] },
      { name: "renames an injected connection with distinct settings", saved: { sentry: remote }, mounts: { sentry: injected },
        expected: ["sentry_tako"] },
      { name: "reserves names in legacy user settings", saved: { sentry: remote, sentry_tako: remote }, legacyUser: true,
        mounts: { sentry: injected }, expected: ["sentry_tako2"] },
      { name: "reuses equivalent legacy user settings", saved: { sentry: injected }, legacyUser: true,
        mounts: { sentry: injected }, expected: [] },
      { name: "reserves disabled names without reusing their connections", saved: { sentry: { ...injected, enabled: false } },
        mounts: { sentry: injected }, expected: ["sentry_tako"] },
      { name: "reserves names declared by the workspace", saved: {}, project: { sentry: remote },
        mounts: { sentry: injected }, expected: ["sentry_tako"] },
      { name: "checks the effective project entry before reusing a saved connection", saved: { sentry: injected },
        project: { sentry: remote, sentry_tako: remote }, mounts: { sentry: injected }, expected: ["sentry_tako2"] },
      { name: "resolves project overrides and suffixes through a linked workspace on resume", saved: { sentry: injected },
        project: { sentry: remote, sentry_tako: remote, sentry_tako2: remote }, linkedWorkspace: true,
        mounts: { sentry: injected }, expected: ["sentry_tako3"], resumeCursor: "s-1",
        system: "Use mcp__sentry__lookup.", expectedSystem: "Use mcp__sentry_tako3__lookup." },
      { name: "ignores the legacy key in a workspace", saved: {}, legacyProject: { sentry: remote },
        mounts: { sentry: injected }, expected: ["sentry"] },
      { name: "uses the modern workspace key when both are present", saved: {}, project: { sentry: remote },
        legacyProject: { sentry_tako: remote }, mounts: { sentry: injected }, expected: ["sentry_tako"] },
      { name: "keeps an empty modern workspace map empty when the legacy key has names", saved: {}, project: {},
        legacyProject: { sentry: remote }, mounts: { sentry: injected }, expected: ["sentry"] },
      { name: "skips occupied fallbacks and reserves all original injected names", saved: { sentry: remote, sentry_tako: remote, sentry_tako2: remote, metrics: remote },
        mounts: { sentry: injected, sentry_tako3: injected, metrics: injected }, expected: ["sentry_tako4", "sentry_tako3", "metrics_tako"] },
      { name: "uses the resolved names and tool references on resume", saved: { sentry: remote }, mounts: { sentry: injected, sentry_tako: injected },
        expected: ["sentry_tako2", "sentry_tako"], resumeCursor: "s-1",
        system: "Use mcp__sentry__lookup or mcp__sentry_tako__lookup. Unrelated: mcp__other__lookup.",
        expectedSystem: "Use mcp__sentry_tako2__lookup or mcp__sentry_tako__lookup. Unrelated: mcp__other__lookup." },
      { name: "uses the retained project instead of reusing its overridden user entry", saved: { sentry: injected },
        resumeProject: retainedProject, resumeCursor: "s-1", mounts: { sentry: injected }, expected: ["sentry_tako2"],
        system: "Use mcp__sentry__lookup.", expectedSystem: "Use mcp__sentry_tako2__lookup." },
      { name: "reserves a suffix from the retained workspace", saved: { sentry: remote },
        resumeProject: retainedProject, resumeCursor: "s-1", mounts: { sentry: injected }, expected: ["sentry_tako2"] },
      { name: "starts in the requested workspace when session read reports not found", saved: {}, project: { sentry: remote },
        missingAt: "read", resumeCursor: "s-1", mounts: { sentry: injected }, expected: ["sentry_tako"] },
      { name: "starts in the requested workspace on the compatible notFound kind", saved: {}, project: { sentry: remote },
        missingAt: "read", legacyNotFound: true, resumeCursor: "s-1", mounts: { sentry: injected }, expected: ["sentry_tako"] },
      { name: "rebuilds the requested mounts when the session disappears after reading it", saved: {}, project: { sentry: remote },
        resumeProject: retainedProject, missingAt: "resume", resumeCursor: "s-1", mounts: { sentry: injected }, expected: ["sentry_tako"],
        system: "Use mcp__sentry__lookup.", expectedSystem: "Use mcp__sentry_tako__lookup." },
      { name: "keeps the tool selection gate on a retained equivalent connection", saved: {}, resumeProject: { sentry: injected },
        scoped: true, resumeCursor: "s-1", mounts: { sentry: injected }, expected: ["sentry_tako"] },
    ];

    it.each(scenarios)("$name", async ({ saved, project, linkedWorkspace, legacyUser, legacyProject, resumeProject, missingAt, legacyNotFound, scoped, mounts, expected, resumeCursor, system, expectedSystem }) => {
      const { cli, log } = fakeMuse();
      const configHome = join(root, "config");
      mkdirSync(join(configHome, "muse"), { recursive: true });
      const settings = join(configHome, "muse", "settings.json");
      const contents = JSON.stringify({ schema_version: 1, [legacyUser ? "mcp_servers" : "mcpServers"]: saved });
      writeFileSync(settings, contents);
      const projectRoot = linkedWorkspace ? join(root, "repo") : root;
      let cwd = root;
      if (linkedWorkspace) {
        mkdirSync(join(projectRoot, ".git"), { recursive: true });
        const nested = join(projectRoot, "nested");
        mkdirSync(nested);
        cwd = join(root, "workspace");
        symlinkSync(nested, cwd, process.platform === "win32" ? "junction" : "dir");
      }
      const projectConfig = join(projectRoot, ".mcp.json");
      const projectContents = (project || legacyProject) && JSON.stringify({ mcpServers: project, mcp_servers: legacyProject });
      if (projectContents) writeFileSync(projectConfig, projectContents);
      const input: SendTurnInput = { threadId: "t-mcp", text: "hi", cwd, resumeCursor, system, integrations: { custom: mounts },
        ...(scoped ? { toolScope: { allow: ["mcp:sentry:lookup"] } } : {}) };
      const selected = scoped ? turnStdioMcpServers(input)[0] : undefined;
      const scopedMount = selected && { command: selected.command, args: selected.args, env: selected.env };
      const retained = join(root, "retained");
      const retainedContents = resumeProject && JSON.stringify({ mcpServers: scopedMount ? { sentry: scopedMount } : resumeProject });
      if (retainedContents) {
        mkdirSync(retained);
        writeFileSync(join(retained, ".mcp.json"), retainedContents);
        vi.stubEnv("FAKE_MUSE_RESUME_NAMES", JSON.stringify(Object.keys({ ...saved, ...resumeProject })));
        vi.stubEnv("FAKE_MUSE_SESSION_READ", JSON.stringify({ result: { session: { workspaceRoot: retained } } }));
      }
      if (missingAt === "read") vi.stubEnv("FAKE_MUSE_SESSION_READ", JSON.stringify(legacyNotFound
        ? { error: { ...notFound.error, data: { kind: "notFound" } } } : notFound));
      if (missingAt === "resume") vi.stubEnv("FAKE_MUSE_RESUME_NOT_FOUND", "1");
      vi.stubEnv("FAKE_MUSE_SAVED_NAMES", JSON.stringify(Object.keys({ ...saved, ...project })));
      const instance = await MuseCodeDriver.create({ instanceId: "museCode", displayName: "Muse Code", enabled: true,
        environment: { HOME: root, XDG_CONFIG_HOME: configHome }, config: MuseCodeDriver.decodeConfig({ cli }) });
      try {
        const { events, until } = recordEvents(instance.adapter);
        await instance.adapter.sendTurn(input);
        await until((event) => event.type === "turn.completed");
        expect(events.find((event) => event.type === "runtime.error")).toBeUndefined();
        expect(events.at(-1)).toMatchObject({ type: "turn.completed", ok: true });
        const calls = readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line));
        const session = calls.find((call) => call.method === (resumeCursor && !missingAt ? "session/resume" : "session/start"));
        expect(Object.keys(session.params.config?.mcpServers ?? {})).toEqual(expected);
        for (const name of expected) {
          expect(session.params.config.mcpServers[name]).toEqual({ ...(scopedMount ?? injected), transport: "stdio", mode: "optional" });
        }
        const turn = calls.find((call) => call.method === "turn/start");
        expect(turn.params.input).toEqual([{ type: "text", text: expectedSystem ? `${expectedSystem}\n\nhi` : "hi" }]);
        const methods = calls.flatMap((call) => call.method ? [call.method] : []);
        if (resumeCursor) expect(calls.find((call) => call.method)).toMatchObject({ method: "session/read", params: { sessionId: resumeCursor, excludeItems: true } });
        if (missingAt === "read") expect(methods).toEqual(["session/read", "session/start", "turn/start"]);
        if (missingAt === "resume") {
          expect(methods).toEqual(["session/read", "session/resume", "session/start", "turn/start"]);
          const resume = calls.find((call) => call.method === "session/resume");
          expect(Object.keys(resume.params.config.mcpServers)).toEqual(["sentry_tako2"]);
        }
        expect(readFileSync(settings, "utf8")).toBe(contents);
        if (projectContents) expect(readFileSync(projectConfig, "utf8")).toBe(projectContents);
        if (retainedContents) expect(readFileSync(join(retained, ".mcp.json"), "utf8")).toBe(retainedContents);
      } finally {
        await instance.dispose();
      }
    });

    it.each([
      { name: "a session read error", reply: { error: { code: -32603, message: "fixture read failed", data: { kind: "internalError" } } }, hint: "could not read" },
      { name: "an unsupported metadata method", reply: { error: { code: -32601, message: "method not found", data: { kind: "methodNotFound" } } }, hint: "could not read" },
      { name: "invalid session read parameters", reply: { error: { code: -32602, message: "invalid sessionId", data: { kind: "invalidParams" } } }, hint: "could not read" },
      { name: "a missing workspace", reply: { result: { session: {} } }, hint: "saved session workspace" },
      { name: "a null workspace", reply: { result: { session: { workspaceRoot: null } } }, hint: "saved session workspace" },
      { name: "a relative workspace", reply: { result: { session: { workspaceRoot: "relative" } } }, hint: "saved session workspace" },
      { name: "an unavailable workspace", reply: undefined, hint: "saved session workspace" },
    ])("fails before mounting on $name", async ({ reply, hint }) => {
      const { cli, log } = fakeMuse();
      vi.stubEnv("FAKE_MUSE_SAVED_NAMES", "[]");
      vi.stubEnv("FAKE_MUSE_SESSION_READ", JSON.stringify(reply ?? { result: { session: { workspaceRoot: join(root, "missing") } } }));
      const instance = await MuseCodeDriver.create({ instanceId: "museCode", displayName: "Muse Code", enabled: true,
        environment: { HOME: root, XDG_CONFIG_HOME: join(root, "config") }, config: MuseCodeDriver.decodeConfig({ cli }) });
      try {
        const { events, until } = recordEvents(instance.adapter);
        await instance.adapter.sendTurn({ threadId: "t-mcp", text: "hi", cwd: root, resumeCursor: "s-1", integrations: { custom: { sentry: injected } } });
        expect(await until((event) => event.type === "turn.completed")).toMatchObject({ ok: false });
        expect(events.find((event) => event.type === "runtime.error")).toMatchObject({ message: expect.stringContaining(hint) });
        const methods = readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line).method).filter(Boolean);
        expect(methods).toEqual(["session/read"]);
      } finally {
        await instance.dispose();
      }
    });

    it("fails before the turn when resume returns a different physical workspace", async () => {
      const { cli, log } = fakeMuse();
      const other = join(root, "other");
      mkdirSync(other);
      vi.stubEnv("FAKE_MUSE_SAVED_NAMES", "[]");
      vi.stubEnv("FAKE_MUSE_RESUMED_WORKSPACE", other);
      const instance = await MuseCodeDriver.create({ instanceId: "museCode", displayName: "Muse Code", enabled: true,
        environment: { HOME: root, XDG_CONFIG_HOME: join(root, "config") }, config: MuseCodeDriver.decodeConfig({ cli }) });
      try {
        const { events, until } = recordEvents(instance.adapter);
        await instance.adapter.sendTurn({ threadId: "t-mcp", text: "hi", cwd: root, resumeCursor: "s-1", integrations: { custom: { sentry: injected } } });
        expect(await until((event) => event.type === "turn.completed")).toMatchObject({ ok: false });
        expect(events.find((event) => event.type === "runtime.error")).toMatchObject({ message: expect.stringContaining("different workspace") });
        const methods = readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line).method).filter(Boolean);
        expect(methods).toEqual(["session/read", "session/resume"]);
      } finally {
        await instance.dispose();
      }
    });

    it.each([
      { methods: ["session/read"], reply: "success" },
      { methods: ["session/read"], reply: "sessionNotFound" },
      { methods: ["session/read"], reply: "notFound" },
      { methods: ["session/read", "session/resume"], reply: "sessionNotFound" },
      { methods: ["session/start"], reply: "success" },
      { methods: ["session/read", "session/resume", "session/start"], reply: "success" },
    ])("closes the host after Stop with $reply from $methods", async ({ methods, reply }) => {
      const { cli, log } = fakeMuse();
      const method = methods.at(-1);
      const resumeCursor = methods.includes("session/read") ? "s-1" : undefined;
      vi.stubEnv("FAKE_MUSE_SAVED_NAMES", "[]");
      if (methods.includes("session/resume")) {
        vi.stubEnv("FAKE_MUSE_RESUME_NOT_FOUND", "1");
      } else if (reply !== "success") {
        const error = reply === "sessionNotFound" ? notFound.error
          : { code: -32004, message: "session not found", data: { kind: "notFound" } };
        vi.stubEnv("FAKE_MUSE_SESSION_READ", JSON.stringify({ error }));
      }
      const spawned = vi.spyOn(procs, "spawnCli");
      let reachedReply!: () => void;
      let releaseReply!: () => void;
      const ready = new Promise<void>((resolve) => { reachedReply = resolve; });
      const released = new Promise<void>((resolve) => { releaseReply = resolve; });
      const request = Connection.prototype.request;
      vi.spyOn(Connection.prototype, "request").mockImplementation(function (this: Connection, requested, params) {
        const response = request.call(this, requested, params);
        if (requested !== method) return response;
        return response.finally(() => {
          reachedReply();
          return released;
        });
      });
      const command = vi.spyOn(Connection.prototype, "command");
      const instance = await MuseCodeDriver.create({ instanceId: "museCode", displayName: "Muse Code", enabled: true,
        environment: { HOME: root, XDG_CONFIG_HOME: join(root, "config") }, config: MuseCodeDriver.decodeConfig({ cli }) });
      try {
        const { until } = recordEvents(instance.adapter);
        await instance.adapter.sendTurn({ threadId: "t-mcp", text: "hi", cwd: root, resumeCursor, integrations: { custom: { sentry: injected } } });
        await ready;
        const index = spawned.mock.calls.findIndex((call) => call[3] === "bot");
        const closed = vi.fn();
        spawned.mock.results[index]!.value.once("close", closed);
        await instance.adapter.interruptTurn("t-mcp");
        expect(await until((event) => event.type === "turn.completed")).toMatchObject({ ok: false, stopReason: "interrupted" });
        releaseReply();
        await vi.waitFor(() => {
          expect(command.mock.calls.map(([called]) => called)).toEqual(methods.filter((called) => called !== "session/read"));
          expect(closed).toHaveBeenCalledOnce();
        }, { timeout: 5_000 });
        expect(instance.adapter.hasSession("t-mcp")).toBe(false);
        const wireMethods = readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line).method).filter(Boolean);
        expect(wireMethods).toEqual(methods);
      } finally {
        releaseReply();
        await instance.dispose();
      }
    });

    it.each([null, [], {}, { sentry: remote }].map((modern) => ({ modern })))("leaves conflicting user keys for Muse to reject with modern value $modern", ({ modern }) => {
      root = mkdtempSync(join(tmpdir(), "tako-muse-settings-"));
      const configHome = join(root, "config");
      mkdirSync(join(configHome, "muse"), { recursive: true });
      const settings = join(configHome, "muse", "settings.json");
      const contents = JSON.stringify({ schema_version: 1, mcpServers: modern, mcp_servers: { sentry: remote } });
      writeFileSync(settings, contents);
      const { config } = museMcpConfig([{ name: "sentry", ...injected }], root, { HOME: root, XDG_CONFIG_HOME: configHome }, true);
      expect(Object.keys(config?.mcpServers ?? {})).toEqual(["sentry"]);
    });
  });

  it.skipIf(process.platform === "win32")("gives the model Tako's reason for a refusal in the same turn, where Muse itself takes only yes or no", async () => {
    const { cli, log } = fakeMuse();
    vi.stubEnv("FAKE_MUSE_TURN", "approval");
    const instance = await MuseCodeDriver.create({ instanceId: "museCode", displayName: "Muse Code", enabled: true,
      environment: {}, config: MuseCodeDriver.decodeConfig({ cli }) });
    try {
      const { until } = recordEvents(instance.adapter);
      await instance.adapter.sendTurn({ threadId: "t-refusal", text: "work", cwd: root, approvalMode: "supervised" });
      const opened = await until((event) => event.type === "request.opened");
      expect(await instance.adapter.respondToRequest("t-refusal", opened.requestId!, { behavior: "deny", message: "It would publish the code.", byTako: true })).toBe("rejected");
      await vi.waitFor(() => {
        const received = readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line));
        expect(received).toContainEqual({ method: "approval/decide", params: expect.objectContaining({ choiceId: "no" }) });
        expect(received).toContainEqual({ method: "turn/steer", params: expect.objectContaining({ input: [{ type: "text", text: "[Tako app: It would publish the code.]" }] }) });
      });
    } finally {
      await instance.dispose();
    }
  }, 20_000);

  it.skipIf(process.platform === "win32").each(["supervised", "full"] as const)("carries a command that needs two yeses through to its end (%s)", async (approvalMode) => {
    const { cli } = fakeMuse();
    vi.stubEnv("FAKE_MUSE_TURN", "approval");
    vi.stubEnv("FAKE_MUSE_ASKS_TWICE", "1");
    const instance = await MuseCodeDriver.create({ instanceId: "museCode", displayName: "Muse Code", enabled: true,
      environment: {}, config: MuseCodeDriver.decodeConfig({ cli }) });
    try {
      const { events, until } = recordEvents(instance.adapter);
      await instance.adapter.sendTurn({ threadId: "t-twice", text: "work", cwd: root, approvalMode });
      const opened = () => events.filter((event) => event.type === "request.opened");
      if (approvalMode === "supervised") {
        for (const nth of [0, 1]) {
          await vi.waitFor(() => expect(opened()).toHaveLength(nth + 1));
          expect(opened()[nth]).toMatchObject({ tool: "bash", summary: "git push" });
          expect(await instance.adapter.respondToRequest("t-twice", opened()[nth]!.requestId!, { behavior: "allow" })).toBe("allowed-once");
        }
      }
      expect(await until((event) => event.type === "turn.completed")).toMatchObject({ ok: true });
      expect(opened()).toHaveLength(approvalMode === "supervised" ? 2 : 0);
      expect(events.filter((event) => event.type === "request.resolved").map(({ requestId }) => requestId)).toEqual(opened().map(({ requestId }) => requestId));
    } finally {
      await instance.dispose();
    }
  }, 20_000);

  it.skipIf(process.platform === "win32")("says at once that a Full access turn failed when Muse does not take the automatic yes, and the next message starts afresh", async () => {
    const { cli, log } = fakeMuse();
    vi.stubEnv("FAKE_MUSE_TURN", "approval");
    vi.stubEnv("FAKE_MUSE_DECIDE_ERROR", "internal");
    const instance = await MuseCodeDriver.create({ instanceId: "museCode", displayName: "Muse Code", enabled: true,
      environment: {}, config: MuseCodeDriver.decodeConfig({ cli }) });
    try {
      const { until } = recordEvents(instance.adapter);
      const first = await instance.adapter.sendTurn({ threadId: "t-yes", text: "work", cwd: root, approvalMode: "full" });
      expect(await until((event) => event.type === "runtime.error")).toMatchObject({ message: expect.stringContaining("the approval could not be saved") });
      expect(await until((event) => event.type === "turn.completed" && event.turnId === first.turnId)).toMatchObject({ ok: false, stopReason: "error" });
      const second = await instance.adapter.sendTurn({ threadId: "t-yes", text: "again", cwd: root, approvalMode: "full" });
      await until((event) => event.type === "turn.completed" && event.turnId === second.turnId);
      const hosts = readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line) as { argv?: string[]; pid: number }).filter(({ argv }) => argv?.includes("--trust-workspace"));
      expect(new Set(hosts.map(({ pid }) => pid)).size).toBe(2);
    } finally {
      await instance.dispose();
    }
  }, 20_000);

  it.skipIf(process.platform === "win32")("hands a message back when Muse does not take the automatic yes that came after it", async () => {
    const { cli } = fakeMuse();
    vi.stubEnv("FAKE_MUSE_TURN", "approval");
    vi.stubEnv("FAKE_MUSE_ASKS_ON_STEER", "1");
    vi.stubEnv("FAKE_MUSE_DECIDE_ERROR", "internal");
    const instance = await MuseCodeDriver.create({ instanceId: "museCode", displayName: "Muse Code", enabled: true,
      environment: {}, config: MuseCodeDriver.decodeConfig({ cli }) });
    try {
      const { until } = recordEvents(instance.adapter);
      await instance.adapter.sendTurn({ threadId: "t-handed-back", text: "work", cwd: root, approvalMode: "full" });
      const unread = vi.fn();
      await vi.waitFor(async () => expect(await instance.adapter.steer!("t-handed-back", "and this", undefined, undefined, unread)).toBe("steered"));
      expect(await until((event) => event.type === "turn.completed")).toMatchObject({ ok: false });
      expect(unread).toHaveBeenCalledTimes(1);
    } finally {
      await instance.dispose();
    }
  }, 20_000);

  it.skipIf(process.platform === "win32")("hands a message back when the reply ends well without having read it", async () => {
    const { cli } = fakeMuse();
    const told = join(root, "ends-well");
    vi.stubEnv("FAKE_MUSE_FAILS_ON_STEER", told);
    const instance = await MuseCodeDriver.create({ instanceId: "museCode", displayName: "Muse Code", enabled: true,
      environment: {}, config: MuseCodeDriver.decodeConfig({ cli }) });
    try {
      const { until } = recordEvents(instance.adapter);
      await instance.adapter.sendTurn({ threadId: "t-ends-well", text: "work", cwd: root, approvalMode: "full" });
      const unread = vi.fn();
      await vi.waitFor(async () => expect(await instance.adapter.steer!("t-ends-well", "and this", undefined, undefined, unread)).toBe("steered"));
      writeFileSync(`${told}.now`, "ends");
      expect(await until((event) => event.type === "turn.completed")).toMatchObject({ ok: true });
      expect(unread).toHaveBeenCalledTimes(1);
    } finally {
      await instance.dispose();
    }
  }, 20_000);

  it.skipIf(process.platform === "win32")("goes on when the permission was answered before the automatic yes came", async () => {
    const { cli, log } = fakeMuse();
    vi.stubEnv("FAKE_MUSE_TURN", "approval");
    vi.stubEnv("FAKE_MUSE_DECIDE_ERROR", "approvalAlreadyResolved");
    const instance = await MuseCodeDriver.create({ instanceId: "museCode", displayName: "Muse Code", enabled: true,
      environment: {}, config: MuseCodeDriver.decodeConfig({ cli }) });
    try {
      const { until, events } = recordEvents(instance.adapter);
      await instance.adapter.sendTurn({ threadId: "t-answered", text: "work", cwd: root, approvalMode: "full" });
      await until((event) => event.type === "turn.started");
      await vi.waitFor(() => expect(readFileSync(log, "utf8")).toContain("approval/decide"));
      expect(await instance.adapter.steer!("t-answered", "and the docs")).toBe("steered");
      expect(events.filter((event) => event.type === "runtime.error")).toEqual([]);
    } finally {
      await instance.dispose();
    }
  }, 20_000);

  describe.skipIf(process.platform === "win32")("Stop", () => {
    const runningTurn = async (interrupt: "ack" | "refuse" | "silent") => {
      const { cli } = fakeMuse();
      vi.stubEnv("FAKE_MUSE_TURN", "hang");
      vi.stubEnv("FAKE_MUSE_INTERRUPT", interrupt);
      const spawned = vi.spyOn(procs, "spawnCli");
      const instance = await MuseCodeDriver.create({ instanceId: "museCode", displayName: "Muse Code", enabled: true,
        environment: {}, config: MuseCodeDriver.decodeConfig({ cli }) });
      const exited = () => {
        const bot = spawned.mock.calls.findIndex((call) => call[3] === "bot");
        const engine: ReturnType<typeof procs.spawnCli> = spawned.mock.results[bot]!.value;
        return engine.exitCode !== null || engine.signalCode !== null;
      };
      const settled: { started?: boolean; completed?: RuntimeEvent; hostExited?: boolean } = {};
      instance.adapter.onEvent((event) => {
        if (event.type === "turn.started") settled.started = true;
        if (event.type !== "turn.completed") return;
        settled.completed = event;
        settled.hostExited = exited();
      });
      await instance.adapter.sendTurn({ threadId: "t-stop", text: "work", cwd: root, approvalMode: "full" });
      await vi.waitFor(() => expect(settled.started).toBe(true));
      return { instance, settled, exited };
    };

    it("ends the host before it reports a turn stopped whose interrupt Muse refused", async () => {
      const { instance, settled } = await runningTurn("refuse");
      try {
        await instance.adapter.interruptTurn("t-stop");
        expect(settled.completed).toMatchObject({ ok: false, stopReason: "interrupted" });
        expect(settled.hostExited).toBe(true);
      } finally {
        await instance.dispose();
      }
    }, 20_000);

    it("waits for the same host shutdown when Stop is pressed again", async () => {
      vi.stubEnv("FAKE_MUSE_EXIT_DELAY_MS", "500");
      const { instance, settled, exited } = await runningTurn("refuse");
      try {
        const first = instance.adapter.interruptTurn("t-stop");
        await new Promise((resolve) => setTimeout(resolve, 50));
        await instance.adapter.interruptTurn("t-stop");
        expect(exited()).toBe(true);
        expect(settled.completed).toMatchObject({ ok: false, stopReason: "interrupted" });
        expect(settled.hostExited).toBe(true);
        await first;
      } finally {
        await instance.dispose();
      }
    }, 20_000);

    it("disposes only after a Stop's host shutdown ends", async () => {
      vi.stubEnv("FAKE_MUSE_EXIT_DELAY_MS", "500");
      const { instance, settled, exited } = await runningTurn("refuse");
      const stopped = instance.adapter.interruptTurn("t-stop");
      await new Promise((resolve) => setTimeout(resolve, 50));
      await instance.dispose();
      expect(exited()).toBe(true);
      expect(settled.completed).toMatchObject({ ok: false, stopReason: "interrupted" });
      expect(settled.hostExited).toBe(true);
      await stopped;
    }, 20_000);

    it("ends the host when an acknowledged interrupt is never confirmed", async () => {
      const { instance, settled } = await runningTurn("ack");
      try {
        await instance.adapter.interruptTurn("t-stop");
        expect(settled.completed).toBeUndefined();
        await vi.waitFor(() => expect(settled.completed).toMatchObject({ ok: false, stopReason: "interrupted" }), { timeout: 8_000 });
        expect(settled.hostExited).toBe(true);
      } finally {
        await instance.dispose();
      }
    }, 20_000);

    it("waits for the shutdown of an acknowledged interrupt when Stop is pressed again", async () => {
      const { instance, settled } = await runningTurn("ack");
      try {
        await instance.adapter.interruptTurn("t-stop");
        await instance.adapter.interruptTurn("t-stop");
        expect(settled.completed).toMatchObject({ ok: false, stopReason: "interrupted" });
        expect(settled.hostExited).toBe(true);
      } finally {
        await instance.dispose();
      }
    }, 20_000);

    it("disposes after an acknowledged interrupt only once the host has ended", async () => {
      const { instance, settled } = await runningTurn("ack");
      await instance.adapter.interruptTurn("t-stop");
      await instance.dispose();
      expect(settled.completed).toMatchObject({ ok: false, stopReason: "interrupted" });
      expect(settled.hostExited).toBe(true);
    }, 20_000);

    it("ends the host before dispose reports a running turn stopped", async () => {
      const { instance, settled } = await runningTurn("ack");
      await instance.dispose();
      expect(settled.completed).toMatchObject({ ok: false, stopReason: "interrupted" });
      expect(settled.hostExited).toBe(true);
    }, 20_000);

    it("lets overlapping shutdowns and Stop wait for the same host shutdown", async () => {
      vi.stubEnv("FAKE_MUSE_EXIT_DELAY_MS", "500");
      const { instance, settled, exited } = await runningTurn("ack");
      const first = instance.adapter.stopAll();
      await Promise.all([instance.adapter.stopAll(), instance.adapter.interruptTurn("t-stop")]);
      expect(exited()).toBe(true);
      expect(settled.completed).toMatchObject({ ok: false, stopReason: "interrupted" });
      expect(settled.hostExited).toBe(true);
      await first;
      await instance.dispose();
    }, 20_000);

    it("ends the host when Muse never answers the interrupt", async () => {
      const { instance, settled } = await runningTurn("silent");
      try {
        await instance.adapter.interruptTurn("t-stop");
        expect(settled.completed).toMatchObject({ ok: false, stopReason: "interrupted" });
        expect(settled.hostExited).toBe(true);
      } finally {
        await instance.dispose();
      }
    }, 20_000);

    it("ends a host that finishes starting after Stop", async () => {
      const { cli, log } = fakeMuse();
      const start = join(root, "start");
      vi.stubEnv("FAKE_MUSE_START_FILE", start);
      const instance = await MuseCodeDriver.create({ instanceId: "museCode", displayName: "Muse Code", enabled: true,
        environment: {}, config: MuseCodeDriver.decodeConfig({ cli }) });
      try {
        await instance.adapter.sendTurn({ threadId: "t-early", text: "hi", cwd: root });
        const host = await vi.waitFor(() => {
          const launches = readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line) as { argv: string[]; pid: number });
          return launches.find(({ argv }) => argv.includes("--trust-workspace"))!.pid;
        }, { timeout: 5_000 });
        await instance.adapter.interruptTurn("t-early");
        writeFileSync(start, "");
        await vi.waitFor(() => expect(() => process.kill(host, 0)).toThrow("ESRCH"), { timeout: 5_000 });
      } finally {
        await instance.dispose();
      }
    }, 20_000);
  });
});
