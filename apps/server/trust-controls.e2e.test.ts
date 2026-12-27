import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, expect, it } from "vite-plus/test";
import { launchVerificationServer, verificationServerEnvironment, type VerificationServer } from "../../scripts/control-tako.ts";
import { SessionRegistry } from "./sessions.ts";
import { removeTempDir, waitForExit } from "./testing/cleanup.ts";
import { startFakeApps, type FakeApps } from "./testing/fake-apps.ts";

const key = "isolated-trust-capability";
const secondAiFolder = mkdtempSync(join(tmpdir(), "tako-trust-second-ai-"));
let fixture: VerificationServer;
let child: ChildProcess;
let apps: FakeApps;
let admin: string;
let member: string;
let fullBot: any;
let draftBot: any;
let draftHelper: any;
let capBot: any;
const gmailDrafts = new Map<string, Record<string, unknown>>();
const evidence: unknown[] = [];
const api = async (method: string, path: string, body?: unknown, token = admin) => {
  const response = await fetch(fixture.info.url + path, {
    method, headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(20_000),
  });
  const result = { status: response.status, body: await response.json() as any };
  evidence.push({ method, path, result });
  return result;
};
const bot = async (name: string) => {
  const created = await api("POST", "/api/bots", { name });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  return created.body.bot;
};
const mint = async (botId: string, threadId: string, kind = "connectors") => {
  const response = await fetch(fixture.info.url + "/api/testing/internal-capability", {
    method: "POST", headers: { "content-type": "application/json", "x-tako-test-capability": key },
    body: JSON.stringify({ botId, threadId, kind }),
  });
  expect(response.status).toBe(201);
  return (await response.json() as any).token as string;
};
const callOf = (what: string, input: Record<string, unknown> = {}) => { const [app, action] = what.split("/"); return { app, action, input }; };
const act = async (token: string, what: string, input?: Record<string, unknown>) => {
  const answer = await api("POST", "/api/internal/connectors/mcp", { jsonrpc: "2.0", id: Math.random(), method: "tools/call", params: { name: "run_app_action", arguments: callOf(what, input) } }, token);
  expect(answer.status, JSON.stringify(answer.body)).toBe(200);
  return { failed: answer.body.result.isError === true, text: answer.body.result.content[0].text as string };
};
const did = (from = 0) => apps.calls.slice(from).map((call) => call.action);
const mail = (to: string, body = "Hello") => ({ receiver: [to], subject: "Hi", body });
const RAW_SEND = { method: "POST", path: "/gmail/v1/users/me/messages/send", body: { raw: "x" } };
const holdBeforeStart = (app: string) => {
  rmSync(join(fixture.info.dataDir, "providers", "app-packages", `fake-${app}@1.0.0`), { recursive: true, force: true });
  return apps.holdDownload();
};
const cards = async (thread: string) => (await api("GET", `/api/threads/${thread}/messages?limit=100`)).body.messages as any[];
const pending = async (thread: string) => {
  let card: any;
  await expect.poll(async () => {
    card = (await cards(thread)).findLast((row: any) => row.card?.outboundRequest && !row.card.answered);
    return Boolean(card);
  }, { timeout: 5_000 }).toBe(true);
  return card;
};
const respond = async (thread: string, behavior: "allow" | "deny") => {
  const card = await pending(thread);
  await api("POST", `/api/threads/${thread}/respond`, { requestId: card.card.requestId, behavior, revision: card.card.revision });
  return card;
};
const notSent = (answer: { text: string }) => expect(answer.text).toMatch(/has not sent this yet|did not send this/);
const turnsDone = async (thread: string) => (await cards(thread)).filter((row) => row.kind === "digest").length;
const throughTurn = async (b: { id: string; threadId: string }, begin: () => Promise<unknown>) => {
  const before = await turnsDone(b.threadId);
  await begin();
  await expect.poll(() => turnsDone(b.threadId), { timeout: 10_000 }).toBeGreaterThan(before);
  await expect.poll(async () => (await api("GET", "/api/bots")).body.bots.find((row: any) => row.id === b.id).busy, { timeout: 10_000 }).toBe(false);
  return mint(b.id, b.threadId);
};

