import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { addBotMcpServer, botFolderUse, keepInBotFolder } from "./mcp-bot-servers.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function dataDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "tako-mcp-bot-servers-"));
  dirs.push(dir);
  return dir;
}

function file(path: string, text = "print('hi')\n"): string {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, text);
  return path;
}

const python = (script: string) => ({ command: "/usr/bin/python3", args: [script], env: {} });

describe("keeping a conversation folder's server in the bot's own folder", () => {
  it("copies the folder under tools/, picks a free name, and points the server there", () => {
    const data = dataDir();
    file(join(data, "workspaces", "iris", "tools", "blender-mcp", "server.py"), "existing\n");
    const script = file(join(data, "task-workspaces", "iris", "t1", "blender-mcp", "server.py"), "made in a chat\n");
    file(join(data, "task-workspaces", "iris", "t1", "blender-mcp", "helper.py"));
    const server = { ...python(script), env: { BLENDER_ADDON: join(data, "task-workspaces", "iris", "t1", "blender-mcp", "addon") }, enabled: true };
    const kept = keepInBotFolder(server, botFolderUse(server, data) as never, data);
    if (!kept.ok) throw new Error(kept.error);
    const target = join(data, "workspaces", "iris", "tools", "blender-mcp-2");
    expect(kept.server.args).toEqual([join(target, "server.py")]);
    expect(kept.server.env.BLENDER_ADDON).toBe(join(target, "addon"));
    expect(readFileSync(join(target, "server.py"), "utf8")).toBe("made in a chat\n");
    expect(existsSync(join(target, "helper.py"))).toBe(true);
    expect(readFileSync(join(data, "workspaces", "iris", "tools", "blender-mcp", "server.py"), "utf8")).toBe("existing\n");
  });

  it("refuses to write through a tools link the bot pointed elsewhere", () => {
    const data = dataDir();
    const elsewhere = join(data, "elsewhere");
    mkdirSync(elsewhere, { recursive: true });
    mkdirSync(join(data, "workspaces", "iris"), { recursive: true });
    symlinkSync(elsewhere, join(data, "workspaces", "iris", "tools"));
    const server = { ...python(file(join(data, "task-workspaces", "iris", "t1", "srv", "server.py"))), enabled: true };
    const kept = keepInBotFolder(server, botFolderUse(server, data) as never, data);
    expect(kept.ok).toBe(false);
    expect(existsSync(join(elsewhere, "srv"))).toBe(false);
  });

  it("says so when the conversation folder is gone", () => {
    const data = dataDir();
    const server = { ...python(join(data, "task-workspaces", "iris", "gone", "srv", "server.py")), enabled: true };
    expect(keepInBotFolder(server, botFolderUse(server, data) as never, data)).toEqual({ ok: false, error: expect.stringMatching(/folder is gone/) });
  });
});

describe("a bot adding a server for itself alone", () => {
  it("makes a plain command and a URL server its own", () => {
    const data = dataDir();
    const plain = addBotMcpServer({}, { name: "notes", command: "npx", args: ["-y", "@x/notes-mcp"] }, "iris", data, "me");
    expect(plain.ok && plain.server).toEqual({ command: "npx", args: ["-y", "@x/notes-mcp"], env: {}, enabled: false, bot: "iris" });
    const url = addBotMcpServer({}, { name: "linear", url: "https://mcp.linear.app/mcp" }, "iris", data, "me");
    expect(url.ok && url.server).toEqual({ type: "http", url: "https://mcp.linear.app/mcp", headers: {}, enabled: false, bot: "iris" });
    expect(url.ok && url.next.linear).toBe(url.ok && url.server);
  });

  it("leaves a URL server for every bot every bot's", () => {
    const data = dataDir();
    const url = addBotMcpServer({}, { name: "linear", url: "https://mcp.linear.app/mcp" }, "iris", data, "every_bot");
    expect(url.ok && "bot" in url.server).toBe(false);
  });
});

describe("a bot adding a server for every bot", () => {
  it("keeps files from a conversation folder in its own folder, and the server stays every bot's", () => {
    const data = dataDir();
    const script = file(join(data, "task-workspaces", "iris", "t1", "srv", "server.py"));
    const added = addBotMcpServer({}, { name: "blender", ...python(script) }, "iris", data, "every_bot");
    if (!added.ok) throw new Error(added.error);
    expect(added.server).toEqual({ ...python(join(data, "workspaces", "iris", "tools", "srv", "server.py")), enabled: false });
    expect(added.moved).toHaveLength(1);
    const theirs = addBotMcpServer({}, { name: "theirs", ...python(join(data, "workspaces", "paul", "s.py")) }, "iris", data, "every_bot");
    expect(theirs.ok && theirs.server, "another bot's files are reachable here").toMatchObject({ args: [join(data, "workspaces", "paul", "s.py")] });
    expect(theirs.ok && "bot" in theirs.server).toBe(false);
  });
});
