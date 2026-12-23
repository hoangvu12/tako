import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { ownMcpServers } from "./own-mcp-servers.ts";
import { thisMachine } from "./setup-import.ts";

const homes: string[] = [];
afterEach(() => { for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true }); });

function computer(files: Record<string, unknown>, env: Record<string, string> = {}) {
  const home = mkdtempSync(join(tmpdir(), "dusk-own-mcp-"));
  homes.push(home);
  const write = (path: string, content: unknown) => {
    mkdirSync(dirname(join(home, path)), { recursive: true });
    writeFileSync(join(home, path), typeof content === "string" ? content : JSON.stringify(content));
  };
  for (const [path, content] of Object.entries(files)) write(path, content);
  const machine = { ...thisMachine(), home, platform: "linux" as const, env };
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
