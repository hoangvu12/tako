import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { launchVerificationServer, verificationServerEnvironment, type VerificationServer } from "../../scripts/control-tako.ts";
import { SessionRegistry } from "./sessions.ts";
import { waitForExit } from "./testing/cleanup.ts";
import { startFakeApps, type FakeApps } from "./testing/fake-apps.ts";

const key = "isolated-trust-capability";
let fixture: VerificationServer;
let child: ChildProcess;
let apps: FakeApps;
let admin: string;
let member: string;
let fullBot: any;
let draftBot: any;
let draftHelper: any;
let outboundPolicyBot: any;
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
  expect((await api("PATCH", `/api/bots/${created.body.bot.id}`, { approvalMode: "ask" })).status).toBe(200);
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
  fixture = await launchVerificationServer();
  // Seed an already-granted Full task here only: the public API refuses operator grants outside the desktop channel.
  const created = await fetch(fixture.info.url + "/api/bots", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Existing Full grant" }) });
  expect(created.status).toBe(201);
  fullBot = (await created.json() as any).bot;
  const draftCreated = await fetch(fixture.info.url + "/api/bots", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Full Gmail draft fixture" }) });
  expect(draftCreated.status).toBe(201);
  draftBot = (await draftCreated.json() as any).bot;
  const helperCreated = await fetch(fixture.info.url + "/api/bots", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Full Gmail delegate fixture" }) });
  expect(helperCreated.status).toBe(201);
  draftHelper = (await helperCreated.json() as any).bot;
  const policyCreated = await fetch(fixture.info.url + "/api/bots", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Full outbound policy fixture" }) });
  expect(policyCreated.status).toBe(201);
  outboundPolicyBot = (await policyCreated.json() as any).bot;
  const capCreated = await fetch(fixture.info.url + "/api/bots", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Full default cap fixture" }) });
  expect(capCreated.status).toBe(201);
  capBot = (await capCreated.json() as any).bot;
  await waitForExit(fixture.child, { signal: "SIGTERM" });
  const botsFile = join(fixture.info.dataDir, "bots.json");
  const bots = JSON.parse(readFileSync(botsFile, "utf8"));
  const saved = bots.find((row: any) => row.id === fullBot.id);
  for (const full of [saved, ...[draftBot, draftHelper, outboundPolicyBot, capBot].map(bot => bots.find((row: any) => row.id === bot.id))]) {
    full.approvalMode = "full";
    full.autoApprove = false;
    for (const task of full.tasks) { task.approvalMode = "full"; task.autoApprove = false; }
  }
  // Full access asks only for a bot someone set a sending rule on.
  for (const bot of [fullBot, draftBot, draftHelper, outboundPolicyBot]) bots.find((row: any) => row.id === bot.id).outbound = { policy: "ask", dailyCap: 100 };
  writeFileSync(botsFile, JSON.stringify(bots));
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
    env: { ...verificationServerEnvironment({ TAKO_APP_CATALOG_DIR: apps.catalogDir }, fixture.info.dataDir, Number(new URL(fixture.info.url).port)),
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

afterAll(async () => {
  const evidencePath = fixture.info.logPath + ".trust-controls.json";
  writeFileSync(evidencePath, JSON.stringify({ fixture: fixture.info, evidence, calls: apps.calls }, null, 2));
  await waitForExit(child, { signal: "SIGTERM" });
  await fixture.close();
  await apps.close();
  console.info(JSON.stringify({ logPath: fixture.info.logPath, evidencePath, fixtureRemoved: !existsSync(fixture.info.dataDir) }));
});

it("keeps policy changes admin-only", async () => {
  const b = await bot("Trust authority");
  for (const patch of [{ outbound: { policy: "allow", dailyCap: 100 } }, { connectorScopes: null }, { fallback: [] }]) {
    expect((await api("PATCH", `/api/bots/${b.id}`, patch, member)).status).toBe(403);
  }
  expect((await api("PATCH", `/api/bots/${b.id}`, { fallback: [{ instanceId: "claude", model: " " }] })).status).toBe(400);
});

it("honors outbound approval and the daily allowance at Full access, and still refuses apps outside scope", async () => {
  const b = fullBot;
  expect((await api("GET", "/api/bots")).body.bots.find((row: any) => row.id === b.id).approvalMode).toBe("full");
  let token = await mint(b.id, b.threadId);
  const before = apps.calls.length;
  const denied = act(token, "gmail/gmail_send_email", mail("first@fixture.test"));
  notSent(await denied);
  await respond(b.threadId, "deny");
  // a declined send is final for the chat: the same one again is refused with no new card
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
  expect((await api("GET", `/api/bots/${b.id}/outbound`)).body.today, "the approved email counts once it goes out").toBe(1);
  await api("PATCH", `/api/bots/${b.id}`, { outbound: { policy: "allow", dailyCap: 2 } });
  const cardCount = await asked();
  expect((await act(token, "slack/slack_post_message", { channel: "fixture", text: "Allowed once" })).failed).toBe(false);
  expect((await cards(b.threadId)).findLast((row) => row.card?.appAction)?.card, "a message sent without asking leaves its record").toMatchObject({ tool: "slack/slack_post_message", actionKind: "message", answered: "allow", autoApplied: true, sendResult: { state: "sent" } });
  expect((await api("GET", `/api/bots/${b.id}/outbound`)).body.today).toBe(2);
  expect((await act(token, "slack/slack_post_message", { channel: "fixture", text: "Over the limit" })).failed).toBe(true);
  expect(await asked()).toBe(cardCount);
  notSent(await act(token, "gmail/custom_api_call", RAW_SEND));
  await respond(b.threadId, "deny");
  await api("PATCH", `/api/bots/${b.id}`, { connectorScopes: { apps: { gmail: "read" } } });
  expect((await act(token, "gmail/gmail_send_email", mail("third@fixture.test"))).failed).toBe(true);
  expect(did(before)).toEqual(["gmail_send_email", "slack_post_message"]);
});

it("says on the card of a delete the person allowed whether the app did it", async () => {
  const b = await bot("Delete result");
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

it("honors Ask every time at Full access whatever the person wrote, and for every way to send", async () => {
  const b = outboundPolicyBot;
  expect((await api("PATCH", `/api/bots/${b.id}`, { outbound: { policy: "invalid", dailyCap: 100 } })).status).toBe(400);
  expect((await api("PATCH", `/api/bots/${b.id}`, { outbound: { policy: "allow", dailyCap: 100 } }, member)).status).toBe(403);
  const before = apps.calls.length;
  for (const text of ["Responde a Sam, no lo envíes", "Sam को जवाब लिखो, भेजना मत", "Samに返信を書いて、送信しないで", "Send the email now"]) {
    expect((await api("POST", `/api/bots/${b.id}/messages`, { text, threadId: b.threadId })).status).toBe(202);
    await expect.poll(async () => (await api("GET", "/api/bots")).body.bots.find((bot: any) => bot.id === b.id).busy, { timeout: 10_000 }).toBe(false);
    const send = act(await mint(b.id, b.threadId), "gmail/gmail_send_email", mail("sam@example.test", `Never sent without consent: ${text}`));
    await respond(b.threadId, "deny");
    notSent(await send);
  }
  const token = await mint(b.id, b.threadId);
  for (const [what, input] of [["gmail/gmail_send_email", mail("lee@example.test")], ["slack/slack_post_message", { channel: "team", text: "Hi" }], ["gmail/custom_api_call", RAW_SEND]] as const) {
    const send = act(token, what, input);
    await respond(b.threadId, "deny");
    notSent(await send);
  }
  expect(did(before)).toEqual([]);
});

it("honors the daily allowance for explicit draft-and-send requests without classifying their wording", async () => {
  const b = outboundPolicyBot;
  const lunch = { channel: "team", text: "Lunch at noon?" };
  const firstTry = act(await mint(b.id, b.threadId), "slack/slack_post_message", lunch);
  await respond(b.threadId, "deny");
  notSent(await firstTry);
  expect((await api("PATCH", `/api/bots/${b.id}`, { outbound: { policy: "allow", dailyCap: 100 }, emailReview: false })).status).toBe(200);
  const before = apps.calls.length;
  const cardCount = (await cards(b.threadId)).filter(row => row.card?.outboundRequest).length;
  for (const text of ["Draft a reply to Sam and send it", "Write a draft and then send it to the team"]) {
    expect((await api("POST", `/api/bots/${b.id}/messages`, { text, threadId: b.threadId })).status).toBe(202);
    await expect.poll(async () => (await api("GET", "/api/bots")).body.bots.find((bot: any) => bot.id === b.id).busy, { timeout: 10_000 }).toBe(false);
    expect((await act(await mint(b.id, b.threadId), "gmail/gmail_send_email", mail("sam@example.test"))).failed).toBe(false);
  }
  expect(did(before)).toEqual(["gmail_send_email", "gmail_send_email"]);
  expect((await cards(b.threadId)).filter(row => row.card?.outboundRequest)).toHaveLength(cardCount);
  const secondTry = act(await mint(b.id, b.threadId), "slack/slack_post_message", lunch);
  await pending(b.threadId);
  expect(did(before)).toEqual(["gmail_send_email", "gmail_send_email"]);
  await respond(b.threadId, "allow");
  expect((await secondTry).failed).toBe(false);
  expect(did(before)).toEqual(["gmail_send_email", "gmail_send_email", "slack_post_message"]);
  expect((await api("PATCH", `/api/bots/${b.id}`, { outbound: { policy: "ask", dailyCap: 100 } })).status).toBe(200);
});

it("writes one draft per Gmail thread and request, revises it later, and sends it only as its card shows it", async () => {
  const b = draftBot;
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
  await api("PATCH", `/api/bots/${b.id}`, { outbound: { policy: "allow", dailyCap: 100 }, emailReview: false });
  notSent(await act(revision, "gmail/gmail_send_draft", { draft_id: draftId }));
  const card = await pending(b.threadId);
  expect(card.card.email, "a saved draft waits whatever the switch says").toMatchObject({ to: ["support@example.test"], subject: "Hi", body: "Revised reply", draft: true });
  expect(did(before)).toEqual(["gmail_create_draft", "gmail_update_draft", "gmail_get_draft"]);
  const shown = async () => (await cards(b.threadId)).find(row => row.id === card.id).card;
  gmailDrafts.set(draftId!, { ...gmailDrafts.get(draftId!), body: "Changed in Gmail" });
  await respond(b.threadId, "allow");
  await expect.poll(shown).toMatchObject({ email: { body: "Changed in Gmail" }, emailProblem: { kind: "changed" } });
  expect(did(before)).not.toContain("gmail_send_draft");
  await throughTurn(b, () => respond(b.threadId, "allow"));
  expect(did(before).at(-1)).toBe("gmail_send_draft");
  expect((await shown()).sendResult).toEqual({ state: "sent" });
});

it("retains Gmail draft limits through delegated work and the requester's resumed turn", async () => {
  const b = draftBot;
  const helper = draftHelper;
  for (const bot of [b, helper]) {
    expect((await api("PATCH", `/api/bots/${bot.id}`, { modelSelection: { instanceId: "gmailFixture", model: "claude-sonnet-5" }, threadId: bot.threadId, peers: [b.id, helper.id].filter(id => id !== bot.id), acknowledgePeerScope: true, outbound: { policy: "ask", dailyCap: 100 } })).status).toBe(200);
  }
  const draft = { ...mail("sam@example.test", "Draft response"), thread_id: "continued-thread" };
  const write = { server: "apps", tool: "run_app_action", arguments: callOf("gmail/gmail_create_draft", draft) };
  const send = { server: "apps", tool: "run_app_action", arguments: callOf("gmail/gmail_send_email", mail("sam@example.test", "Draft response")) };
  writeFileSync(join(fixture.info.dataDir, "gmail-plan.json"), JSON.stringify({
    [b.id]: {
      timeoutMs: 60_000,
      steps: [write, { arguments: { title: "Check", bot_ids: [helper.id], message: "Check the proposed response" } }],
      reply: "Waiting for a check", resumeSteps: [{ ...write, expectError: true }, send], resumeReply: "Draft remains unsent",
    },
    [helper.id]: { timeoutMs: 60_000, steps: [send], reply: "Checked the response" },
  }));
  const before = apps.calls.length;
  expect((await api("POST", `/api/bots/${b.id}/messages`, { text: "Draft a reply. Do not send it. Ask your teammate to check it.", threadId: b.threadId })).status).toBe(202);
  let delegatedThread = "";
  await expect.poll(async () => {
    const fresh = (await api("GET", "/api/bots")).body.bots.find((bot: any) => bot.id === helper.id);
    delegatedThread = fresh.tasks.find((task: any) => task.busy)?.threadId ?? "";
    return Boolean(delegatedThread);
  }, { timeout: 15_000 }).toBe(true);
  for (const threadId of [delegatedThread, b.threadId]) {
    await pending(threadId);
    expect(did(before)).toEqual(["gmail_create_draft"]);
    await respond(threadId, "deny");
  }
  await expect.poll(async () => (await cards(b.threadId)).some(row => row.text === "Draft remains unsent"), { timeout: 15_000 }).toBe(true);
  const planEvidence = readFileSync(join(fixture.info.dataDir, "gmail-plan.json.evidence.jsonl"), "utf8");
  evidence.push({ gmailContinuation: planEvidence });
  expect(planEvidence).toContain("already created or attempted");
  expect(gmailDrafts.size).toBe(2);
}, 90_000);

it("honors Ask every time on Full-access delegated and resumed turns without relying on wording or a draft write", async () => {
  const b = outboundPolicyBot;
  const helper = draftHelper;
  for (const bot of [b, helper]) {
    expect((await api("PATCH", `/api/bots/${bot.id}`, { modelSelection: { instanceId: "gmailFixture", model: "claude-sonnet-5" }, threadId: bot.threadId, peers: [b.id, helper.id].filter(id => id !== bot.id), acknowledgePeerScope: true, outbound: { policy: "ask", dailyCap: 100 } })).status).toBe(200);
  }
  const send = { server: "apps", tool: "run_app_action", arguments: callOf("gmail/gmail_send_email", mail("sam@example.test", "From a teammate")) };
  writeFileSync(join(fixture.info.dataDir, "gmail-plan.json"), JSON.stringify({
    [b.id]: { timeoutMs: 60_000, steps: [{ arguments: { title: "Check", bot_ids: [helper.id], message: "Check the response" } }],
      reply: "Waiting for review", resumeSteps: [send], resumeReply: "Outbound policy retained" },
    [helper.id]: { timeoutMs: 60_000, steps: [send], reply: "Reviewed" },
  }));
  const before = apps.calls.length;
  expect((await api("POST", `/api/bots/${b.id}/messages`, { text: "Responde a Sam, no lo envíes", threadId: b.threadId })).status).toBe(202);
  let delegatedThread = "";
  await expect.poll(async () => {
    const fresh = (await api("GET", "/api/bots")).body.bots.find((bot: any) => bot.id === helper.id);
    delegatedThread = fresh.tasks.find((task: any) => task.busy)?.threadId ?? "";
    return Boolean(delegatedThread);
  }, { timeout: 15_000 }).toBe(true);
  for (const threadId of [delegatedThread, b.threadId]) {
    await respond(threadId, "deny");
    expect(did(before)).toEqual([]);
  }
  await expect.poll(async () => (await cards(b.threadId)).some(row => row.text === "Outbound policy retained"), { timeout: 15_000 }).toBe(true);
  evidence.push({ outboundPolicyDelegation: readFileSync(join(fixture.info.dataDir, "gmail-plan.json.evidence.jsonl"), "utf8") });
}, 90_000);

it("sends 25 a day at Full access with no sending rule, refuses the 26th, and a routine at the cap reports it with no card", async () => {
  const b = capBot;
  // an email waits on the person's review even here, so the allowance is counted with chat messages
  const message = (channel: string) => ({ channel, text: "Reminder: see you at nine." });
  const token = await mint(b.id, b.threadId);
  const before = apps.calls.length;
  const sent = () => did(before).length;
  const answers: { failed: boolean }[] = [];
  for (const together of [7, 7, 7, 5]) answers.push(...await Promise.all(Array.from({ length: together }, (_, count) => act(token, "slack/slack_post_message", message(`person${answers.length + count}`)))));
  expect(answers.filter((answer) => answer.failed), "calls made together don't overspend either").toHaveLength(1);
  expect(sent()).toBe(25);
  expect((await api("GET", `/api/bots/${b.id}/outbound`)).body.today).toBe(25);
  const refused = await act(token, "slack/slack_post_message", message("late"));
  expect(refused.failed).toBe(true);
  expect(refused.text).toMatch(/did not send this\. Full default cap fixture has reached its daily limit of 25 outbound actions at “Just do it”/);
  expect(sent(), "nothing was sent").toBe(25);

  expect((await api("PATCH", `/api/bots/${b.id}`, { modelSelection: { instanceId: "gmailFixture", model: "claude-sonnet-5" }, threadId: b.threadId })).status).toBe(200);
  writeFileSync(join(fixture.info.dataDir, "gmail-plan.json"), JSON.stringify({ [b.id]: { timeoutMs: 60_000,
    steps: [{ server: "apps", tool: "run_app_action", arguments: callOf("slack/slack_post_message", message("team")), expectError: true }],
    reply: "Report: the reminder was not sent, the daily sending limit is reached." } }));
  const created = await api("POST", "/api/routines", { name: "Morning reminder", prompt: "Send the morning reminder to the team channel.", botId: b.id, schedule: { type: "interval", everyMinutes: 1440, anchorAt: Date.now() + 86_400_000 } });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const { run } = (await api("POST", `/api/routines/${created.body.routine.id}/run`)).body;
  let finished: any;
  await expect.poll(async () => (finished = (await api("GET", "/api/routines")).body.runs.find((item: any) => item.id === run.id))?.status, { timeout: 45_000 }).toBe("completed");
  expect(finished.output).toContain("Report: the reminder was not sent");
  expect(sent()).toBe(25);
  const threads = (await api("GET", "/api/bots")).body.bots.find((bot: any) => bot.id === b.id).tasks.map((task: any) => task.threadId);
  for (const thread of threads) expect((await cards(thread)).filter((row: any) => row.card?.outboundRequest), "no card waits on anyone").toEqual([]);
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

it("honors Ask every time enabled while a Full-access send is waiting for dispatch", async () => {
  const b = fullBot;
  await api("PATCH", `/api/bots/${b.id}`, { outbound: { policy: "allow", dailyCap: 100 }, emailReview: false, connectorScopes: { apps: { gmail: "write", slack: "write" } } });
  const token = await mint(b.id, b.threadId);
  const before = apps.calls.length;
  const download = holdBeforeStart("gmail");
  const send = act(token, "gmail/gmail_send_email", mail("kim@example.test"));
  await download.asked;
  expect((await api("PATCH", `/api/bots/${b.id}`, { outbound: { policy: "ask", dailyCap: 100 } })).status).toBe(200);
  download.release();
  expect((await send).failed).toBe(true);
  expect(did(before)).toEqual([]);
  const nextSend = act(token, "gmail/gmail_send_email", mail("kim@example.test"));
  await respond(b.threadId, "deny");
  notSent(await nextSend);
  expect((await api("PATCH", `/api/bots/${b.id}`, { outbound: { policy: "allow", dailyCap: 100 } })).status).toBe(200);
  // the send declined on the card stays declined; another goes out at once
  expect((await act(token, "gmail/gmail_send_email", mail("kim@example.test"))).failed).toBe(true);
  expect((await act(token, "gmail/gmail_send_email", mail("lee@example.test"))).failed).toBe(false);
  expect(did(before)).toEqual(["gmail_send_email"]);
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

it("sends nothing if the allowance cannot be durably written", async () => {
  const b = await bot("Failed allowance");
  await api("PATCH", `/api/bots/${b.id}`, { outbound: { policy: "allow", dailyCap: 1 } });
  const token = await mint(b.id, b.threadId);
  const file = join(fixture.info.dataDir, "outbound-counts.json");
  renameSync(file, file + ".saved");
  mkdirSync(file);
  const before = apps.calls.length;
  expect((await act(token, "slack/slack_post_message", { channel: "fixture", text: "Hi" })).failed).toBe(true);
  expect(did(before)).toEqual([]);
  expect((await api("GET", `/api/bots/${b.id}/outbound`)).body.today).toBe(0);
});
