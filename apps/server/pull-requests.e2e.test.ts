import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";
import { launchVerificationServer } from "../../scripts/control-tako.ts";
import { removeTempDir } from "./testing/cleanup.ts";

const OPEN = {
  title: "Show low tide times", state: "OPEN", isDraft: false, author: { login: "mara-k" }, additions: 212, deletions: 18, headRefName: "feat/low-tide", baseRefName: "main",
  body: "## What\n\nLists **today's** [two low tides](https://example.com).\n\n<!-- for reviewers -->\n<img src=x onerror=alert(1)>",
};

it.skipIf(process.platform === "win32")("reads a linked pull request with this computer's gh, once for all its owner's windows and for nobody else", async () => {
  const bin = mkdtempSync(join(tmpdir(), "tako-gh-"));
  const calls = join(bin, "calls.txt");
  writeFileSync(join(bin, "gh"), `#!/usr/bin/env node
const args = process.argv.slice(2);
require("node:fs").appendFileSync(${JSON.stringify(calls)}, args.join(" ") + "\\n");
if (args[0] === "api") console.log("mara-k");
else if (args[2] === "118") console.log(${JSON.stringify(JSON.stringify(OPEN))});
else process.exit(1);
`);
  chmodSync(join(bin, "gh"), 0o755);
  const links = "https://github.com/birch/tide-times/pull/118 and https://github.com/birch/private/pull/14";
  const fixture = await launchVerificationServer({ TAKO_EXTRA_PATH: bin, FAKE_CLAUDE_REPLIES: JSON.stringify([links]) });
  try {
    const { url } = fixture.info;
    const api = async (path: string, body?: unknown, token?: string) => {
      const response = await fetch(url + path, { headers: { origin: url, "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(body ? { method: "POST", body: JSON.stringify(body) } : {}) });
      return { status: response.status, body: await response.json() as any };
    };
    const { bot } = (await api("/api/bots", { name: "Pull request fixture", modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } })).body;
    await api(`/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text: "Compare with https://github.com/birch/tide-times/pull/7" });
    const messages = async (): Promise<any[]> => (await api(`/api/threads/${bot.threadId}/messages?limit=50`)).body.messages;
    await expect.poll(async () => (await messages()).some((message) => message.role === "bot" && message.text?.includes("/pull/118")), { timeout: 20_000 }).toBe(true);
    const said = (await messages()).find((message) => message.text?.includes("/pull/118")), asked = (await messages()).find((message) => message.text?.includes("/pull/7"));
    const look = (message: { id: string }, repo: string, number: string, token?: string) => api(`/api/threads/${bot.threadId}/messages/${message.id}/pull-request?owner=birch&repo=${repo}&number=${number}`, undefined, token);
    const { code } = (await api("/api/auth/pairing", { label: "Teammate fixture", scopes: ["client"] })).body;
    const teammate = (await api("/api/auth/pair", { code })).body.token;
    const justTheLink = { status: 200, body: { pullRequest: null } };
    expect(await look(said, "tide-times", "118", teammate)).toEqual(justTheLink);
    expect(existsSync(calls)).toBe(false);

    const [one, two] = await Promise.all([look(said, "tide-times", "118"), look(said, "tide-times", "118")]);
    expect(one).toEqual({ status: 200, body: { pullRequest: {
      state: "open", title: "Show low tide times", description: "Lists today's two low tides.",
      author: { login: "mara-k", you: true }, head: "feat/low-tide", base: "main", additions: 212, deletions: 18,
    } } });
    expect(two).toEqual(one);
    expect(await look(said, "tide-times", "118", teammate)).toEqual(justTheLink);
    expect(await look(said, "private", "14")).toEqual(justTheLink);

    expect((await look(said, "tide-times", "9")).status).toBe(404);
    expect((await look(asked, "tide-times", "7")).status).toBe(404);
    expect((await look(said, "tide-times", "118%20--web")).status).toBe(400);
    expect(readFileSync(calls, "utf8").trim().split("\n").filter((line) => line.startsWith("pr ")).map((line) => line.split(" ").slice(2, 5).join(" ")))
      .toEqual(["118 --repo birch/tide-times", "14 --repo birch/private"]);
  } finally {
    await fixture.close();
    await removeTempDir(bin);
  }
}, 60_000);
