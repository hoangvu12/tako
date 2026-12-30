import { existsSync, readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";

import { launchVerificationServer, runControlTako } from "../../scripts/control-tako.ts";
import { MOVED_CLOCK, movedClock, type MovedClock } from "./testing/moved-clock.ts";

type Answer = { status: 429; retryAfter?: string } | { status: 402 } | { status: 200 };

interface Provider { server: Server; port: number; requests: string[]; answer: Answer }

async function startProvider(): Promise<Provider> {
  const provider = { requests: [] as string[], answer: { status: 200 } as Answer } as Provider;
  provider.server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => { raw += chunk; });
    req.on("end", () => {
      if (req.url === "/v1/models") {
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ data: [{ id: "minimax-m3" }] }));
        return;
      }
      if (req.url !== "/v1/chat/completions") { res.writeHead(404).end(); return; }
      provider.requests.push(raw);
      const { answer } = provider;
      if (answer.status === 429) {
        res.writeHead(429, { "content-type": "application/json", ...(answer.retryAfter ? { "retry-after": answer.retryAfter } : {}) })
          .end(JSON.stringify({ error: { message: "Rate limit reached for requests", type: "rate_limit_error" } }));
        return;
      }
      if (answer.status === 402) {
        res.writeHead(402, { "content-type": "application/json" }).end(JSON.stringify({ error: { message: "Insufficient balance" } }));
        return;
      }
      const send = { index: 0, id: `send-${provider.requests.length}`, type: "function", function: { name: "agents_send_message", arguments: JSON.stringify({ text: "fixture reply", end_turn: true }) } };
      const choice = (JSON.parse(raw) as { tools?: unknown[] }).tools?.length ? { delta: { tool_calls: [send] }, finish_reason: "tool_calls" } : { delta: { content: "fixture reply" }, finish_reason: "stop" };
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end(`data: ${JSON.stringify({ choices: [choice] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise<void>((resolve) => provider.server.listen(0, "127.0.0.1", resolve));
  const address = provider.server.address();
  if (!address || typeof address === "string") throw new Error("fixture provider has no port");
  provider.port = address.port;
  return provider;
}

interface Fixture {
  api: (method: string, path: string, body?: unknown) => Promise<any>;
  control: (...args: string[]) => Promise<any>;
  provider: Provider;
  dataDir: string;
  clock: MovedClock;
}

async function withRateLimitFixture(env: NodeJS.ProcessEnv, check: (fixture: Fixture) => Promise<void>) {
  const provider = await startProvider();
  const fixture = await launchVerificationServer({ ...env, FAKE_CHAT_RETRY_SCALE: "0.01", TAKO_QUOTA_SWITCH: "0" });
  const { dataDir, url, logPath } = fixture.info;
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(url + path, {
      method, headers: { "content-type": "application/json", origin: url },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(30_000),
    });
    const result = await response.json();
    expect(response.ok, `${method} ${path}: ${JSON.stringify(result)}`).toBe(true);
    return result;
  };
  const control = (...args: string[]) => runControlTako([...args, "--url", url]) as Promise<any>;
  try {
    await api("PUT", "/api/config", {
      openaiCompat: { url: `http://127.0.0.1:${provider.port}/v1`, key: "fixture-minimax-key", model: "minimax-m3" },
      instances: { openaiCompat: { driver: "openai-compat" } },
    });
    const { bots } = await api("GET", "/api/bots") as { bots: Array<{ id: string; chiefOfStaff?: boolean }> };
    const starter = bots.find((bot) => bot.chiefOfStaff);
    if (starter) await api("PATCH", `/api/bots/${starter.id}`, { chiefOfStaff: false });
    await check({ api, control, provider, dataDir, clock: movedClock(dataDir) });
  } finally {
    await fixture.close();
    await new Promise<void>((resolve) => provider.server.close(() => resolve()));
    console.info(JSON.stringify({ logPath, fixtureRemoved: !existsSync(dataDir) }));
  }
}

const AFTER_RESET_MS = 30_000, SPREAD_AT_MOST_MS = 30_000;
const FIRST_REFUSAL_MS = 60_000, SECOND_REFUSAL_MS = 2 * FIRST_REFUSAL_MS, THIRD_REFUSAL_MS = 2 * SECOND_REFUSAL_MS;
const TRIES_LATE_AT_MOST_MS = 15_000;
const RETRY_AFTER_MS = 20_000, WAIT_AFTER_A_RESUME_MS = Math.max(FIRST_REFUSAL_MS, RETRY_AFTER_MS + AFTER_RESET_MS);
const SIDE_JOB = "You write one short chat message for";
const messagesOf = async (api: Fixture["api"], threadId: string) => (await api("GET", `/api/threads/${threadId}/messages?limit=200`)).messages as any[];
const errorRows = (messages: any[]) => messages.filter((message) => message.tool?.name?.startsWith("error:"));
const lastReply = (messages: any[]) => messages.findLast((message) => message.role === "bot" && message.kind === "text")?.text;
const heldTurns = (dataDir: string) => {
  const file = join(dataDir, "limit-held-turns.json");
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) as any[] : [];
};

