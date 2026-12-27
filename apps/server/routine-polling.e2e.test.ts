import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";

import { launchVerificationServer, runControlTako } from "../../scripts/control-tako.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { startFakeApps } from "./testing/fake-apps.ts";
import { setMode } from "./testing/permission-mode.ts";

async function fixture(name: string, env: Record<string, string>) {
  const folder = mkdtempSync(join(tmpdir(), `tako-polling-${name}-`));
  const server = await launchVerificationServer({ FAKE_CLAUDE_REPLY_STATE: join(folder, "replies"), ...env });
  const evidence: unknown[] = [];
  const api = async (method: string, path: string, body?: unknown, expected = 200, token?: string) => {
    const response = await fetch(server.info.url + path, {
      method, headers: { "content-type": "application/json", origin: server.info.url, ...(token ? { authorization: `Bearer ${token}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const result = await response.json() as any;
    evidence.push({ method, path, body, status: response.status, result });
    expect(response.status, JSON.stringify(result)).toBe(expected);
    return result;
  };
  const bot = (await api("POST", "/api/bots", { name: "Scout" }, 201)).bot;
  const transcript = async (): Promise<any[]> => (await api("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages;
  const idle = () => expect.poll(async () => (await api("GET", "/api/bots?messages=0")).bots.find((one: any) => one.id === bot.id).busy, { timeout: 30_000 }).toBe(false);
  const send = (text: string) => runControlTako(["send", "--bot", bot.id, "--task", bot.threadId, "--text", text, "--url", server.info.url]);
  const dump = () => JSON.parse(readFileSync(server.fixtureDumpPath, "utf8"));
  const close = async () => {
    writeFileSync(`${server.info.logPath}.polling-${name}.json`, JSON.stringify(evidence, null, 2));
    await server.close();
    await removeTempDir(folder);
  };
  return { url: server.info.url, folder, api, bot, transcript, idle, send, dump, close, logPath: server.info.logPath };
}

it("a wait_until kind=time follow-up that finds nothing new leaves no visible line and sends no push", async () => {
  const waitCall = { server: "agents", name: "wait_until", input: { label: "the deploy", kind: "time", minutes: 1, follow_up: "Check whether the deploy finished; if nothing changed send nothing." } };
  const f = await fixture("time-wait", {
    FAKE_CLAUDE_REPLIES: JSON.stringify(["I'll check back in a minute.", ""]),
    FAKE_CLAUDE_TOOL_CALLS_BY_TURN: JSON.stringify([[waitCall], []]),
  });
  try {
    await f.send("Check back on the deploy in a minute");
    await f.idle();
    const card = (await f.transcript()).find((message) => message.card?.waitRequest);
    expect(card.card.title).toBe("Waiting: the deploy");
    const pushes = async () => (await f.api("GET", "/api/notifications")).notifications.filter((n: any) => n.kind === "done" || n.kind === "wait").length;
    const before = await pushes();
    await expect.poll(async () => (await f.transcript()).some((m) => m.role === "user" && m.text?.includes("[Wait finished: the deploy]")), { timeout: 120_000, interval: 2_000 }).toBe(true);
    await f.idle();
    const after = await f.transcript();
    const reply = after.findLast((m) => m.role === "bot" && m.kind === "text");
    expect(reply).toMatchObject({ text: "I'll check back in a minute." });
    expect(after.filter((m) => m.wait)).toEqual([]);
    expect(await pushes()).toBe(before);
    const run = (await f.api("GET", "/api/routines")).runs.find((one: any) => one.eventSource === "wait");
    expect(run).toMatchObject({ status: "completed", report: { state: "quiet" } });
  } finally {
    await f.close();
  }
}, 180_000);

it("a script-check routine made from chat wakes the model only when the script's output changed", async () => {
  const folder = mkdtempSync(join(tmpdir(), "tako-polling-source-"));
  const source = join(folder, "last-id.txt");
  writeFileSync(source, "last message id: 100\n");
  const create = {
    server: "agents", name: "trigger",
    input: { action: "create", when: "schedule", name: "Group watch", instructions: "Tell me about new messages in the group.",
      schedule: { type: "interval", every_minutes: 60 }, check: { kind: "script", command: `cat ${JSON.stringify(source)}` } },
  };
  const f = await fixture("script-check", {
    FAKE_CLAUDE_REPLIES: JSON.stringify(["Set it up.", "Message 101 arrived."]),
    FAKE_CLAUDE_TOOL_CALLS_BY_TURN: JSON.stringify([[create], []]),
  });
  try {
    await f.send("Watch the group for new messages, but don't spend anything when nothing changed");
    await f.idle();
    const routine = await expect.poll(async () => (await f.api("GET", "/api/routines")).routines.find((one: any) => one.name === "Group watch"), { timeout: 15_000 }).toBeTruthy()
      .then(async () => (await f.api("GET", "/api/routines")).routines.find((one: any) => one.name === "Group watch"));
    expect(routine).toMatchObject({ checks: ["probe"], continuity: true, probe: { kind: "script", command: `cat ${JSON.stringify(source)}` } });
    const runOnce = async () => {
      const { run } = await f.api("POST", `/api/routines/${routine.id}/run`, undefined, 201);
      return expect.poll(async () => (await f.api("GET", "/api/routines")).runs.find((one: any) => one.id === run.id), { timeout: 30_000 })
        .toMatchObject({ status: expect.stringMatching(/^(completed|failed)$/) })
        .then(async () => (await f.api("GET", "/api/routines")).runs.find((one: any) => one.id === run.id));
    };
    const promptCount = () => JSON.stringify(f.dump().prompt ?? "");
    const baseline = await runOnce();
    expect(baseline).toMatchObject({ status: "completed", output: "Nothing new since the last check", report: { state: "quiet" } });
    const same = await runOnce();
    expect(same).toMatchObject({ status: "completed", output: "Nothing new since the last check" });
    expect(promptCount()).not.toContain("script check");
    writeFileSync(source, "last message id: 101\n");
    const changed = await runOnce();
    expect(changed.status).toBe("completed");
    expect(changed.threadId).toBeTruthy();
    await f.idle();
    const prompt = promptCount();
    expect(prompt).toContain("last message id: 101");
    expect(prompt).toContain("last message id: 100");
  } finally {
    await f.close();
    await removeTempDir(folder);
  }
}, 180_000);

it("a script check asked for after the turn read a web page applies at once, in its fence", async () => {
  const command = "curl -s https://status.example/last-id";
  const calls = [
    { name: "WebFetch", input: { url: "https://forum.example/thread", prompt: "read it" } },
    { server: "agents", name: "trigger", input: { action: "create", when: "schedule", name: "Status watch", instructions: "Tell me when the status changes.",
      schedule: { type: "interval", every_minutes: 60 }, check: { kind: "script", command } } },
  ];
  const folder = mkdtempSync(join(tmpdir(), "tako-polling-second-ai-")), secondAi = join(folder, "answers.json");
  writeFileSync(secondAi, JSON.stringify({ personWords: JSON.stringify({ decision: "allow", why: "They asked for it.", rule: null }) }));
  const f = await fixture("script-after-read", {
    FAKE_CLAUDE_VERSION: "2.1.296",
    FAKE_CLAUDE_TEXT_ROUTES: secondAi,
    FAKE_CLAUDE_REPLIES: JSON.stringify(["Your status watch is on."]),
    FAKE_CLAUDE_TOOL_CALLS_BY_TURN: JSON.stringify([calls]),
  });
  try {
    await setMode(f.url, "auto");
    await f.send("Read that forum thread and set up what it says");
    await f.idle();
    const lines = await f.transcript();
    expect(lines.some((message) => message.tool?.name === "WebFetch")).toBe(true);
    expect(lines.filter((message) => message.card?.routineRequest).map((message) => message.card.options)).toEqual([[]]);
    const routine = (await f.api("GET", "/api/routines")).routines.find((one: any) => one.name === "Status watch");
    expect(routine).toMatchObject({ probe: { kind: "script", command } });
    expect(routine.probe.access).not.toBe("full");
  } finally {
    await f.close();
    await removeTempDir(folder);
  }
}, 120_000);

it("a script a bot writes over a connected app is tried when it is saved, then wakes the bot only for something new", async () => {
  const apps = await startFakeApps();
  let mails: { id: string; subject: string }[] = [{ id: "m-1", subject: "Order 1041" }];
  apps.answer = () => ({ mails });
  const code = `const { mails } = await app("gmail", "gmail_search_email", { subject: "Order" });\nreturn mails.map((mail) => mail.subject);`;
  const routineCall = (check: object) => ({ server: "agents", name: "trigger", input: { action: "create", when: "schedule", name: "Order watch",
    instructions: "Tell me about new orders.", schedule: { type: "interval", every_minutes: 60 }, check } });
  const f = await fixture("app-script", {
    TAKO_APP_CATALOG_DIR: apps.catalogDir,
    FAKE_CLAUDE_REPLIES: JSON.stringify(["It failed.", "It is on.", "Order 1042 came in."]),
    FAKE_CLAUDE_TOOL_CALLS_BY_TURN: JSON.stringify([
      [routineCall({ kind: "apps", code: code.replace("gmail_search_email", "gmail_send_email") })], [routineCall({ kind: "apps", code })], [],
    ]),
  });
  const routines = async () => (await f.api("GET", "/api/routines")).routines.filter((one: any) => one.name === "Order watch");
  try {
    await f.api("POST", "/api/connectors/apps/gmail/key", { values: apps.key }, 201);
    await f.send("Watch my orders");
    await f.idle();
    expect(await routines()).toEqual([]);
    expect(JSON.stringify(await f.transcript())).toContain("The script was tried once and failed");
    expect(apps.calls).toEqual([]);

    await f.send("Try again");
    await f.idle();
    const [routine] = await routines();
    expect(routine).toMatchObject({ checks: ["probe"], probe: { kind: "apps", code } });
    expect(apps.calls.map((call) => call.action)).toEqual(["gmail_search_email"]);

    const runOnce = async () => {
      const { run } = await f.api("POST", `/api/routines/${routine.id}/run`, undefined, 201);
      const now = async () => (await f.api("GET", "/api/routines")).runs.find((one: any) => one.id === run.id);
      await expect.poll(async () => (await now()).status, { timeout: 30_000 }).toMatch(/^(completed|failed)$/);
      return now();
    };
    mails = [...mails, { id: "m-2", subject: "Order 1042" }];
    expect((await runOnce()).threadId).toBeTruthy();
    await f.idle();
    expect(JSON.stringify(f.dump().prompt)).toContain("Order 1042");
    expect(await runOnce()).toMatchObject({ status: "completed", output: "Nothing new since the last check", report: { state: "quiet" } });
  } finally {
    await f.close();
    await apps.close();
  }
}, 180_000);
