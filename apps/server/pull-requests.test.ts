import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { createPullRequests } from "./pull-requests.ts";
import { removeTempDir } from "./testing/cleanup.ts";

const PULL = { title: "Show low tide times", state: "OPEN", isDraft: false, author: { login: "mara-k" }, additions: 212, deletions: 18, headRefName: "feat/low-tide", baseRefName: "main", body: "" };
const ADDRESS = { owner: "birch", repo: "tide-times", number: 118 };
const READ = { pull: expect.objectContaining({ title: PULL.title }) };
const MINUTES = 60_000;
const FAILS = {
  "signed out": ["To get started with GitHub CLI, please run:  gh auth login", 4],
  "not found": ["GraphQL: Could not resolve to a Repository with the name 'birch/tide-times'. (repository)", 1],
  offline: ["error connecting to api.github.com\ncheck your internet connection or https://githubstatus.com", 1],
  "server error": ["HTTP 502: Bad Gateway (https://api.github.com/graphql)", 1],
} as const;

describe.skipIf(process.platform === "win32")("a pull request read again", () => {
  const bin = mkdtempSync(join(tmpdir(), "tako-gh-"));
  const github = (mode: "answers" | keyof typeof FAILS) => writeFileSync(join(bin, "answer.json"), JSON.stringify(mode === "answers" ? { output: JSON.stringify(PULL) } : { words: FAILS[mode][0], exit: FAILS[mode][1] }));
  const pass = (minutes: number) => vi.setSystemTime(Date.now() + minutes * MINUTES);

  beforeAll(() => {
    writeFileSync(join(bin, "gh"), `#!/usr/bin/env node
const { output, words, exit } = require(${JSON.stringify(join(bin, "answer.json"))});
if (words) { console.error(words); process.exit(exit); }
console.log(process.argv[2] === "api" ? "mara-k" : output);
`);
    chmodSync(join(bin, "gh"), 0o755);
    vi.stubEnv("TAKO_EXTRA_PATH", bin);
    vi.useFakeTimers({ toFake: ["Date"] });
  });
  afterAll(async () => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    await removeTempDir(bin);
  });
  beforeEach(() => github("answers"));

  it.each(["signed out", "not found"] as const)("is gone once gh is %s, and back when gh reads it again", async (mode) => {
    const lookUp = createPullRequests();
    expect(await lookUp(ADDRESS)).toEqual(READ);
    github(mode);
    pass(2);
    expect(await lookUp(ADDRESS)).toEqual({ pull: null });
    github("answers");
    pass(2);
    expect(await lookUp(ADDRESS)).toEqual(READ);
  });

  it.each(["offline", "server error"] as const)("is handed out for ten minutes after it was read, and no longer, while GitHub is out of reach (%s)", async (mode) => {
    const lookUp = createPullRequests();
    expect(await lookUp(ADDRESS)).toEqual(READ);
    github(mode);
    for (const minutes of [2, 7]) {
      pass(minutes);
      expect(await lookUp(ADDRESS)).toEqual(READ);
    }
    pass(2);
    expect(await lookUp(ADDRESS)).toBe("unreached");
    github("answers");
    expect(await lookUp(ADDRESS)).toEqual(READ);
  });
});