function savedStart(dataDir: string, { refusedAfter, refusedBy, waitMs }: { refusedAfter: number; refusedBy: number; waitMs: number }): number {
  const { wakeAt } = heldTurns(dataDir)[0];
  expect(wakeAt).toBeGreaterThanOrEqual(refusedAfter + waitMs);
  expect(wakeAt).toBeLessThanOrEqual(refusedBy + waitMs + Math.min(SPREAD_AT_MOST_MS, waitMs / 5));
  return wakeAt;
}

async function scoutOnMiniMax(control: Fixture["control"]) {
  const { bot } = await control("new-bot", "--name", "Scout");
  await control("set-model", "--bot", bot.id, "--instance", "openaiCompat", "--model", "minimax-m3");
  return { botId: bot.id as string, threadId: bot.activeTaskId as string };
}

it("a key answering 429 with no Retry-After: the turn and the next message wait without asking the key again, then carry on by themselves", async () => {
  await withRateLimitFixture(MOVED_CLOCK, async ({ api, control, provider, dataDir, clock }) => {
    const { botId, threadId } = await scoutOnMiniMax(control);
    provider.answer = { status: 429 };
    const sentAt = clock.now();
    await control("send", "--bot", botId, "--task", threadId, "--text", "Draft the reply to Acme");
    expect((await control("wait", "--bot", botId, "--task", threadId, "--timeout", "30")).status).toBe("failed");
    expect(provider.requests.filter((body) => !body.includes(SIDE_JOB))).toHaveLength(4);

    await expect.poll(async () => errorRows(await messagesOf(api, threadId)).at(-1)?.tool?.limitHold, { timeout: 10_000 }).toBeDefined();
    const row = errorRows(await messagesOf(api, threadId)).at(-1).tool;
    expect(row.reason).toBe("usage_limit");
    expect(row.limitHold.resetsAt).toBeGreaterThanOrEqual(sentAt + FIRST_REFUSAL_MS);
    expect(row.limitHold.resetsAt).toBeLessThanOrEqual(clock.now() + FIRST_REFUSAL_MS);
    expect(heldTurns(dataDir)).toEqual([expect.objectContaining({ threadId, engine: "openaiCompat", rate: true, request: "Draft the reply to Acme" })]);

    const sentAgainAt = clock.now();
    await control("send", "--bot", botId, "--task", threadId, "--text", "Also cc Dana");
    await control("wait", "--bot", botId, "--task", threadId, "--timeout", "30");
    expect(provider.requests.filter((body) => !body.includes(SIDE_JOB)).length).toBe(8);
    await expect.poll(() => heldTurns(dataDir), { timeout: 10_000 }).toEqual([expect.objectContaining({ threadId, rate: true, request: "Also cc Dana" })]);
    const secondRefusedBy = clock.now(), secondTurn = provider.requests.length;

    const secondStart = savedStart(dataDir, { refusedAfter: sentAgainAt, refusedBy: secondRefusedBy, waitMs: SECOND_REFUSAL_MS + AFTER_RESET_MS });
    await clock.moveTo(secondStart - 1_000);
    expect(heldTurns(dataDir)[0]).toMatchObject({ resumes: 0 });
    expect(provider.requests.length, "a second before the second refusal's wait can end, twice the first").toBe(secondTurn);
    const thirdRefusedAfter = clock.now();
    await clock.happensBy(secondStart, TRIES_LATE_AT_MOST_MS, () => expect(provider.requests.length, "the wait is over").toBeGreaterThan(secondTurn));
    await clock.happensBy(secondStart, TRIES_LATE_AT_MOST_MS, () => expect(heldTurns(dataDir)[0]).toMatchObject({ resumes: 1, wakeAt: expect.toSatisfy((at: number) => at > clock.now()) }));
    await clock.happensBy(secondStart, TRIES_LATE_AT_MOST_MS, async () => expect(errorRows(await messagesOf(api, threadId)).at(-1)?.tool?.limitHold).toBeDefined());
    const thirdRefusedBy = clock.now(), afterResume = provider.requests.length;
    const thirdStart = savedStart(dataDir, { refusedAfter: thirdRefusedAfter, refusedBy: thirdRefusedBy, waitMs: THIRD_REFUSAL_MS + AFTER_RESET_MS });
    await clock.moveTo(thirdStart - 1_000);
    expect(heldTurns(dataDir)[0]).toMatchObject({ resumes: 1 });
    expect(provider.requests.length, "a second before the third one's can end, twice as long again").toBe(afterResume);

    provider.answer = { status: 200 };
    await clock.happensBy(thirdStart, TRIES_LATE_AT_MOST_MS, () => expect(provider.requests.length, "the wait is over").toBeGreaterThan(afterResume));
    await clock.happensBy(thirdStart, TRIES_LATE_AT_MOST_MS, async () => expect(lastReply(await messagesOf(api, threadId))).toBe("fixture reply"));
    const resumed = provider.requests.at(-1)!;
    expect(resumed).toContain("Also cc Dana");
    await clock.happensBy(thirdStart, TRIES_LATE_AT_MOST_MS, () => expect(heldTurns(dataDir)).toEqual([]));
    expect(errorRows(await messagesOf(api, threadId)).some((message) => message.tool.limitHold)).toBe(false);
  });
}, 240_000);

