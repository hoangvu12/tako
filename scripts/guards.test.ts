import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { removeTempDir } from "../apps/server/testing/cleanup.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const LOCALES = "apps/web/src/locales";
const HASH_OF_HELLO = "185f8db32271fe25f561a6fc938b2e264306ec304eda518007d1764826381969";

describe.skipIf(process.platform === "win32")("a push from a worktree without packages", () => {
  let dir = "";
  let repo = "";
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  const write = (files: Record<string, string>) => {
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(dirname(join(repo, file)), { recursive: true });
      writeFileSync(join(repo, file), text);
    }
  };
  const commit = (files: Record<string, string>) => {
    write(files);
    git("add", "-A");
    git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "-m", "change");
  };
  const pushHead = () => spawnSync("git", ["push", "server", "HEAD:refs/heads/work", "--force"], { cwd: repo, encoding: "utf8" });
  const push = (files: Record<string, string>) => {
    git("checkout", "-q", "--detach", "server/main");
    commit(files);
    return pushHead();
  };
  const beginElsewhere = (branch: string) => {
    git("checkout", "-q", "--detach", "server/main");
    git("checkout", "-q", "--orphan", branch);
    commit({ "docs/elsewhere.md": "one\n" });
  };

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "tako-guards-"));
    repo = join(dir, "repo");
    execFileSync("git", ["init", "-q", "--bare", join(dir, "server.git")]);
    execFileSync("git", ["init", "-q", repo]);
    for (const file of ["scripts/guards.mjs", "scripts/file-size-limits.mjs", "scripts/git-hooks"]) cpSync(join(ROOT, file), join(repo, file), { recursive: true });
    git("remote", "add", "server", join(dir, "server.git"));
    commit({
      "package.json": '{"version":"1.0.0"}',
      [`${LOCALES}/en.json`]: '{"server.hi":"Hello","menu.old":"Hello"}',
      [`${LOCALES}/de.json`]: '{"server.hi":"Hallo"}',
      [`${LOCALES}/source-hashes.json`]: `{"version":1,"locales":{"de":{"menu.old":"${HASH_OF_HELLO}"}}}`,
      "a.tsx": "export const a = 1;\n",
      "scripts/server-data/not-moved.json": '{"reads":["a.tsx","b.tsx"]}',
      "scripts/server-data/rule.ts": 'export const REVIEWED = { "a stream": ["stream.ts"] };',
      "scripts/testing/hand-written-controls.json": '{"a.tsx":{"control":2},"b.tsx":{"popup":1}}',
    });
    git("push", "-q", "server", "HEAD:refs/heads/main");
    git("fetch", "-q", "server");
    git("config", "core.hooksPath", "scripts/git-hooks");
  });
  afterAll(() => removeTempDir(dir));

  it("goes through when nothing is wrong", () => {
    const pushed = push({ "apps/server/a.ts": "export {};\n" });
    expect(pushed.status, pushed.stderr).toBe(0);
    expect(pushed.stdout).toBe("");
  });

  it.each([
    ["a conflict marker", { "docs/a.md": "<<<<<<< HEAD\none\n" }, "docs/a.md:1: leftover conflict marker"],
    ["a server line without German", { [`${LOCALES}/en.json`]: '{"server.hi":"Hello","server.bye":"Bye"}' }, "no German line for server.bye"],
    ["a cast to one of the server's lines", { "apps/server/say.ts": "import type { ServerLineKey } from \"./server-lines.ts\";\nexport const key = \"menu.old\" as ServerLineKey;\n" }, "apps/server/say.ts:2: a cast hides a line"],
    ["a new file over its size", { "apps/server/big.ts": "\n".repeat(1001) }, "apps/server/big.ts is 1001 lines"],
    ["hashes recorded before a release", { [`${LOCALES}/source-hashes.json`]: `{"version":1,"locales":{"de":{"server.hi":"${HASH_OF_HELLO}"}}}` }, "recorded at a release only"],
    ["a page put back among those that ask by themselves", { "scripts/server-data/not-moved.json": '{"reads":["a.tsx","b.tsx","moved.tsx"]}' }, "moved.tsx was not on the list of reads"],
    ["one more hand-written button", { "scripts/testing/hand-written-controls.json": '{"a.tsx":{"control":2},"b.tsx":{"popup":1},"c.tsx":{"control":1}}' }, "hand-written controls only gets shorter"],
    ["a class that asks what its group contains", { "apps/web/src/A.tsx": 'export const a = "group-has-aria-expanded:opacity-0";\n' }, "apps/web/src/A.tsx:1: group-has-aria-expanded:opacity-0 makes Chrome recheck the whole page"],
    ["a class for any element after any other", { "apps/web/src/A.tsx": 'export const a = "[&>*+*]:-ms-1";\n' }, "put the class on the items themselves"],
    ["a style for the first child of what contains something", { "apps/web/src/a.css": ".a:has(> .b) > :first-child { height: 48px; }\n" }, "give the child an attribute"],
  ])("is refused for %s", (_, files, reason) => {
    const pushed = push(files);
    expect(pushed.status).toBe(1);
    expect(pushed.stderr).toContain(reason);
  });

  it("may take a page off the list, and put one on it that was exempt until now", () => {
    const pushed = push({ "scripts/server-data/not-moved.json": '{"reads":["b.tsx","stream.ts"]}' });
    expect(pushed.status, pushed.stderr).toBe(0);
  });

  it("may put a page that is on the list in another folder", () => {
    git("checkout", "-q", "--detach", "server/main");
    mkdirSync(join(repo, "pages"));
    git("mv", "a.tsx", "pages/a.tsx");
    commit({ "scripts/server-data/not-moved.json": '{"reads":["pages/a.tsx","b.tsx"]}' });
    const pushed = pushHead();
    expect(pushed.status, pushed.stderr).toBe(0);
  });

  it("may move a hash along when its text gets another key", () => {
    const pushed = push({ [`${LOCALES}/en.json`]: '{"server.hi":"Hello","menu.new":"Hello"}', [`${LOCALES}/source-hashes.json`]: `{"version":1,"locales":{"de":{"menu.new":"${HASH_OF_HELLO}"}}}` });
    expect(pushed.status, pushed.stderr).toBe(0);
  });

  it("may record hashes together with a new version", () => {
    const pushed = push({ "package.json": '{"version":"1.0.1"}', [`${LOCALES}/source-hashes.json`]: `{"version":1,"locales":{"de":{"server.hi":"${HASH_OF_HELLO}"}}}` });
    expect(pushed.status, pushed.stderr).toBe(0);
  });

  it("is refused for a history that does not begin where main's does", () => {
    beginElsewhere("elsewhere");
    const pushed = pushHead();
    expect(pushed.status).toBe(1);
    expect(pushed.stderr).toContain("does not begin at main's first commit");
  });

  it("is refused when another beginning is merged into main's line", () => {
    beginElsewhere("joined");
    git("checkout", "-q", "--detach", "server/main");
    git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "merge", "-q", "--allow-unrelated-histories", "-m", "join", "joined");
    const pushed = pushHead();
    expect(pushed.status).toBe(1);
    expect(pushed.stderr).toContain("does not begin at main's first commit");
  });
});
