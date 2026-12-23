import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { ownMcpServers } from "./own-mcp-servers.ts";
import { thisMachine } from "./setup-import.ts";

const homes: string[] = [];
afterEach(() => { for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true }); });

function computer(files: Record<string, unknown>, env: Record<string, string> = {}, platform: NodeJS.Platform = "linux") {
  const home = mkdtempSync(join(tmpdir(), "dusk-own-mcp-"));
  homes.push(home);
  const write = (path: string, content: unknown) => {
    mkdirSync(dirname(join(home, path)), { recursive: true });
    writeFileSync(join(home, path), typeof content === "string" ? content : JSON.stringify(content));
  };
  for (const [path, content] of Object.entries(files)) write(path, content);
  const machine = { ...thisMachine(), home, platform, env };
  return { write, read: (added: Record<string, unknown> = {}) => ownMcpServers(added, machine), servers: (added: Record<string, unknown> = {}) => ownMcpServers(added, machine).servers };
}

const claude = (mcpServers: Record<string, unknown>) => ({ ".claude.json": { mcpServers } });

describe("the MCP servers of the person's AI apps", () => {
  it("lists each with the app it comes from, and one that is in two apps once", () => {
    const { servers } = computer({
      ...claude({ "My Notes": { command: "notes-mcp" } }),
      ".cursor/mcp.json": { mcpServers: { "my-notes": { command: "another" }, "same-thing": { command: "notes-mcp" }, files: { command: "files-mcp", args: ["--here"] } } },
      ".codex/config.toml": "[mcp_servers.docs]\nurl = \"https://docs.example.com/mcp\"\n",
    });
    expect(servers()).toEqual({
      "my-notes": { source: "claudeCode", spec: { command: "notes-mcp", args: [], env: {} } },
      files: { source: "cursor", spec: { command: "files-mcp", args: ["--here"], env: {} } },
      docs: { source: "codex", spec: { type: "http", url: "https://docs.example.com/mcp", headers: {} } },
    });
  });

  it("reads each app's file in that app's own shape, and none of a project's servers", () => {
    const { servers } = computer({
      ".claude.json": { projects: { "/work/app": { mcpServers: { "project-only": { command: "project-mcp" } } } }, mcpServers: { github: { type: "stdio", command: "github-mcp", env: { TOKEN: "t" } } } },
      ".config/Claude/claude_desktop_config.json": { mcpServers: { memory: { command: "memory-mcp" } } },
      ".cursor/mcp.json": '{ "mcpServers": { "notion": { "url": "https://notion.example.com/mcp", }, }, }',
      ".gemini/settings.json": `{
        // Gemini CLI allows comments
        "mcpServers": {
          "streamed": { "httpUrl": "https://streamed.example.com/mcp" },
          "events": { "url": "https://events.example.com/sse" }, /* an SSE server */
          "local": { "command": "local-mcp", "args": ["--port", 8080], "trust": true },
          "browser": { "command": "browser-mcp" },
          "no-command": { "args": ["x"] },
          "a-list": []
        }
      }`,
      ".codeium/windsurf/mcp_config.json": { mcpServers: { linear: { serverUrl: "https://linear.example.com/mcp" } } },
      ".config/Code/User/mcp.json": { servers: { playwright: { type: "stdio", command: "playwright-mcp" } }, inputs: [] },
    });
    expect(servers()).toEqual({
      github: { source: "claudeCode", spec: { command: "github-mcp", args: [], env: { TOKEN: "t" } } },
      memory: { source: "claudeDesktop", spec: { command: "memory-mcp", args: [], env: {} } },
      notion: { source: "cursor", spec: { type: "http", url: "https://notion.example.com/mcp", headers: {} } },
      streamed: { source: "gemini", spec: { type: "http", url: "https://streamed.example.com/mcp", headers: {} } },
      events: { source: "gemini", spec: { type: "sse", url: "https://events.example.com/sse", headers: {} } },
      local: { source: "gemini", spec: { command: "local-mcp", args: ["--port", "8080"], env: {} } },
      "mcp-browser": { source: "gemini", spec: { command: "browser-mcp", args: [], env: {} } },
      linear: { source: "windsurf", spec: { type: "http", url: "https://linear.example.com/mcp", headers: {} } },
      playwright: { source: "vscode", spec: { command: "playwright-mcp", args: [], env: {} } },
    });
  });

  it.each([
    ["darwin", "Library/Application Support/Claude"],
    ["win32", "AppData/Roaming/Claude"],
  ] as const)("finds Claude Desktop's file where %s keeps it", (platform, folder) => {
    const { servers } = computer({ [`${folder}/claude_desktop_config.json`]: { mcpServers: { memory: { command: "memory-mcp" } } } }, {}, platform);
    expect(servers()).toMatchObject({ memory: { source: "claudeDesktop" } });
  });

  it("leaves out only the file with a table header 60,000 levels deep", () => {
    const { servers } = computer({
      ".codex/config.toml": `[mcp_servers.evil.command${".a".repeat(60_000)}]\nx = 1\n[mcp_servers.fine]\ncommand = "fine-mcp"\n`,
      ".gemini/settings.json": { mcpServers: { ok: { command: "ok-mcp" } } },
    });
    expect(Object.keys(servers())).toEqual(["ok"]);
  });

  it("leaves out one the person added in Takodachi, by name or by what it runs, and one switched off in its app", () => {
    const { servers } = computer({
      ...claude({ notes: { command: "notes-mcp" }, files: { command: "files-mcp" } }),
      ".cursor/mcp.json": { mcpServers: { resting: { command: "resting-mcp", disabled: true } } },
      ".codex/config.toml": "[mcp_servers.off]\ncommand = \"off-mcp\"\nenabled = false\n",
    });
    expect(servers({ notes: { command: "mine" }, documents: { command: "files-mcp", enabled: false } })).toEqual({});
  });

  it("fills in the values an entry names, and gives nothing to start when one is missing here", () => {
    const { servers } = computer({
      ...claude({
        filled: { type: "http", url: "https://${HOST:-a.example.com}/mcp", headers: { Authorization: "Bearer ${TOKEN}" } },
        missing: { command: "x-mcp", env: { KEY: "${NOT_HERE}" } },
      }),
      ".cursor/mcp.json": { mcpServers: { cursor: { command: "c-mcp", env: { KEY: "${env:TOKEN}" } }, asks: { command: "a-mcp", args: ["${input:key}"] } } },
      ".gemini/settings.json": { mcpServers: { gemini: { command: "g-mcp", env: { KEY: "$TOKEN" } } } },
      ".codex/config.toml": "[mcp_servers.bearer]\nurl = \"https://b.example.com/mcp\"\nbearer_token_env_var = \"TOKEN\"\n[mcp_servers.literal]\ncommand = \"sh\"\nargs = [\"-c\", \"echo ${NOT_HERE}\"]\n",
    }, { TOKEN: "t0k" });
    const specs = Object.fromEntries(Object.entries(servers()).map(([name, server]) => [name, server.spec]));
    expect(specs).toEqual({
      filled: { type: "http", url: "https://a.example.com/mcp", headers: { Authorization: "Bearer t0k" } },
      missing: "value-missing",
      cursor: { command: "c-mcp", args: [], env: { KEY: "t0k" } },
      asks: "value-missing",
      gemini: { command: "g-mcp", args: [], env: { KEY: "t0k" } },
      bearer: { type: "http", url: "https://b.example.com/mcp", headers: { Authorization: "Bearer t0k" } },
      literal: { command: "sh", args: ["-c", "echo ${NOT_HERE}"], env: {} },
    });
  });

  it("says which listed server each app's entry is, and when an entry only shares its name", () => {
    const { read } = computer({
      ...claude({ "My Notes": { command: "notes-mcp" } }),
      ".codex/config.toml": "[mcp_servers.jottings]\ncommand = \"notes-mcp\"\n[mcp_servers.files]\ncommand = \"other-files\"\n",
    });
    expect(read({ files: { command: "files-mcp" } }).entries).toEqual([
      { source: "claudeCode", theirName: "My Notes", name: "my-notes", runsSameServer: true },
      { source: "codex", theirName: "jottings", name: "my-notes", runsSameServer: true },
      { source: "codex", theirName: "files", name: "files", runsSameServer: false },
    ]);
  });

  it("follows a change in the app's file, and a broken file hides only its own servers", () => {
    const { read, write } = computer({ ...claude({ notes: { command: "notes-mcp" } }), ".cursor/mcp.json": "{ not json" });
    const added = {};
    expect(Object.keys(read(added).servers)).toEqual(["notes"]);
    write(".claude.json", { mcpServers: { notes: { command: "notes-mcp" }, added: { command: "added-mcp" } } });
    expect(Object.keys(read(added).servers)).toEqual(["notes", "added"]);
  });
});