beforeAll(async () => {
  apps = await startFakeApps();
  apps.answer = ({ action, input }) => {
    if (action === "gmail_create_draft") { const id = `draft-${gmailDrafts.size + 1}`; gmailDrafts.set(id, input); return { id }; }
    if (action === "gmail_update_draft") { const id = String(input.draft_id); gmailDrafts.set(id, { ...gmailDrafts.get(id), ...input }); return { id }; }
    if (action !== "gmail_get_draft") return { ok: true };
    const draft = gmailDrafts.get(String(input.draft_id))!;
    return { id: input.draft_id, message: { payload: { mimeType: "text/plain", headers: [{ name: "To", value: String(draft.receiver) }, { name: "Subject", value: draft.subject }], body: { data: Buffer.from(String(draft.body)).toString("base64url") } } } };
  };
  const secondAiSaysYes = join(secondAiFolder, "answers.json");
  writeFileSync(secondAiSaysYes, JSON.stringify({ personWords: JSON.stringify({ decision: "allow", why: "The person asked for it.", rule: null }) }));
  fixture = await launchVerificationServer();
  const created = await fetch(fixture.info.url + "/api/bots", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Existing Full grant" }) });
  expect(created.status).toBe(201);
  fullBot = (await created.json() as any).bot;
  const draftCreated = await fetch(fixture.info.url + "/api/bots", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Full Gmail draft fixture" }) });
  expect(draftCreated.status).toBe(201);
  draftBot = (await draftCreated.json() as any).bot;
  const helperCreated = await fetch(fixture.info.url + "/api/bots", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Full Gmail delegate fixture" }) });
  expect(helperCreated.status).toBe(201);
  draftHelper = (await helperCreated.json() as any).bot;
  const capCreated = await fetch(fixture.info.url + "/api/bots", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Full default cap fixture" }) });
  expect(capCreated.status).toBe(201);
  capBot = (await capCreated.json() as any).bot;
  await waitForExit(fixture.child, { signal: "SIGTERM" });
  const configFile = join(fixture.info.dataDir, "config.json");
  const config = JSON.parse(readFileSync(configFile, "utf8"));
  config.instances.activityFixture = { ...config.instances.claude, displayName: "Exact task activity fixture",
    environment: { FAKE_CLAUDE_MODE: "hang", FAKE_CLAUDE_RELEASE: join(fixture.info.dataDir, "activity-release") } };
  config.instances.gmailFixture = { ...config.instances.claude, displayName: "Gmail continuation fixture",
    environment: { FAKE_CLAUDE_ROOM_PLAN: join(fixture.info.dataDir, "gmail-plan.json") } };
  writeFileSync(configFile, JSON.stringify(config));
  const sessions = new SessionRegistry({ file: join(fixture.info.dataDir, "sessions.json") });
  admin = sessions.issue({ label: "isolated admin", scopes: ["admin", "client"] }).token;
  member = sessions.issue({ label: "isolated member", scopes: ["client"] }).token;
  sessions.close();
  const log = openSync(fixture.info.logPath, "a", 0o600);
  child = spawn(process.execPath, ["--experimental-strip-types", fileURLToPath(new URL("./index.ts", import.meta.url))], {
    cwd: fileURLToPath(new URL("../..", import.meta.url)),
    env: { ...verificationServerEnvironment({ TAKO_APP_CATALOG_DIR: apps.catalogDir, FAKE_CLAUDE_VERSION: "2.1.296", FAKE_CLAUDE_TEXT_ROUTES: secondAiSaysYes }, fixture.info.dataDir, Number(new URL(fixture.info.url).port)),
      TAKO_TEST_INTERNAL_CAPABILITY_KEY: key },
    stdio: ["ignore", log, log],
  });
  closeSync(log);
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    try { if ((await fetch(fixture.info.url + "/api/health")).ok) break; } catch {}
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  const connected = await Promise.all(["gmail", "slack"].map((app) => api("POST", `/api/connectors/apps/${app}/key`, { values: apps.key })));
  expect(connected.map((answer) => answer.status), JSON.stringify(connected)).toEqual([201, 201]);
}, 40_000);

beforeEach(async () => {
  expect((await api("PATCH", "/api/config", { permissions: { mode: "supervised" } })).status).toBe(200);
});

afterAll(async () => {
  const evidencePath = fixture.info.logPath + ".trust-controls.json";
  writeFileSync(evidencePath, JSON.stringify({ fixture: fixture.info, evidence, calls: apps.calls }, null, 2));
  await waitForExit(child, { signal: "SIGTERM" });
  await fixture.close();
  await apps.close();
  await removeTempDir(secondAiFolder);
  console.info(JSON.stringify({ logPath: fixture.info.logPath, evidencePath, fixtureRemoved: !existsSync(fixture.info.dataDir) }));
});

it("keeps policy changes admin-only", async () => {
  const b = await bot("Trust authority");
  for (const patch of [{ connectorScopes: null }, { fallback: [] }]) {
    expect((await api("PATCH", `/api/bots/${b.id}`, patch, member)).status).toBe(403);
  }
  expect((await api("PATCH", `/api/bots/${b.id}`, { fallback: [{ instanceId: "claude", model: " " }] })).status).toBe(400);
});

it("asks before a send below Full access, keeps a declined one declined, and still refuses apps outside scope", async () => {
  const b = await bot("Asks before sending");
  let token = await mint(b.id, b.threadId);
  const before = apps.calls.length;
  const denied = act(token, "gmail/gmail_send_email", mail("first@fixture.test"));
  notSent(await denied);
  await respond(b.threadId, "deny");
  const asked = async () => (await cards(b.threadId)).filter(row => row.card?.outboundRequest).length;
  const afterDeny = await asked();
  expect((await act(token, "gmail/gmail_send_email", mail("first@fixture.test"))).failed).toBe(true);
  expect(await asked()).toBe(afterDeny);
  notSent(await act(token, "gmail/gmail_send_email", mail("second@fixture.test")));
  const card = await pending(b.threadId);
  expect(did(before)).toEqual([]);
  token = await throughTurn(b, () => respond(b.threadId, "allow"));
  expect(apps.calls.slice(before)).toEqual([{ app: "gmail", action: "gmail_send_email", input: mail("second@fixture.test") }]);
  expect((await cards(b.threadId)).find(row => row.id === card.id).card.sendResult).toEqual({ state: "sent" });
  for (const [what, input] of [["slack/slack_post_message", { channel: "team", text: "Hi" }], ["gmail/custom_api_call", RAW_SEND]] as const) {
    const send = act(token, what, input);
    await respond(b.threadId, "deny");
    notSent(await send);
  }
  await api("PATCH", `/api/bots/${b.id}`, { connectorScopes: { apps: { gmail: "read" } } });
  expect((await act(token, "gmail/gmail_send_email", mail("third@fixture.test"))).failed).toBe(true);
  expect(did(before)).toEqual(["gmail_send_email"]);
});

it("says on the card of a delete the person allowed whether the app did it", async () => {
  const b = await bot("Delete result");
  expect((await api("PATCH", "/api/config", { permissions: { mode: "supervised" } })).status).toBe(200);
  const token = await mint(b.id, b.threadId);
  const answered = async (ts: string) => {
    const call = act(token, "slack/slack_delete_message", { ts });
    let asking: any;
    await expect.poll(async () => Boolean(asking = (await cards(b.threadId)).findLast((row) => row.card?.appAction && !row.card.answered)), { timeout: 5_000 }).toBe(true);
    expect(asking.card).toMatchObject({ actionKind: "app-delete", appAction: { app: "Slack" } });
    expect((await api("POST", `/api/threads/${b.threadId}/respond`, { requestId: asking.card.requestId, behavior: "allow" })).status).toBe(200);
    return { call: await call, card: (await cards(b.threadId)).find((row) => row.id === asking.id).card };
  };
  const done = await answered("1.1");
  expect(done.call.failed).toBe(false);
  expect(done.card).toMatchObject({ answered: "allow", sendResult: { state: "sent" } });
  const answer = apps.answer;
  apps.answer = () => ({ status: 403, error: "not allowed" }) as never;
  try {
    const refused = await answered("1.2");
    expect(refused.call.failed).toBe(true);
    expect(refused.card).toMatchObject({ answered: "allow", sendResult: { state: "failed" } });
  } finally {
    apps.answer = answer;
  }
});

it("sends at Full access without a card or a daily limit, an email too", async () => {
  expect((await api("PATCH", "/api/config", { permissions: { mode: "full" } })).status).toBe(200);
  const b = capBot;
  const message = (channel: string) => ({ channel, text: "Reminder: see you at nine." });
  const token = await mint(b.id, b.threadId);
  const before = apps.calls.length;
  const answers: { failed: boolean }[] = [];
  for (const together of [7, 7, 7, 5]) answers.push(...await Promise.all(Array.from({ length: together }, (_, count) => act(token, "slack/slack_post_message", message(`person${answers.length + count}`)))));
  answers.push(await act(token, "slack/slack_post_message", message("the 27th")), await act(token, "gmail/gmail_send_email", mail("kim@example.test")));
  expect(answers.filter((answer) => answer.failed)).toEqual([]);
  expect(did(before).filter((action) => action === "slack_post_message")).toHaveLength(27);
  expect(did(before).at(-1)).toBe("gmail_send_email");
  expect((await cards(b.threadId)).filter((row: any) => row.card?.outboundRequest), "no card asks").toEqual([]);
}, 60_000);

it("writes one draft per Gmail thread and request, revises it later, and sends it only as its card shows it", async () => {
  const b = draftBot;
  expect((await api("PATCH", "/api/config", { permissions: { mode: "full" } })).status).toBe(200);
  const begin = (text: string) => throughTurn(b, async () => expect((await api("POST", `/api/bots/${b.id}/messages`, { text, threadId: b.threadId })).status).toBe(202));
  const token = await begin("Create exactly one reply draft for MEGA. Do not send it.");
  const before = apps.calls.length;
  const draft = { ...mail("support@example.test", "Original reply"), thread_id: "mega-thread" };
  expect((await act(token, "gmail/gmail_create_draft", draft)).failed).toBe(false);
  expect((await act(token, "gmail/gmail_create_draft", draft)).failed).toBe(true);
  const [draftId] = [...gmailDrafts.keys()];
  const revision = await begin("Update the existing MEGA reply draft. Do not create another.");
  expect((await act(revision, "gmail/gmail_update_draft", { ...draft, draft_id: draftId, body: "Revised reply" })).failed).toBe(false);
  expect([...gmailDrafts.values()]).toEqual([expect.objectContaining({ body: "Revised reply", thread_id: "mega-thread" })]);
  const sender = await bot("Sends the saved draft");
  expect((await api("PATCH", "/api/config", { permissions: { mode: "supervised" } })).status).toBe(200);
  notSent(await act(await mint(sender.id, sender.threadId), "gmail/gmail_send_draft", { draft_id: draftId }));
  const card = await pending(sender.threadId);
  expect(card.card.email, "a saved draft waits below Full access").toMatchObject({ to: ["support@example.test"], subject: "Hi", body: "Revised reply", draft: true });
  expect(did(before)).toEqual(["gmail_create_draft", "gmail_update_draft", "gmail_get_draft"]);
  const shown = async () => (await cards(sender.threadId)).find(row => row.id === card.id).card;
  gmailDrafts.set(draftId!, { ...gmailDrafts.get(draftId!), body: "Changed in Gmail" });
  await respond(sender.threadId, "allow");
  await expect.poll(shown).toMatchObject({ email: { body: "Changed in Gmail" }, emailProblem: { kind: "changed" } });
  expect(did(before)).not.toContain("gmail_send_draft");
  await throughTurn(sender, () => respond(sender.threadId, "allow"));
  expect(did(before).at(-1)).toBe("gmail_send_draft");
  expect((await shown()).sendResult).toEqual({ state: "sent" });
});

it("retains Gmail draft limits through delegated work and the requester's resumed turn", async () => {
  const b = draftBot;
  expect((await api("PATCH", "/api/config", { permissions: { mode: "full" } })).status).toBe(200);
  const helper = draftHelper;
  for (const bot of [b, helper]) {
    expect((await api("PATCH", `/api/bots/${bot.id}`, { modelSelection: { instanceId: "gmailFixture", model: "claude-sonnet-5" }, threadId: bot.threadId, peers: [b.id, helper.id].filter(id => id !== bot.id), acknowledgePeerScope: true })).status).toBe(200);
  }
  const draft = { ...mail("sam@example.test", "Draft response"), thread_id: "continued-thread" };
  const write = { server: "apps", tool: "run_app_action", arguments: callOf("gmail/gmail_create_draft", draft) };
  writeFileSync(join(fixture.info.dataDir, "gmail-plan.json"), JSON.stringify({
    [b.id]: {
      timeoutMs: 60_000,
      steps: [write, { arguments: { title: "Check", bot_ids: [helper.id], message: "Check the proposed response" } }],
      reply: "Waiting for a check", resumeSteps: [{ ...write, expectError: true }], resumeReply: "Draft remains unsent",
    },
    [helper.id]: { timeoutMs: 60_000, reply: "Checked the response" },
  }));
  const before = apps.calls.length;
  expect((await api("POST", `/api/bots/${b.id}/messages`, { text: "Draft a reply. Do not send it. Ask your teammate to check it.", threadId: b.threadId })).status).toBe(202);
  await expect.poll(async () => (await cards(b.threadId)).some(row => row.text === "Draft remains unsent"), { timeout: 15_000 }).toBe(true);
  const planEvidence = readFileSync(join(fixture.info.dataDir, "gmail-plan.json.evidence.jsonl"), "utf8");
  evidence.push({ gmailContinuation: planEvidence });
  expect(planEvidence).toContain("already created or attempted");
  expect(did(before)).toEqual(["gmail_create_draft"]);
  expect(gmailDrafts.size).toBe(2);
}, 90_000);

it.each(["scope", "turn"])("rechecks %s revocation after the person's yes and right before the actual send", async (revocation) => {
  const b = await bot("Late race " + revocation);
  const token = await mint(b.id, b.threadId);
  const before = apps.calls.length;
  const sending = act(token, "slack/slack_post_message", { channel: "team", text: "Hi" });
  await pending(b.threadId);
  const download = holdBeforeStart("slack");
  await respond(b.threadId, "allow");
  await download.asked;
  if (revocation === "scope") await api("PATCH", `/api/bots/${b.id}`, { connectorScopes: { apps: { slack: "read" } } });
  else await mint(b.id, b.threadId);
  download.release();
  expect((await sending).failed).toBe(true);
  expect(did(before)).toEqual([]);
});

it("does not consume a Gmail draft reservation when the fresh scope check refuses dispatch", async () => {
  const b = fullBot;
  expect((await api("PATCH", "/api/config", { permissions: { mode: "full" } })).status).toBe(200);
  await api("PATCH", `/api/bots/${b.id}`, { connectorScopes: { apps: { gmail: "write" } } });
  const token = await mint(b.id, b.threadId);
  const before = apps.calls.length;
  const draft = { ...mail("sam@example.test", "Only a draft"), thread_id: "scope-race" };
  const download = holdBeforeStart("gmail");
  const writing = act(token, "gmail/gmail_create_draft", draft);
  await download.asked;
  await api("PATCH", `/api/bots/${b.id}`, { connectorScopes: { apps: { gmail: "read" } } });
  download.release();
  expect((await writing).failed).toBe(true);
  expect(did(before)).toEqual([]);
  await api("PATCH", `/api/bots/${b.id}`, { connectorScopes: { apps: { gmail: "write" } } });
  expect((await act(token, "gmail/gmail_create_draft", draft)).failed).toBe(false);
  expect(did(before)).toEqual(["gmail_create_draft"]);
});

it("settles only the source task after approval or Stop, leaving the selected sibling unchanged", async () => {
  for (const stop of [true, false]) {
    const b = await bot("Task activity " + stop);
    await api("PATCH", `/api/bots/${b.id}/tasks/${b.threadId}`, { modelSelection: { instanceId: "activityFixture", model: "claude-sonnet-5" } });
    const sibling = await api("POST", `/api/bots/${b.id}/tasks`, { title: "Selected idle sibling" });
    const siblingId = sibling.body.task.threadId;
    expect((await api("POST", `/api/bots/${b.id}/messages`, { text: "WAIT_FOR_ACTIVITY_FIXTURE", threadId: b.threadId })).status).toBe(202);
    const state = async () => (await api("GET", "/api/bots")).body.bots.find((row: any) => row.id === b.id);
    await expect.poll(async () => (await state()).tasks.find((row: any) => row.threadId === b.threadId).busy).toBe(true);
    const token = await mint(b.id, b.threadId);
    const held = act(token, "slack/slack_post_message", { channel: "team", text: "Hi" });
    const card = await pending(b.threadId);
    expect((await state()).tasks.find((row: any) => row.threadId === b.threadId).activity).toBe("waiting-on-you");
    expect((await state()).tasks.find((row: any) => row.threadId === siblingId).busy).toBe(false);
    if (stop) await api("POST", `/api/bots/${b.id}/interrupt`, { threadId: b.threadId });
    await api("POST", `/api/threads/${b.threadId}/respond`, { requestId: card.card.requestId, behavior: "allow" });
    expect((await held).failed).toBe(stop);
    if (!stop) {
      writeFileSync(join(fixture.info.dataDir, "activity-release"), "fixture completion");
    }
    await expect.poll(async () => (await state()).activity, { timeout: 8_000 }).toBe("idle");
    expect((await state()).tasks.find((row: any) => row.threadId === siblingId)).toMatchObject({ busy: false, activity: "idle" });
  }
});

it("keeps two backups on one account with different models, and drops an exact repeat", async () => {
  const b = await bot("Same-account backups");
  const sonnet = { instanceId: "claude", model: "claude-sonnet-5" }, opus = { instanceId: "claude", model: "claude-opus-5" };
  const saved = await api("PATCH", `/api/bots/${b.id}`, { fallback: [sonnet, opus, { ...sonnet, model: " claude-sonnet-5 " }] });
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
  const fleet = await api("GET", "/api/bots");
  expect(fleet.body.bots.find((row: any) => row.id === b.id).fallback).toEqual([sonnet, opus]);
});

it("preserves accounts referenced by a fallback chain before delete or credential-directory change", async () => {
  const account = await api("POST", "/api/instances/claude-accounts", { displayName: "Fallback fixture account" });
  expect(account.status, JSON.stringify(account.body)).toBe(201);
  const instanceId = account.body.instanceId;
  const b = await bot("Referenced fallback");
  expect((await api("PATCH", `/api/bots/${b.id}`, { fallback: [{ instanceId, model: "claude-sonnet-5" }] })).status).toBe(200);
  expect((await api("DELETE", `/api/instances/${instanceId}`)).status).toBe(409);
  expect((await api("PATCH", `/api/instances/${instanceId}`, { configDir: join(fixture.info.dataDir, "synthetic-account-directory") })).status).toBe(409);
  await api("PATCH", `/api/bots/${b.id}`, { fallback: [] });
  expect((await api("DELETE", `/api/instances/${instanceId}`)).status).toBe(200);
});
