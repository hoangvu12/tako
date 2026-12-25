import { execFile, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { createE2bSandboxes, E2B_TEMPLATE, type E2bSandboxes } from "./e2b-sandboxes.ts";
import { startFakeE2b } from "./testing/fake-e2b.ts";

const MINUTE = 60_000;
const API_KEY = "e2b_test_key";

let dataDir: string;
let fake: Awaited<ReturnType<typeof startFakeE2b>>;
let clock: number;

const host = (botId: string) => `tako-e2b-test-${botId}`;

function provider(apiKey: string | (() => Promise<string>) = API_KEY) {
  return createE2bSandboxes({ dir: join(dataDir, "e2b"), apiKey: typeof apiKey === "string" ? () => apiKey : apiKey, hostFor: host, endpoints: fake.endpoints, now: () => clock });
}

const calls = (method: string, pattern: RegExp) => fake.requests.filter((request) => request.method === method && pattern.test(request.path)).length;

function sshConfig(e2b: E2bSandboxes): string {
  const path = join(dataDir, "ssh_config");
  writeFileSync(path, e2b.hostBlocks());
  return path;
}

function sshResolves(e2b: E2bSandboxes, botId: string, option: string): string {
  const resolved = spawnSync("ssh", ["-F", sshConfig(e2b), "-G", host(botId)], { encoding: "utf8" });
  expect(resolved.status).toBe(0);
  return new RegExp(`^${option} (.*)$`, "m").exec(resolved.stdout)![1]!;
}

function sshConnect(e2b: E2bSandboxes, botId: string): Promise<string> {
  return new Promise((resolve) => execFile("ssh", ["-v", "-F", sshConfig(e2b), host(botId), "true"], { timeout: 30_000 }, (_error, _stdout, stderr) => resolve(stderr)));
}

beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "tako-e2b-"));
  clock = Date.parse("2026-12-16T09:00:00Z");
  fake = await startFakeE2b({ apiKey: API_KEY });
});

afterEach(async () => {
  await fake.close();
  rmSync(dataDir, { recursive: true, force: true });
});

