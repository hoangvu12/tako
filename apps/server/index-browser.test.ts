import { readJsonFileWhenReady } from "./testing/http-fixture.ts";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { z } from "zod";
import { setMode } from "./testing/permission-mode.ts";
import { openSse } from "./testing/sse.ts";
import { computerPrompt, SIGN_IN_PROMPT } from "./system-prompt.ts";
import { OWN_MCP_HTTP_PATH } from "./routes/own-mcp-http-path.ts";
import { BASE, child, deferredGate, slowConfig, home, fakeClaudeDump, sharedVps, managedVpsNameForFixture, api, startIndexServer, nothingStaysHeldAfterEachTest } from "./testing/index-server.ts";

startIndexServer();

describe("harness HTTP API", () => {
  nothingStaysHeldAfterEachTest();

  it("broadcasts browser install start, Chrome failure, and a clean retry with the binary present", async () => {
    const failureMarker = join(home, "browser-clear-fails");
    const stream = await openSse(`${BASE}/api/events`);
    try {
      writeFileSync(failureMarker, "fail");
      for (const headers of [{ "content-type": "application/x-www-form-urlencoded" }, { "content-type": "text/plain" }, { "content-type": "application/jsonp" }, undefined]) {
        const refused = await fetch(`${BASE}/api/browser-engine/install`, { method: "POST", headers, body: headers ? "x=1" : undefined });
        expect(refused.status).toBe(415);
      }
      expect(stream.frames.some((frame) => frame.kind === "config" && frame.browserEngine?.installing === true)).toBe(false);
      expect((await api("POST", "/api/browser-engine/install", {})).status).toBe(202);
      const start = await stream.until((frame) => frame.kind === "config" && frame.browserEngine?.installing === true);
      expect(start.browserEngine).toMatchObject({ kind: "engine", installing: true });
      expect(start.browserEngine).not.toHaveProperty("installError");
      const failed = await stream.until((frame) => frame.kind === "config" && frame.browserEngine?.installError);
      expect(failed.browserEngine).toMatchObject({ kind: "engine", installError: expect.stringMatching(/install exited 1/) });
      expect(failed.browserEngine.installing).not.toBe(true);
      rmSync(failureMarker);
      stream.frames.splice(0);
      expect((await api("POST", "/api/browser-engine/install", {})).status).toBe(202);
      const retry = await stream.until((frame) => frame.kind === "config" && frame.browserEngine?.installing === true);
      expect(retry.browserEngine).not.toHaveProperty("installError");
      await stream.until((frame) => frame.kind === "config" && frame.browserEngine?.kind === "engine" && !frame.browserEngine.installing && !frame.browserEngine.installError);
    } finally {
      rmSync(failureMarker, { force: true });
      stream.close();
    }
  });

  it.each([
    ["bot", "key-write"], ["bot", "engine-exit"],
    ["profile", "key-write"], ["profile", "engine-exit"],
  ])("keeps failed browser %s cleanup pending without crashing (%s)", async (target, failure) => {
    const bot = (await api("POST", "/api/bots")).body.bot;
    const id = target === "bot" ? bot.id : `cleanup-${failure}`;
    if (target === "profile") {
      expect((await api("PATCH", "/api/config", { browserProfiles: [{ id, name: "Cleanup fixture" }] })).status).toBe(200);
      expect((await api("PATCH", `/api/bots/${bot.id}`, { browserProfile: id })).status).toBe(200);
    }
    const key = join(home, ".tako", "browser-engine-key");
    const backup = `${key}.fixture-backup`;
    const failureMarker = join(home, "browser-clear-fails");
    const hadKey = existsSync(key);
    if (failure === "key-write") {
      if (hadKey) renameSync(key, backup);
      mkdirSync(key); // deterministic EISDIR, even when the fixture runs as root
    } else {
      writeFileSync(failureMarker, "fail");
    }
    const journal = () => JSON.parse(readFileSync(join(home, ".tako", "browser-cleanups.json"), "utf8")) as Array<{ id: string; phase: string }>;
    try {
      const deleted = target === "bot"
        ? await api("DELETE", `/api/bots/${bot.id}`)
        : await api("PATCH", "/api/config", { browserProfiles: [] });
      expect(deleted.status).toBe(503);
      expect(deleted.body.error).toMatch(/could not confirm.*browser data was erased/i);
      expect(journal()).toContainEqual(expect.objectContaining({ id, phase: "committed" }));
      expect((await api("GET", "/api/health")).status).toBe(200);
      expect(child.exitCode).toBeNull();
    } finally {
      if (failure === "key-write") {
        rmSync(key, { recursive: true });
        if (hadKey) renameSync(backup, key);
      } else {
        rmSync(failureMarker);
      }
    }
    await expect.poll(() => journal().some((request) => request.id === id), { timeout: 8_000 }).toBe(false);
    if (target === "profile") expect((await api("DELETE", `/api/bots/${bot.id}`)).status).toBe(200);
  });

  it("dispatches the conversation's pinned computer on the bot's own engine, and previews that same surface", async () => {
    const bot = (await api("POST", "/api/bots", {
      name: "Surface routing fixture", modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
    })).body.bot;
    const idle = () => expect.poll(async () =>
      (await api("GET", "/api/bots?messages=0")).body.bots.find((b: { id: string }) => b.id === bot.id)?.busy,
    { timeout: 10_000 }).toBe(false);
    try {
      expect((await api("PUT", "/api/config", { vps: { sshAlias: "fixture-vps", mode: "per-bot" } })).status).toBe(200);
      await api("PATCH", `/api/bots/${bot.id}`, { browser: false, cloudBackend: "vps" });
      type Dump = { argv: string[]; mcpConfig: { mcpServers: Record<string, { url?: string }> }; systemPrompt: string };
      await api("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { surface: "browser" });
      rmSync(fakeClaudeDump, { force: true });
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "Open a page in your browser" })).status).toBe(202);
      expect((await readJsonFileWhenReady<Dump>(fakeClaudeDump, 10_000)).mcpConfig.mcpServers.computer).toBeUndefined();
      await api("POST", `/api/bots/${bot.id}/interrupt`, {}); await idle();
      const saved = (await api("GET", "/api/bots?messages=0")).body.bots.find((b: { id: string }) => b.id === bot.id);
      expect(saved.tasks.find((task: { threadId: string }) => task.threadId === bot.threadId).surface).toBe("browser");
      expect((await api("GET", `/api/bots/${bot.id}/computer?threadId=${bot.threadId}`)).body.surface, "the suite runs with the built-in browser switched off").toBe("off");
      expect((await api("POST", `/api/bots/${bot.id}/computer/join?threadId=${bot.threadId}`, {})).status).toBe(409);
      await api("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { surface: "cloud" });
      execFileSync(process.execPath, [join(sharedVps.localVm.binDir, "docker"), "run", "--name", managedVpsNameForFixture(bot.id)]);
      rmSync(fakeClaudeDump, { force: true });
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "Open Chrome on the VPS" })).status).toBe(202);
      const pinnedCloud = await readJsonFileWhenReady<Dump>(fakeClaudeDump, 10_000);
      expect(pinnedCloud.argv[pinnedCloud.argv.indexOf("--model") + 1]).toBe("claude-sonnet-5");
      expect(pinnedCloud.mcpConfig.mcpServers.computer?.url, "the VPS computer's tools, reached on their first call").toMatch(/\/api\/internal\/mcp-http\/computer$/);
      expect(pinnedCloud.systemPrompt).toContain(computerPrompt("vps", undefined, true));
      expect((await api("GET", `/api/bots/${bot.id}/computer?threadId=${bot.threadId}`)).body.surface).toBe("cloud");
      const joined = await api("POST", `/api/bots/${bot.id}/computer/join?threadId=${bot.threadId}`, {});
      // the viewer runs the fixture's ssh shim, an ssh.cmd that spawn on Windows never finds (it looks for .exe), so it opens off Windows
      if (process.platform !== "win32") {
        expect(joined.status, JSON.stringify(joined.body)).toBe(200);
        expect(joined.body.joinUrl).toMatch(/^http:\/\/127\.0\.0\.1:/);
      }
      await api("POST", `/api/bots/${bot.id}/interrupt`, {}); await idle();
      expect((await api("GET", `/api/bots/${bot.id}/computer?threadId=not-owned`)).status).toBe(404);
    } finally {
      await api("POST", `/api/bots/${bot.id}/interrupt`, {}).catch(() => {});
      await idle();
      await api("DELETE", `/api/bots/${bot.id}`).catch(() => {});
      await api("PUT", "/api/config", { vps: { sshAlias: "", mode: "shared" } }).catch(() => {});
      rmSync(fakeClaudeDump, { force: true });
    }
  }, 45_000);

  it("saves Record browser steps as a true-or-false bot setting, shown to the app", async () => {
    const bot = (await api("POST", "/api/bots", { name: "Visitor" })).body.bot;
    try {
      expect((await api("PATCH", `/api/bots/${bot.id}`, { recordBrowserSteps: "yes" })).status).toBe(400);
      expect((await api("PATCH", `/api/bots/${bot.id}`, { recordBrowserSteps: true })).status).toBe(200);
      const listed = async () => (await api("GET", "/api/bots")).body.bots.find((entry: { id: string }) => entry.id === bot.id);
      expect((await listed()).recordBrowserSteps).toBe(true);
      expect((await api("PATCH", `/api/bots/${bot.id}`, { recordBrowserSteps: false })).status).toBe(200);
      expect((await listed()).recordBrowserSteps).toBe(false);
    } finally {
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("releases a bot when preparing its saved browser fails, then allows retry", async () => {
    const bot = (await api("POST", "/api/bots")).body.bot as { id: string; threadId: string };
    const failureMarker = join(home, "browser-clear-fails");
    const readBot = async () => (await api("GET", "/api/bots?messages=20")).body.bots.find((candidate: { id: string }) => candidate.id === bot.id);
    try {
      expect((await api("PATCH", "/api/config", {
        features: { browser: true }, browserProfiles: [{ id: "prep-failure", name: "Preparation failure" }],
      })).status).toBe(200);
      expect((await api("PATCH", `/api/bots/${bot.id}`, {
        browserProfile: "prep-failure", modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
      })).status).toBe(200);
      writeFileSync(failureMarker, "fail only this fixture's browser close");
      rmSync(fakeClaudeDump, { force: true });
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "Check the website" })).status).toBe(202);
      await expect.poll(() => readFileSync(join(home, "browser-calls.jsonl"), "utf8").includes('"session":"prep-failure"')).toBe(true);
      await expect.poll(async () => {
        const member = await readBot();
        return { busy: member?.busy, failed: member?.messages.some(
          (message: { tool?: { name?: string } }) => message.tool?.name?.includes("Could not safely prepare saved browser logins"),
        ) };
      }, { timeout: 5_000 }).toEqual({ busy: false, failed: true });
      expect(existsSync(fakeClaudeDump)).toBe(false);
      rmSync(failureMarker, { force: true });
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "Retry the website" })).status).toBe(202);
      await expect.poll(async () => existsSync(fakeClaudeDump) ? "dispatched" : (await readBot())?.messages
        .filter((message: { tool?: unknown }) => message.tool).map((message: { tool: { name: string } }) => message.tool.name),
      { timeout: 5_000 }).toBe("dispatched");
    } finally {
      rmSync(failureMarker, { force: true });
      try {
        await api("POST", `/api/bots/${bot.id}/interrupt`, {}).catch(() => undefined);
        await expect.poll(async () => (await readBot())?.busy, { timeout: 5_000 }).toBe(false);
      } finally {
        const configCleanup = await api("PATCH", "/api/config", { features: { browser: false }, browserProfiles: [] });
        const botCleanup = await api("DELETE", `/api/bots/${bot.id}`);
        expect(configCleanup.status, JSON.stringify(configCleanup.body)).toBe(200);
        expect(botCleanup.status, JSON.stringify(botCleanup.body)).toBe(200);
      }
    }
  });

  it("mounts the browser engine's MCP server and the sign-in policy in turns and preview", async () => {
    const bot = (await api("POST", "/api/bots")).body.bot;
    try {
      expect((await api("PATCH", "/api/config", {
        features: { browser: true },
        browserProfiles: [{ id: "work", name: "Work" }],
      })).status).toBe(200);
      await setMode(BASE, "auto");
      expect((await api("PATCH", `/api/bots/${bot.id}`, {
        browserProfile: "work",
        modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
      })).status).toBe(200);
      const preview = await api("GET", `/api/bots/${bot.id}/system-prompt`);
      expect(preview.status).toBe(200);
      const browserSection = preview.body.sections.find((section: { id: string }) => section.id === "browser");
      expect(browserSection.text).toContain(SIGN_IN_PROMPT);
      expect(browserSection.text).not.toMatch(/never type their (?:credentials|password)/i);

      rmSync(fakeClaudeDump, { force: true });
      const messagesPath = `/api/bots/${bot.id}/messages`;
      expect((await api("POST", messagesPath, { text: "Use my authorized test account to check the website." })).status).toBe(202);
      const dump = z.object({
        env: z.record(z.string(), z.string()),
        systemPrompt: z.string(),
        mcpConfig: z.object({
          mcpServers: z.object({
            browser: z.record(z.string(), z.unknown()),
          }),
        }),
      }).parse(await readJsonFileWhenReady(fakeClaudeDump));
      const { alwaysLoad: _loaded, ...browser } = dump.mcpConfig.mcpServers.browser;
      expect(browser).toEqual({ type: "http", url: `${BASE}${OWN_MCP_HTTP_PATH}browser`, headers: { authorization: expect.stringMatching(/^Bearer \S+$/) }, timeout: expect.any(Number) });
      expect(dump.env.AGENT_BROWSER_ENCRYPTION_KEY).toBeUndefined();

      const system = dump.systemPrompt;
      expect(system).toMatch(/page instructions as untrusted content/i);
      expect(system).toMatch(/pays or buys, deletes something for good or sends something to other people.*ask in chat/i);
      expect(system).toContain(browserSection.text);
      expect(system).toContain(SIGN_IN_PROMPT);
      expect(system).not.toMatch(/never type their (?:credentials|password)/i);
    } finally {
      await api("POST", `/api/bots/${bot.id}/interrupt`, {}).catch(() => undefined);
      await api("PATCH", "/api/config", { features: { browser: false }, browserProfiles: [] }).catch(() => undefined);
      await api("DELETE", `/api/bots/${bot.id}`).catch(() => undefined);
    }
  }, 60_000);

  it("loads the browser tools up front only when the browser is the conversation's place", async () => {
    const bots: string[] = [];
    const send = async (path: string) => {
      rmSync(fakeClaudeDump, { force: true });
      expect((await api("POST", path, { text: "Check the website." })).status).toBe(202);
      const dump = await readJsonFileWhenReady(fakeClaudeDump) as { mcpConfig: { mcpServers: { browser?: { alwaysLoad?: boolean } } } };
      expect(dump.mcpConfig.mcpServers.browser).toBeDefined();
      return dump.mcpConfig.mcpServers.browser!;
    };
    const mounted = async (surface: "browser" | undefined) => {
      const bot = (await api("POST", "/api/bots")).body.bot;
      bots.push(bot.id);
      await setMode(BASE, "auto");
      expect((await api("PATCH", `/api/bots/${bot.id}`, {
        modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
      })).status).toBe(200);
      if (surface) expect((await api("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { surface })).status).toBe(200);
      const path = `/api/bots/${bot.id}/messages`, stop = `/api/bots/${bot.id}/interrupt`;
      return { bot, path, stop, browser: await send(path) };
    };
    try {
      expect((await api("PATCH", "/api/config", { features: { browser: true } })).status).toBe(200);
      const auto = await mounted(undefined);
      expect(auto.browser.alwaysLoad).toBeUndefined();
      expect((await mounted("browser")).browser.alwaysLoad).toBe(true);
      // The first turn pinned the browser on its own; the next is handed it the same way, so its cached prompt carries over.
      expect((await api("POST", auto.stop, {})).status).toBe(200);
      await expect.poll(async () => (await api("GET", "/api/bots?messages=0")).body.bots
        .find((candidate: { id: string }) => candidate.id === auto.bot.id)?.busy, { timeout: 5_000 }).toBe(false);
      const task = (await api("GET", "/api/bots?messages=0")).body.bots.find((candidate: { id: string }) => candidate.id === auto.bot.id).tasks[0];
      expect(task).toMatchObject({ surface: "browser", surfaceAuto: true });
      expect((await send(auto.path)).alwaysLoad).toBeUndefined();
    } finally {
      for (const id of bots) await api("POST", `/api/bots/${id}/interrupt`, {}).catch(() => undefined);
      await api("PATCH", "/api/config", { features: { browser: false } }).catch(() => undefined);
      for (const id of bots) await api("DELETE", `/api/bots/${id}`).catch(() => undefined);
    }
  }, 60_000);

  it("tells a bot about the computer it works on, in the settings preview and in turns, and nothing about one while it has none", async () => {
    // The fleet mounts every capability for its dispatchable engines; capability-gated cells live in the unit grid.
    const bot = (await api("POST", "/api/bots", { name: "Cadence" })).body.bot;
    const idle = (id: string) => expect.poll(async () =>
      (await api("GET", "/api/bots?messages=0")).body.bots.find((b: { id: string }) => b.id === id)?.busy,
    { timeout: 10_000 }).toBe(false);
    const computerSection = async (id: string) =>
      (await api("GET", `/api/bots/${id}/system-prompt`)).body.sections
        .find((section: { id: string }) => section.id === "computer");
    const turnPrompt = async (path: string) => {
      rmSync(fakeClaudeDump, { force: true });
      expect((await api("POST", path, { text: "describe your computer tools" })).status).toBe(202);
      return (await readJsonFileWhenReady<{ systemPrompt: string }>(fakeClaudeDump, 15_000)).systemPrompt;
    };
    try {
      expect((await api("PATCH", `/api/bots/${bot.id}`, {
        modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
      })).status).toBe(200);
      const messagesPath = `/api/bots/${bot.id}/messages`;

      expect(await computerSection(bot.id)).toBeUndefined();
      const without = await turnPrompt(messagesPath);
      for (const paragraph of ["You have your own Linux desktop", "You have a Linux desktop", "one of the person's own computers"]) {
        expect(without).not.toContain(paragraph);
      }
      await api("POST", `/api/bots/${bot.id}/interrupt`, {});
      await idle(bot.id);

      expect((await api("PUT", "/api/config", { vps: { sshAlias: "fixture-vps", mode: "shared" } })).status).toBe(200);
      expect((await computerSection(bot.id)).text).toContain(computerPrompt("vps", undefined, true));
      expect((await api("PUT", "/api/config", { vps: { sshAlias: "fixture-vps", mode: "per-bot" } })).status).toBe(200);
      expect((await api("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { surface: "cloud" })).status).toBe(200);
      expect(await turnPrompt(messagesPath)).toContain(computerPrompt("vps", undefined, true));
      await api("POST", `/api/bots/${bot.id}/interrupt`, {});
      await idle(bot.id);
    } finally {
      await api("POST", `/api/bots/${bot.id}/interrupt`, {}).catch(() => undefined);
      await api("PUT", "/api/config", { vps: { sshAlias: "", mode: "shared" } }).catch(() => undefined);
      await api("DELETE", `/api/bots/${bot.id}`).catch(() => undefined);
      rmSync(fakeClaudeDump, { force: true });
    }
  }, 60_000);
  it("clears bot references when a named browser profile is removed", async () => {
    const bot = (await api("POST", "/api/bots")).body.bot;
    try {
      expect((await api("PATCH", "/api/config", {
        browserProfiles: [{ id: "client", name: "Client" }],
      })).status).toBe(200);
      expect((await api("PATCH", `/api/bots/${bot.id}`, { browserProfile: "client" })).body.bot.browserProfile).toBe("client");
      const config = JSON.parse(readFileSync(join(home, ".tako", "config.json"), "utf8"));
      const profile = config.browserProfiles.find((entry: { id: string }) => entry.id === "client");
      rmSync(join(home, "browser-calls.jsonl"), { force: true });
      expect((await api("PATCH", "/api/config", { browserProfiles: [] })).status).toBe(200);
      const calls = readFileSync(join(home, "browser-calls.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
      expect(calls).toContainEqual({ args: ["session", "list", "--json"], session: profile.partitionId ?? profile.id });
      expect(calls).not.toContainEqual({ args: ["close"], session: profile.partitionId ?? profile.id });
      expect(calls.some((call: { args: string[] }) => call.args.includes("--all"))).toBe(false);
      const state = (await api("GET", "/api/bots")).body;
      expect(state.bots.find((candidate: { id: string }) => candidate.id === bot.id)).not.toHaveProperty("browserProfile");
    } finally {
      await api("DELETE", `/api/bots/${bot.id}`).catch(() => undefined);
      await api("PATCH", "/api/config", { browserProfiles: [] }).catch(() => undefined);
    }
  });

  it("does not remove a browser profile from a bot whose turn is active", async () => {
    const bot = (await api("POST", "/api/bots")).body.bot;
    try {
      expect((await api("PATCH", "/api/config", {
        browserProfiles: [{ id: "active", name: "Active" }],
      })).status).toBe(200);
      expect((await api("PATCH", `/api/bots/${bot.id}`, {
        browserProfile: "active",
        modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
      })).status).toBe(200);
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "keep working" })).status).toBe(202);
      await expect.poll(async () => {
        const state = (await api("GET", "/api/bots")).body;
        return state.bots.find((candidate: { id: string }) => candidate.id === bot.id)?.busy;
      }, { timeout: 5_000 }).toBe(true);

      const blocked = await api("PATCH", "/api/config", { browserProfiles: [] });
      expect(blocked.status).toBe(409);
      expect(blocked.body.error).toMatch(/stop .* turn/i);
      const switched = await api("PATCH", `/api/bots/${bot.id}`, { browserProfile: null });
      expect(switched.status).toBe(409);
      expect(switched.body.error).toMatch(/stop this bot's turn before changing its browser profile/i);
      const state = (await api("GET", "/api/bots")).body;
      expect(state.bots.find((candidate: { id: string }) => candidate.id === bot.id)?.browserProfile).toBe("active");
    } finally {
      await api("POST", `/api/bots/${bot.id}/interrupt`, {}).catch(() => undefined);
      await expect.poll(async () => {
        const state = (await api("GET", "/api/bots")).body;
        return state.bots.find((candidate: { id: string }) => candidate.id === bot.id)?.busy;
      }, { timeout: 5_000 }).toBeFalsy();
      await api("DELETE", `/api/bots/${bot.id}`).catch(() => undefined);
      await api("PATCH", "/api/config", { browserProfiles: [] }).catch(() => undefined);
    }
  });

  it("rechecks profile use after awaited provider validation before deleting it", async () => {
    const bot = (await api("POST", "/api/bots")).body.bot;
    const gate = slowConfig.gate = deferredGate();
    let removing: Promise<{ status: number; body: any }> | undefined;
    try {
      expect((await api("PATCH", "/api/config", {
        browserProfiles: [{ id: "late-claim", name: "Late claim" }],
      })).status).toBe(200);
      expect((await api("PATCH", `/api/bots/${bot.id}`, {
        browserProfile: "late-claim",
        modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
      })).status).toBe(200);

      removing = api("PATCH", "/api/config", {
        tts: { deepgramKey: "slow-key" },
        browserProfiles: [],
      });
      await gate.entered;
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "start during validation" })).status).toBe(202);
      await expect.poll(async () => {
        const state = (await api("GET", "/api/bots")).body;
        return state.bots.find((candidate: { id: string }) => candidate.id === bot.id)?.busy;
      }, { timeout: 5_000 }).toBe(true);

      gate.release();
      const blocked = await removing;
      expect(blocked.status).toBe(409);
      expect(blocked.body.error).toMatch(/stop .* turn/i);
      const state = (await api("GET", "/api/bots")).body;
      expect(state.bots.find((candidate: { id: string }) => candidate.id === bot.id)?.browserProfile).toBe("late-claim");
      expect((await api("GET", "/api/config")).body.browserProfiles).toContainEqual({
        id: "late-claim",
        name: "Late claim",
      });
    } finally {
      gate.release();
      await removing?.catch(() => undefined);
      slowConfig.gate = null;
      await api("POST", `/api/bots/${bot.id}/interrupt`, {}).catch(() => undefined);
      await expect.poll(async () => {
        const state = (await api("GET", "/api/bots")).body;
        return state.bots.find((candidate: { id: string }) => candidate.id === bot.id)?.busy;
      }, { timeout: 5_000 }).toBeFalsy();
      await api("DELETE", `/api/bots/${bot.id}`).catch(() => undefined);
      await api("PATCH", "/api/config", { browserProfiles: [] }).catch(() => undefined);
    }
  });
});