it("a 429 naming a Retry-After waits that long; a 402 is told once as out of credit and not sent again", async () => {
  await withRateLimitFixture({}, async ({ api, control, provider, dataDir }) => {
    const { botId, threadId } = await scoutOnMiniMax(control);
    provider.answer = { status: 429, retryAfter: "20" };
    const sentAt = Date.now();
    await control("send", "--bot", botId, "--task", threadId, "--text", "Summarise the inbox");
    expect((await control("wait", "--bot", botId, "--task", threadId, "--timeout", "30")).status).toBe("failed");
    await expect.poll(async () => errorRows(await messagesOf(api, threadId)).at(-1)?.tool?.limitHold, { timeout: 10_000 }).toBeDefined();
    const row = errorRows(await messagesOf(api, threadId)).at(-1).tool;
    expect(row.reason).toBe("usage_limit");
    expect(row.limitHold.resetsAt - sentAt).toBeGreaterThanOrEqual(19_000);
    expect(row.limitHold.resetsAt - Date.now()).toBeLessThanOrEqual(20_000);
    await api("POST", `/api/bots/${botId}/interrupt`, { threadId });
    await expect.poll(() => heldTurns(dataDir), { timeout: 5_000 }).toEqual([]);

    const { bot: other } = await control("new-bot", "--name", "Ledger");
    provider.answer = { status: 402 };
    await new Promise((resolve) => setTimeout(resolve, Math.max(0, row.limitHold.resetsAt - Date.now()) + 500));
    await control("set-model", "--bot", other.id, "--instance", "openaiCompat", "--model", "minimax-m3");
    const before = provider.requests.length;
    await control("send", "--bot", other.id, "--task", other.activeTaskId, "--text", "Reply briefly.");
    expect((await control("wait", "--bot", other.id, "--task", other.activeTaskId, "--timeout", "30")).status).toBe("failed");
    expect(provider.requests.length - before).toBe(1);
    const credit = errorRows(await messagesOf(api, other.activeTaskId)).at(-1).tool;
    expect(credit.reason).toBe("credits");
  });
}, 180_000);

it("a key asking for Retry-After 20 three times in a row: the turn keeps waiting each time and then finishes", async () => {
  await withRateLimitFixture(MOVED_CLOCK, async ({ api, control, provider, dataDir, clock }) => {
    const { botId, threadId } = await scoutOnMiniMax(control);
    provider.answer = { status: 429, retryAfter: "20" };
    const sentAt = clock.now();
    await control("send", "--bot", botId, "--task", threadId, "--text", "Book the venue");
    expect((await control("wait", "--bot", botId, "--task", threadId, "--timeout", "30")).status).toBe("failed");
    await expect.poll(() => heldTurns(dataDir), { timeout: 10_000 }).toEqual([expect.objectContaining({ threadId, rate: true, resumes: 0 })]);
    const turnRequests = () => provider.requests.filter((body) => !body.includes(SIDE_JOB)).length;
    let refusedAfter = sentAt, refusedBy = clock.now(), waitMs = RETRY_AFTER_MS + AFTER_RESET_MS;
    const startAfterNothingEarly = async () => {
      const waiting = provider.requests.length, held = heldTurns(dataDir);
      const start = savedStart(dataDir, { refusedAfter, refusedBy, waitMs });
      await clock.moveTo(start - 1_000);
      expect(heldTurns(dataDir)).toEqual(held);
      expect(provider.requests.length, "a second before the wait ends").toBe(waiting);
      return start;
    };
    for (const resumes of [1, 2]) {
      const before = turnRequests(), start = await startAfterNothingEarly();
      refusedAfter = clock.now();
      await clock.happensBy(start, TRIES_LATE_AT_MOST_MS, () => expect(turnRequests(), "the wait is over").toBeGreaterThan(before));
      await clock.happensBy(start, TRIES_LATE_AT_MOST_MS, () => expect(heldTurns(dataDir)[0]).toMatchObject({ rate: true, resumes, wakeAt: expect.toSatisfy((at: number) => at > clock.now()) }));
      await clock.happensBy(start, TRIES_LATE_AT_MOST_MS, async () => expect(errorRows(await messagesOf(api, threadId)).at(-1)?.tool?.limitHold?.resetsAt).toBeGreaterThanOrEqual(refusedAfter + RETRY_AFTER_MS));
      expect(turnRequests() - before, "one resumed turn's own tries, not a storm").toBeLessThanOrEqual(4);
      refusedBy = clock.now();
      waitMs = WAIT_AFTER_A_RESUME_MS;
    }
    const lastStart = await startAfterNothingEarly();
    provider.answer = { status: 200 };
    await clock.happensBy(lastStart, TRIES_LATE_AT_MOST_MS, async () => expect(lastReply(await messagesOf(api, threadId))).toBe("fixture reply"));
    expect(provider.requests.at(-1)).toContain("Book the venue");
    await clock.happensBy(lastStart, TRIES_LATE_AT_MOST_MS, () => expect(heldTurns(dataDir)).toEqual([]));
    const lines = (await messagesOf(api, threadId)).filter((message) => message.tool?.name?.startsWith("notice:") || message.tool?.name?.startsWith("Claude") || /stopped waiting/.test(message.tool?.name ?? ""));
    expect(lines).toEqual([]);
  });
}, 240_000);

