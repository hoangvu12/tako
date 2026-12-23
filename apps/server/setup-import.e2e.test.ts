import { randomBytes } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, readlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { launchVerificationServer, runControlDusk, type VerificationServer } from "../../scripts/control-dusk.ts";

// The fixture server's HOME is its own disposable data folder, so the files planted here are the only ones it can find.
const SENTINEL = "SENTINEL-e2e-credential-51c0";

it("is refused on a server that is not the desktop app's own, where any local process is the owner's loopback", async () => {
  const headless = await launchVerificationServer();
  try {
    mkdirSync(join(headless.info.dataDir, ".claude", "skills", "notes"), { recursive: true });
    writeFileSync(join(headless.info.dataDir, ".claude", "skills", "notes", "SKILL.md"), "---\nname: notes\ndescription: Takes notes.\n---\n\nWrite it down.\n");
    for (const [method, body] of [["GET", undefined], ["POST", JSON.stringify({ tools: true })]] as const) {
      const response = await fetch(`${headless.info.url}/api/setup-import`, {
        method, headers: { "content-type": "application/json", origin: headless.info.url }, ...(body ? { body } : {}),
      });
      expect(response.status, method).toBe(403);
    }
  } finally {
    await headless.close();
  }
});

describe("bringing in another AI tool's setup through the desktop app's own server", () => {
  let fixture: VerificationServer;
  // As the desktop app runs it: every change carries the app's owner capability.
  const owner = randomBytes(32).toString("base64url");
  const realFetch = globalThis.fetch;
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${fixture.info.url}${path}`, {
      method,
      headers: { "content-type": "application/json", origin: fixture.info.url },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, text: await response.text() };
  };
  const put = (path: string, text: string) => {
    const full = join(fixture.info.dataDir, ...path.split("/"));
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, text);
  };
  /** One turn of `bot` on the fixture Claude: what it was told, how it was launched, and its task folder. */
  const turn = async (bot: { id: string; threadId: string }, text: string) => {
    const url = fixture.info.url;
    await runControlDusk(["send", "--bot", bot.id, "--task", bot.threadId, "--text", text, "--url", url]);
    await runControlDusk(["wait", "--bot", bot.id, "--task", bot.threadId, "--timeout", "60", "--url", url]);
    const dump = JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")) as { argv: string[]; cwd: string; systemPrompt?: string; prompt?: unknown };
    const linked = (family: string, name: string) => {
      try {
        const link = join(dump.cwd, family, "skills", name);
        // A Windows junction reads back with a \\?\ prefix.
        return lstatSync(link).isSymbolicLink() ? resolve(readlinkSync(link).replace(/^\\\\\?\\/, "")) : "not a link";
      } catch {
        return null;
      }
    };
    return { argv: dump.argv, system: dump.systemPrompt ?? "", message: JSON.stringify(dump.prompt ?? ""), linked };
  };
  const toldFolder = (system: string, name: string) => dirname(JSON.parse(new RegExp(`^- ${name}: .* Read (".*?")\\.$`, "m").exec(system)![1]!) as string);

  beforeAll(async () => {
    globalThis.fetch = (input, init = {}) => realFetch(input, { ...init,
      headers: { ...Object.fromEntries(new Headers(init.headers)), "x-dusk-desktop-owner": owner } });
    fixture = await launchVerificationServer({ ...process.env, DUSK_TEST_DESKTOP_OWNER_TOKEN: owner });
  });
  afterAll(async () => {
    globalThis.fetch = realFetch;
    await fixture?.close();
  });

  it("finds skills and an MCP server, has one copy of each skill on for the bots it is given to only, and adds the server switched off", async () => {
    put(".claude/skills/release-notes/SKILL.md", "---\nname: release-notes\ndescription: Writes release notes from merged changes.\n---\n\nRun scripts/collect.sh first.\n");
    put(".claude/skills/release-notes/scripts/collect.sh", "git log --oneline\n");
    put(".codex/skills/review-pr/SKILL.md", "---\nname: review-pr\ndescription: Reviews a pull request.\n---\n\nRead the diff.\n");
    put(".claude.json", JSON.stringify({
      oauthAccount: { accessToken: SENTINEL },
      skillUsage: { "release-notes": { usageCount: 7, lastUsedAt: 1 } },
      mcpServers: { github: { type: "stdio", command: "npx", args: ["-y", "@modelcontextprotocol/server-github"], env: { GITHUB_TOKEN: "ghp_e2e_secret" } } },
    }));
    put(".codex/auth.json", SENTINEL);
    put(".claude/.credentials.json", SENTINEL);

    const found = await api("GET", "/api/setup-import");
    expect(found.status).toBe(200);
    expect(JSON.parse(found.text)).toMatchObject({ tools: [{ name: "github", source: "claudeCode" }] });
    const brought = await api("POST", "/api/setup-import", { tools: true });
    expect(brought.status).toBe(200);
    expect(JSON.parse(brought.text)).toEqual({ tools: { added: ["github"], present: [], skipped: [] } });

    // The starter bot the welcome flow names, and a bot made afterwards the way the New bot dialog makes one.
    const starter = (JSON.parse((await api("GET", "/api/bots")).text) as { bots: Array<{ id: string; threadId: string }> }).bots[0]!;
    const later = JSON.parse((await api("POST", "/api/bots", { name: "Later Bot", useDefaults: false, requireAvailableModel: false })).text).bot as { id: string; threadId: string };
    const importable = async () => JSON.parse((await api("GET", "/api/app-skills/import")).text).skills as Array<{ id: string; name: string }>;
    const skills = await importable();
    expect(skills).toMatchObject([{ name: "release-notes", app: "claudeCode", uses: 7 }, { name: "review-pr", app: "codex" }]);
    const imported = await api("POST", "/api/app-skills/import", { ids: skills.map((skill) => skill.id), botId: starter.id });
    expect(JSON.parse(imported.text)).toMatchObject({ skills: [{ name: "release-notes" }, { name: "review-pr" }], failed: [], filesLeftOut: 0 });
    expect(await importable()).toEqual([]);
    expect((await turn(later, "Write the release notes")).system).not.toContain("release-notes");
    for (const { name } of skills) await api("PATCH", `/api/bots/${later.id}/skills/${name}`, { enabled: true });
    for (const bot of [starter, later]) {
      const skills = await api("GET", `/api/bots/${bot.id}/skills`);
      expect(JSON.parse(skills.text).skills).toEqual([
        expect.objectContaining({ name: "release-notes", enabled: true, source: "~/.claude/skills/release-notes" }),
        expect.objectContaining({ name: "review-pr", enabled: true, source: "~/.codex/skills/review-pr" }),
      ]);
      const told = await turn(bot, "Write the release notes");
      expect(readFileSync(join(toldFolder(told.system, "release-notes"), "scripts", "collect.sh"), "utf8")).toBe("git log --oneline\n");
      expect(told.linked(".claude", "release-notes")).toBe(toldFolder(told.system, "release-notes"));
      expect(told.linked(".agents", "review-pr")).toBe(toldFolder(told.system, "review-pr"));
    }
    // The prompt preview in Bot Settings says the same.
    const preview = JSON.parse((await api("GET", `/api/bots/${later.id}/system-prompt`)).text) as { sections: Array<{ id: string; text: string }> };
    expect(preview.sections.find((section) => section.id === "skills")?.text).toContain("- review-pr: Reviews a pull request.");
    // `/name` runs one too.
    const called = await turn(later, "/review-pr the open change");
    expect(called.message).toContain(
      // `message` is the prompt as JSON, so the sentence appears JSON-escaped (on Windows the path's \ twice over).
      JSON.stringify(`The user ran your review-pr skill with /review-pr. Read ${JSON.stringify(join(toldFolder(called.system, "review-pr"), "SKILL.md"))}`).slice(1, -1),
    );
    const mcp = await api("GET", "/api/mcp/servers");
    expect(JSON.parse(mcp.text).servers).toEqual([
      expect.objectContaining({ name: "github", command: "npx", envKeys: ["GITHUB_TOKEN"], enabled: false }),
    ]);

    expect(JSON.parse((await api("GET", "/api/setup-import")).text)).toMatchObject({ tools: [] });
    for (const said of [found.text, brought.text, imported.text, mcp.text]) {
      expect(said).not.toContain(SENTINEL);
      expect(said).not.toContain("ghp_e2e_secret");
    }
  });

  it("switches a skill from this computer off for one bot only", async () => {
    const bots = (JSON.parse((await api("GET", "/api/bots")).text) as { bots: Array<{ id: string; threadId: string; name: string }> }).bots;
    const later = bots.find((bot) => bot.name === "Later Bot")!;
    const starter = bots.find((bot) => bot !== later)!;
    const switched = await api("PATCH", `/api/bots/${later.id}/skills/review-pr`, { enabled: false });
    expect(switched.status).toBe(200);
    expect(JSON.parse(switched.text).skill).toMatchObject({ name: "review-pr", enabled: false });
    const enabled = async (botId: string) => Object.fromEntries((JSON.parse((await api("GET", `/api/bots/${botId}/skills`)).text).skills as Array<{ name: string; enabled: boolean }>)
      .map((skill) => [skill.name, skill.enabled]));
    expect(await enabled(later.id)).toEqual({ "release-notes": true, "review-pr": false });
    expect(await enabled(starter.id)).toEqual({ "release-notes": true, "review-pr": true });
    const told = await turn(later, "Review it");
    expect(told.system).not.toContain("review-pr");
    expect(told.linked(".agents", "review-pr")).toBeNull();
    expect((await api("PATCH", `/api/bots/${later.id}/skills/review-pr`, { enabled: true })).status).toBe(200);
    expect(await enabled(later.id)).toEqual({ "release-notes": true, "review-pr": true });
  });
});
