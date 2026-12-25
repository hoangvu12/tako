import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { afterEach, expect, it } from "vite-plus/test";

import { APP_ACCOUNTS_FILE } from "../app-accounts/store.ts";
import { APP_TOKENS_FILE, APP_TOKENS_KEY_FILE } from "../app-tokens/store.ts";
import { SEAL_IDENTITY_FILE } from "../card-seal.ts";
import { EMAIL_FILE, EMAIL_KEY_FILE } from "../email/store.ts";
import { KEYS_OF_THIS_DEVICE_FILE, SHARED_KEYS_FILE } from "../home/keys.ts";
import { CONTACTS_FILE, CONTACTS_KEY_FILE } from "../host/vault-contacts.ts";
import { LOGINS_FILE, LOGINS_KEY_FILE } from "../login-store.ts";
import { WEBHOOK_KEY_FILE } from "../webhooks.ts";
import { codexAccess } from "../testing/codex-access.ts";
import { namedApprovalParams } from "./codex-read-profile.ts";
import { claudeDenyRules, claudeRulePath, engineReadScope } from "./engine-read-scope.ts";

const roots: string[] = [];
afterEach(() => { for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function dataDir() {
  const root = mkdtempSync(join(tmpdir(), "tako-read-scope-"));
  roots.push(root);
  const data = join(root, "data"), home = join(root, "home"), project = join(root, "project");
  const chat = join(data, "task-workspaces", "b1", "t1"), otherChat = join(data, "task-workspaces", "b2", "t9");
  for (const dir of [join(chat, "context-archive"), otherChat, join(data, "workspaces", "b1"), join(data, "engine-homes"), home, project]) mkdirSync(dir, { recursive: true });
  return { data, home, project, chat, otherChat };
}

const covers = (paths: readonly string[], target: string) => paths.some((path) => target === path || target.startsWith(`${path}/`) || target.startsWith(`${path}${sep}`));

function askAccess(scope: ReturnType<typeof engineReadScope>, cwd: string, path: string, workspace: Record<string, unknown> = {}) {
  const { config } = namedApprovalParams("ask", { scope, cwd }, { sandbox_workspace_write: { exclude_slash_tmp: true, exclude_tmpdir_env_var: true, ...workspace } });
  const { filesystem } = Object.values(config!.permissions as Record<string, { filesystem: Record<string, string> }>)[0]!;
  return codexAccess(filesystem, cwd, path);
}

it("leaves the chat's own folder readable to Claude and Codex from a project folder, and hides other bots' chats", () => {
  const { data, home, project, chat, otherChat } = dataDir();
  const scope = engineReadScope({ dataDir: data, home, cwd: project, botId: "b1", threadId: "t1" });
  expect(scope.readable).toContain(chat);
  const archive = join(chat, "context-archive", "through-m4.md");
  expect(covers(scope.hidden, archive)).toBe(false);
  expect(covers(scope.hidden, otherChat)).toBe(true);
  const denied = (path: string) => claudeDenyRules(scope).some((rule) => rule.startsWith("Read(") && covers([rule.slice(5, -1).replace(/\/\*\*$/, "")], claudeRulePath(path)));
  expect(denied(archive)).toBe(false);
  expect(denied(join(otherChat, "notes.md"))).toBe(true);
  expect(askAccess(scope, project, archive)).toBe("read");
  expect(askAccess(scope, project, join(otherChat, "notes.md"))).toBe("none");
  expect(askAccess(scope, project, project)).toBe("write");
});

it.skipIf(process.platform !== "linux").each([
  ["a project folder", (at: ReturnType<typeof dataDir>) => ({ cwd: at.project })],
  ["a folder that holds the data folder", (at: ReturnType<typeof dataDir>) => ({ cwd: dirname(at.data) })],
  ["a project folder, with a wider folder writable in config.toml", (at: ReturnType<typeof dataDir>) => ({ cwd: at.project, workspace: { writable_roots: [dirname(at.data)] } })],
])("gives a Codex command in %s only the bot's own part of the data folder", (_, setup) => {
  const at = dataDir();
  const { cwd, workspace } = { workspace: {}, ...setup(at) };
  const usual = join(at.home, "notes");
  mkdirSync(usual);
  const scope = engineReadScope({ dataDir: at.data, home: at.home, cwd, botId: "b1", threadId: "t1" });
  const access = (path: string) => askAccess(scope, cwd, path, workspace);
  for (const name of ["config.json", "never-listed.json", "bots/b9/SOUL.md"]) expect(access(join(at.data, name))).toBe("none");
  expect(access(join(at.chat, "context-archive", "through-m4.md"))).not.toBe("none");
  expect(access(usual)).not.toBe("none");
});

it.skipIf(process.platform !== "linux")("gives a Codex command no link that leads into the data folder", () => {
  const { data, home, project } = dataDir();
  symlinkSync(data, join(home, "shortcut"));
  symlinkSync(project, join(home, "work"));
  const scope = engineReadScope({ dataDir: data, home, cwd: project, botId: "b1", threadId: "t1" });
  expect(askAccess(scope, project, join(home, "shortcut"))).toBe("none");
  expect(askAccess(scope, project, join(home, "work"))).toBe("read");
});

it("hides every store of passwords and keys before it exists, so an engine already running cannot read one made later", () => {
  const { data, home, project } = dataDir();
  const { hidden } = engineReadScope({ dataDir: data, home, cwd: project, botId: "b1", threadId: "t1" });
  const stores = [EMAIL_FILE, EMAIL_KEY_FILE, LOGINS_FILE, LOGINS_KEY_FILE, CONTACTS_FILE, CONTACTS_KEY_FILE, APP_TOKENS_FILE, APP_TOKENS_KEY_FILE,
    APP_ACCOUNTS_FILE, SHARED_KEYS_FILE, KEYS_OF_THIS_DEVICE_FILE, WEBHOOK_KEY_FILE, SEAL_IDENTITY_FILE, join("e2b", "box", "id_ed25519")];
  expect(stores.filter((name) => !covers(hidden, join(data, name)))).toEqual([]);
});

it("adds nothing for the chat's folder when the chat works in it", () => {
  const { data, home, chat } = dataDir();
  const scope = engineReadScope({ dataDir: data, home, cwd: chat, botId: "b1", threadId: "t1" });
  expect(scope.readable).not.toContain(chat);
  expect(covers(scope.hidden, join(chat, "context-archive"))).toBe(false);
});