it("a turn the person did not start while the key waits (a webhook's run) waits too, asks the key nothing meanwhile, and is never dropped", async () => {
  await withRateLimitFixture(MOVED_CLOCK, async ({ api, control, provider, dataDir, clock }) => {
    const { botId, threadId } = await scoutOnMiniMax(control);
    provider.answer = { status: 429, retryAfter: "20" };
    const sentAt = clock.now();
    await control("send", "--bot", botId, "--task", threadId, "--text", "Watch the deploys");
    expect((await control("wait", "--bot", botId, "--task", threadId, "--timeout", "30")).status).toBe("failed");
    await expect.poll(() => heldTurns(dataDir), { timeout: 10_000 }).toHaveLength(1);
    const waiting = provider.requests.length, refusedBy = clock.now(), start = savedStart(dataDir, { refusedAfter: sentAt, refusedBy, waitMs: RETRY_AFTER_MS + AFTER_RESET_MS });

    const hook = await api("POST", "/api/webhooks", { name: "Deploys", prompt: "Say the deploy went out.", botId });
    const delivered = await fetch(hook.credential.url, {
      method: "POST", headers: { authorization: `Bearer ${hook.credential.secret}`, "content-type": "application/json" }, body: JSON.stringify({ text: "Deploy 42 is live." }),
    });
    expect(delivered.status).toBe(202);
    const webhookThreads = async () => ((await api("GET", "/api/bots")).bots.find((bot: any) => bot.id === botId).tasks as any[]).map((task) => task.threadId as string);
    await expect.poll(async () => (await webhookThreads()).length, { timeout: 5_000 }).toBe(2);
    await clock.moveTo(sentAt + RETRY_AFTER_MS - 1_000);
    expect(provider.requests.length, "nothing asks the key while it waits").toBe(waiting);

    provider.answer = { status: 200 };
    const replies = async (id: string) => (await messagesOf(api, id)).filter((message) => message.role === "bot" && message.kind === "text").map((message) => message.text);
    const answered = async (threads: string[]) => (await Promise.all(threads.map(replies))).flat().filter((text) => text === "fixture reply").length;
    await clock.happensBy(refusedBy + RETRY_AFTER_MS, TRIES_LATE_AT_MOST_MS, async () => expect(answered((await webhookThreads()).filter((id) => id !== threadId))).resolves.toBe(1));
    await clock.happensBy(start, TRIES_LATE_AT_MOST_MS, async () => expect(answered(await webhookThreads())).resolves.toBe(2));
    const tasks = (await api("GET", "/api/bots")).bots.find((bot: any) => bot.id === botId).tasks as any[];
    const run = tasks.find((task) => task.threadId !== threadId && task.title.startsWith("Deploys"));
    const runRows = await messagesOf(api, run.threadId);
    expect(runRows.filter((message) => message.role === "user").length, "the run started once, after the wait").toBe(1);
    expect(errorRows(runRows)).toEqual([]);
    const prompts = provider.requests.filter((body) => !body.includes(SIDE_JOB)).slice(-2).join("\n");
    expect(prompts).toContain("Deploy 42 is live.");
    expect(prompts).toContain("Watch the deploys");
  });
}, 240_000);