describe("E2B sandboxes", () => {
  it("creates one sandbox per bot on first use from the Tako template, pausing on E2B's timeout, with the bot's SSH key installed", async () => {
    const e2b = provider();
    await e2b.wake("bot-a");
    await e2b.wake("bot-a");

    expect(fake.sandboxes.size).toBe(1);
    const [sandbox] = [...fake.sandboxes.values()];
    expect(sandbox!.create).toMatchObject({ templateID: E2B_TEMPLATE, autoPause: true, network: { allowPublicTraffic: false } });
    expect(sandbox!.create.timeout).toBeLessThan(3600);
    expect(sshResolves(e2b, "bot-a", "hostname")).toBe(sandbox!.id);
    const identity = spawnSync("ssh-keygen", ["-y", "-f", sshResolves(e2b, "bot-a", "identityfile")], { encoding: "utf8" }).stdout;
    const installed = sandbox!.files.get("/home/user/.ssh/authorized_keys");
    expect(installed?.user).toBe("user");
    expect(installed?.content.split(" ").slice(0, 2)).toEqual(identity.trim().split(" ").slice(0, 2));

    const afterRestart = provider();
    await afterRestart.wake("bot-a");
    expect(fake.sandboxes.size).toBe(1);
    expect(sshResolves(afterRestart, "bot-a", "hostname")).toBe(sandbox!.id);
    expect(calls("POST", /\/connect$/)).toBe(1);
  });

  it("gives two bots two separate sandboxes and SSH hosts", async () => {
    const e2b = provider();
    await Promise.all([e2b.wake("bot-a"), e2b.wake("bot-b")]);
    expect(fake.sandboxes.size).toBe(2);
    expect(sshResolves(e2b, "bot-a", "hostname")).not.toBe(sshResolves(e2b, "bot-b", "hostname"));
  });

  it("pauses a sandbox after 15 idle minutes and resumes it on the next screen action", async () => {
    const e2b = provider();
    await e2b.wake("bot-a");
    const [sandbox] = [...fake.sandboxes.values()];

    clock += 10 * MINUTE;
    e2b.activity("bot-a");
    clock += 14 * MINUTE;
    await e2b.sweep();
    expect(sandbox!.state).toBe("running");

    clock += MINUTE;
    await e2b.sweep();
    expect(sandbox!.state).toBe("paused");

    await e2b.wake("bot-a");
    expect(sandbox!.state).toBe("running");
    expect(fake.sandboxes.size).toBe(1);
  });

  it("pauses a busy sandbox before E2B's one-hour run limit and never kills it", async () => {
    const e2b = provider();
    await e2b.wake("bot-a");
    const [sandbox] = [...fake.sandboxes.values()];
    for (let minute = 1; minute < 55; minute++) {
      clock += MINUTE;
      e2b.activity("bot-a");
      await e2b.sweep();
      expect(sandbox!.state).toBe("running");
    }
    clock += MINUTE;
    await e2b.sweep();
    expect(sandbox!.state).toBe("paused");
    expect(calls("DELETE", /^\/sandboxes\//)).toBe(0);

    await e2b.wake("bot-a");
    clock += 54 * MINUTE;
    e2b.activity("bot-a");
    await e2b.sweep();
    expect(sandbox!.state).toBe("running");
  });

  it("pauses a sandbox left running across a server restart after 15 idle minutes, and resumes it on the next use", async () => {
    await provider().wake("bot-a");
    const [sandbox] = [...fake.sandboxes.values()];
    const afterRestart = provider();

    clock += 14 * MINUTE;
    await afterRestart.sweep();
    expect(sandbox!.state).toBe("running");

    clock += MINUTE;
    await afterRestart.sweep();
    expect(sandbox!.state).toBe("paused");

    await afterRestart.wake("bot-a");
    expect(sandbox!.state).toBe("running");
    expect(fake.sandboxes.size).toBe(1);
  });

  it("resumes a sandbox that E2B paused while the server was down", async () => {
    await provider().wake("bot-a");
    const [sandbox] = [...fake.sandboxes.values()];
    sandbox!.state = "paused";

    await provider().wake("bot-a");
    expect(sandbox!.state).toBe("running");
  });

  it.each(["wake", "activity"] as const)("keeps a sandbox left running across a restart awake when a bot uses it again (%s)", async (use) => {
    await provider().wake("bot-a");
    const [sandbox] = [...fake.sandboxes.values()];
    const afterRestart = provider();
    clock += 14 * MINUTE;
    await afterRestart[use]("bot-a");

    clock += 14 * MINUTE;
    await afterRestart.sweep();
    expect(sandbox!.state).toBe("running");

    clock += MINUTE;
    await afterRestart.sweep();
    expect(sandbox!.state).toBe("paused");
  });

  it("does not pause a sandbox left running across a restart when a bot wakes it while the sweep reads the API key", async () => {
    await provider().wake("bot-a");
    const [sandbox] = [...fake.sandboxes.values()];
    let answerSweep!: (key: string) => void;
    const keys = [new Promise<string>((resolve) => { answerSweep = resolve; }), Promise.resolve(API_KEY)];
    const afterRestart = provider(() => keys.shift()!);
    clock += 15 * MINUTE;

    const sweeping = afterRestart.sweep();
    const waking = afterRestart.wake("bot-a");
    answerSweep(API_KEY);
    await Promise.all([sweeping, waking]);
    expect(sandbox!.state).toBe("running");
    expect(calls("POST", /\/pause$/)).toBe(0);
  });

  it.each(["before", "after"])("leaves the sandbox running for an action that comes %s E2B is asked to pause it", async (when) => {
    const e2b = provider();
    await e2b.wake("bot-a");
    const [sandbox] = [...fake.sandboxes.values()];
    clock += 15 * MINUTE;
    const asked = fake.nextPause();
    const sweeping = e2b.sweep();
    if (when === "after") await asked;
    await e2b.wake("bot-a");
    await sweeping;
    expect(sandbox!.state).toBe("running");
  });

  it("wakes the sandbox for an action that comes after two pauses were asked for at once", async () => {
    const e2b = provider();
    await e2b.wake("bot-a");
    const [sandbox] = [...fake.sandboxes.values()];
    const pauses = [e2b.pause("bot-a"), e2b.pause("bot-a")];
    await Promise.race(pauses);
    await e2b.wake("bot-a");
    await Promise.all(pauses);
    expect(sandbox!.state).toBe("running");
    expect(calls("POST", /\/pause$/)).toBe(1);
  });

  it("says plainly when E2B refuses a create and does not ask again for every screen action", async () => {
    fake.refuseCreates(403, { code: 403, message: "Team has run out of credits" });
    const e2b = provider();
    for (let attempt = 0; attempt < 3; attempt++) {
      await expect(e2b.wake("bot-a")).rejects.toThrow(/E2B refused to create a sandbox \(Team has run out of credits\).*out of credit.*15 minutes/);
    }
    await expect(e2b.wake("bot-b")).rejects.toThrow(/out of credit/);
    expect(calls("POST", /^\/sandboxes$/)).toBe(1);

    clock += 15 * MINUTE;
    await expect(e2b.wake("bot-a")).rejects.toThrow(/out of credit/);
    expect(calls("POST", /^\/sandboxes$/)).toBe(2);
  });

  it("waits 15 minutes after any refusal of a create, also one that is not about credit", async () => {
    fake.refuseCreates(400, { code: 400, message: "Template is not compatible" });
    const e2b = provider();
    for (let attempt = 0; attempt < 2; attempt++) await expect(e2b.wake("bot-a")).rejects.toThrow("E2B could not create a sandbox (Template is not compatible). Tako will not try again for 15 minutes.");
    expect(calls("POST", /^\/sandboxes$/)).toBe(1);
  });

  it("asks again at the next action after E2B itself had trouble", async () => {
    fake.refuseCreates(503, { code: 503, message: "upstream unavailable" });
    const e2b = provider();
    for (let attempt = 0; attempt < 2; attempt++) await expect(e2b.wake("bot-a")).rejects.toThrow("E2B could not create a sandbox (upstream unavailable).");
    expect(calls("POST", /^\/sandboxes$/)).toBe(2);
  });

  it("names the API key when E2B rejects it", async () => {
    await expect(provider("wrong").wake("bot-a")).rejects.toThrow("E2B did not accept the API key. Check the E2B key in Settings > Computer.");
    expect(fake.sandboxes.size).toBe(0);
  });

  it("kills a removed bot's sandbox", async () => {
    const e2b = provider();
    await e2b.wake("bot-a");
    await e2b.remove("bot-a");
    expect(fake.sandboxes.size).toBe(0);
    expect(e2b.hostBlocks()).toBe("");
    await e2b.wake("bot-a");
    expect(calls("POST", /^\/sandboxes$/)).toBe(2);
  });

  it("lets ssh reach the sandbox's sshd through the WebSocket bridge with the traffic access token", async () => {
    const e2b = provider();
    await e2b.wake("bot-a");
    expect(await sshConnect(e2b, "bot-a")).toContain("remote software version FakeSandboxSshd");
  });

  it("gives ssh the bridge's reason when the sandbox refuses it", async () => {
    const e2b = provider();
    await e2b.wake("bot-a");
    clock += 15 * MINUTE;
    await e2b.sweep();
    const stderr = await sshConnect(e2b, "bot-a");
    expect(stderr).toContain("E2B SSH bridge: the sandbox answered HTTP 502");
    expect(stderr).not.toContain("FakeSandboxSshd");
  });
});
