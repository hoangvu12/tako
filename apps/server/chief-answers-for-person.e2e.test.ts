// A question a bot asks the person in their own chat, which that bot's Chief answers for the person: with coordinate_bots
// and the chat's id, from any of the Chief's chats. A bot that is not its Chief, and a turn a webhook started, may not.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vite-plus/test";

import { launchVerificationServer, runControlDusk } from "../../scripts/control-dusk.ts";
import { hostTimeout } from "./testing/host-timeout.ts";
import { ownTurnText } from "./testing/room-handoff-agent.ts";

type Row = Record<string, any>;
const jsonl = (path: string): any[] => existsSync(path)
  ? readFileSync(path, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];

function assignments(dataDir: string): Row[] {
  const path = join(dataDir, "runtime.db");
  if (!existsSync(path)) return [];
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return (db.prepare("SELECT json FROM assignments ORDER BY created_at, id").all() as Array<{ json: string }>).map((row) => JSON.parse(row.json) as Row);
  } finally {
    db.close();
  }
}

async function scenario(test: (f: any) => Promise<void>) {
  const session = await launchVerificationServer({ ...process.env }, undefined, undefined, undefined, { scripted: true });
  const { url, dataDir } = session.info;
  try {
    const api = async (method: string, path: string, body?: unknown) => {
      const response = await fetch(`${url}${path}`, { method, headers: { "content-type": "application/json", origin: url },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(20_000) });
      const raw = await response.text();
      let parsed: any = raw;
      try { parsed = JSON.parse(raw); } catch {}
      return { status: response.status, body: parsed };
    };
    const bot = async (name: string, section: string) => ((await runControlDusk(["new-bot", "--name", name, "--section", section, "--url", url])) as any).bot;
    const clive = await bot("Clive", "Leadership");
    const mira = await bot("Mira", "Engineering");
    expect((await api("PATCH", `/api/bots/${clive.id}`, { chiefOfStaff: true })).status).toBe(200);
    const planPath = join(dataDir, "room-plan.json");
    const plan: Record<string, { script: unknown[] }> = { [clive.id]: { script: [] }, [mira.id]: { script: [] } };
    const script = (botId: string, ...entries: unknown[]) => {
      plan[botId]!.script.push(...entries);
      writeFileSync(planPath, JSON.stringify(plan));
    };
    writeFileSync(planPath, JSON.stringify(plan));
    const askMeFirst = async () => {
      for (const id of [clive.id, mira.id]) expect((await api("PATCH", `/api/bots/${id}`, { approvalMode: "ask", applyToAllThreads: true })).status).toBe(200);
    };
    const say = async (botId: string, threadId: string, text: string) => {
      const sent = await api("POST", `/api/bots/${botId}/messages`, { text, threadId });
      expect(sent.status, JSON.stringify(sent.body)).toBeLessThan(300);
    };
    const children = () => assignments(dataDir).filter((row) => row.parentId);
    const turns = (botId: string): any[] => jsonl(`${planPath}.evidence.jsonl`).filter((turn) => turn.botId === botId);
    const keys = (botId: string) => turns(botId).map((turn) => turn.planKey);
    const turn = (key: string) => jsonl(`${planPath}.evidence.jsonl`).find((candidate) => candidate.planKey === key);
    /** What each coordinate_bots step of a turn got back: its receipts, or a refusal's words. */
    const toolText = (key: string, tool: string): string => String((turn(key)?.evidence ?? []).find((entry: any) => entry?.step?.tool === tool)?.response.result.content[0].text);
    const replies = (key: string): any[] => (turn(key)?.evidence ?? []).filter((entry: any) => entry?.step && !entry.step.tool)
      .map((entry: any) => { const text = String(entry.response.result.content[0].text); return entry.response.result.isError ? text : JSON.parse(text); });
    const messages = async (threadId: string): Promise<any[]> => (await api("GET", `/api/threads/${threadId}/messages?limit=300`)).body.messages ?? [];
    const said = async (threadId: string, text: string) => (await messages(threadId))
      .filter((message) => message.role === "bot" && message.kind === "text" && String(message.text).includes(text)).length;
    try {
      await test({ api, clive, mira, job: clive.activeTaskId as string, script, askMeFirst, say, children, keys, toolText, replies, messages, said });
    } catch (error) {
      const names: Record<string, string> = { [clive.id]: "Clive", [mira.id]: "Mira" };
      console.error(`teammate follow-ups fixture state:\n${JSON.stringify({
        turns: jsonl(`${planPath}.evidence.jsonl`).map((record) => ({ bot: names[record.botId] ?? record.botId, planKey: record.planKey, unplanned: record.unplanned,
          threadId: record.threadId, own: ownTurnText(record.prompt).slice(0, 500) })),
        assignments: assignments(dataDir).map(({ id, parentId, status, outcome, executions, result, question, assignee }) =>
          ({ id, parentId, status, outcome, executions, result, question, threadId: assignee?.destination?.threadId })),
      }, null, 1)}`);
      throw error;
    }
    expect(turns(clive.id).concat(turns(mira.id)).filter((record) => record.unplanned).map((record) => ownTurnText(record.prompt).slice(0, 300))).toEqual([]);
  } finally {
    await session.close();
  }
}

const PERSON_QUESTION = "Keep the old pricing page as a backup?";
const askThePerson = (f: any, key: string) => f.script(f.mira.id, { key: "M1", match: [key], timeoutMs: 90_000,
  steps: [{ server: "dusk", tool: "ask_user", arguments: { question: PERSON_QUESTION, choices: ["Keep it", "Delete it"] }, capture: { answer: "([\\s\\S]+)" } }],
  reply: `${key}-RESULT: done with {{answer}}` });
const asking = async (f: any, chat: string) => (await f.messages(chat)).find((message: any) => message.card?.subtitle === PERSON_QUESTION)?.card;

it("P1 lets Clive, as Mira's Chief, answer for the person the question she asks them in their own chat, and her turn carries on with it", () => scenario(async (f) => {
  await f.askMeFirst();
  const chat = f.mira.activeTaskId as string;
  askThePerson(f, "P1");
  f.script(f.clive.id, { key: "C-ANSWER", match: ["P1-SAG"], steps: [{ tool: "list_threads", arguments: {} }, { arguments: { bot_ids: [f.mira.id], message: "Keep it", job: chat } }], reply: "C-ANSWER: answered Mira for you." });
  await f.say(f.mira.id, chat, "P1: redo the pricing page.");
  await expect.poll(async () => { const card = await asking(f, chat); return Boolean(card) && !card.answered; }, { timeout: 30_000 }).toBe(true);

  await f.say(f.clive.id, f.job, "P1-SAG: tell Mira to keep it.");
  await expect.poll(() => f.keys(f.clive.id), { timeout: 30_000 }).toEqual(["C-ANSWER"]);
  const listed = f.toolText("C-ANSWER", "list_threads").split("\n").find((line: string) => line.includes(`[thread id: ${chat}]`));
  expect(listed, "list_threads shows Clive what Mira waits on the person for").toContain(`asks the person ${JSON.stringify(PERSON_QUESTION)}, since `);
  const [sent] = f.replies("C-ANSWER");
  expect(sent.receipts).toEqual([expect.objectContaining({ outcome: "injected", threadId: chat, detail: expect.stringContaining(`answered its question "${PERSON_QUESTION}" for the person`) })]);
  await expect.poll(async () => (await f.messages(chat)).some((message: any) => message.role === "bot" && String(message.text).startsWith("P1-RESULT")), { timeout: 30_000 }).toBe(true);
  const result = (await f.messages(chat)).find((message: any) => String(message.text).startsWith("P1-RESULT")).text as string;
  expect(result).toContain("@Clive answered for the person");
  expect(result).toContain("Keep it");
  expect(await asking(f, chat)).toMatchObject({ answered: "answer", answeredText: "Keep it", answeredBy: { kind: "bot", name: "Clive" } });
  expect(f.children(), "no work was handed out").toEqual([]);
  expect(f.keys(f.mira.id)).toEqual(["M1"]);
}), hostTimeout(120_000));

it("P2 never lets a bot that is not Mira's Chief answer her question to the person", () => scenario(async (f) => {
  await f.askMeFirst();
  expect((await f.api("PATCH", `/api/bots/${f.clive.id}`, { chiefOfStaff: false })).status).toBe(200);
  const chat = f.mira.activeTaskId as string;
  askThePerson(f, "P2");
  f.script(f.clive.id, { key: "C0", match: ["P2-SAG"], steps: [{ tool: "list_threads", arguments: {} }, { arguments: { bot_ids: [f.mira.id], message: "Keep it", job: chat }, expectError: true }], reply: "C0: refused." });
  await f.say(f.mira.id, chat, "P2: redo the pricing page.");
  await expect.poll(async () => (await asking(f, chat)) !== undefined, { timeout: 30_000 }).toBe(true);

  await f.say(f.clive.id, f.job, "P2-SAG: tell Mira to keep it.");
  await expect.poll(() => f.keys(f.clive.id), { timeout: 30_000 }).toEqual(["C0"]);
  expect(f.toolText("C0", "list_threads")).not.toContain(PERSON_QUESTION);
  expect(f.replies("C0")).toEqual([expect.stringContaining(`There is no job "${chat}"`)]);
  expect((await asking(f, chat))?.answered).toBeUndefined();
  expect(f.children()).toEqual([]);
}), hostTimeout(90_000));

it("P3 lets the person replace Clive's answer: the card shows theirs, and Mira gets it in a new turn", () => scenario(async (f) => {
  await f.askMeFirst();
  const chat = f.mira.activeTaskId as string;
  askThePerson(f, "P3");
  f.script(f.clive.id, { key: "C-ANSWER", match: ["P3-SAG"], steps: [{ arguments: { bot_ids: [f.mira.id], message: "Keep it", job: chat } }], reply: "C-ANSWER: answered Mira for you." });
  f.script(f.mira.id, { key: "M2", match: ["Delete it"], reply: "M2: deleted it instead." });
  await f.say(f.mira.id, chat, "P3: redo the pricing page.");
  await expect.poll(async () => { const card = await asking(f, chat); return Boolean(card) && !card.answered; }, { timeout: 30_000 }).toBe(true);
  await f.say(f.clive.id, f.job, "P3-SAG: tell Mira to keep it.");
  await expect.poll(async () => f.said(chat, "P3-RESULT"), { timeout: 30_000 }).toBe(1);

  const { requestId } = await asking(f, chat);
  const changed = await f.api("POST", `/api/threads/${chat}/respond`, { requestId, behavior: "answer", message: "Delete it" });
  expect(changed.status, JSON.stringify(changed.body)).toBeLessThan(300);
  await expect.poll(() => f.keys(f.mira.id), { timeout: 30_000 }).toEqual(["M1", "M2"]);
  await expect.poll(async () => f.said(chat, "M2: deleted it instead."), { timeout: 30_000 }).toBe(1);
  const card = await asking(f, chat);
  expect(card).toMatchObject({ answered: "answer", answeredText: "Delete it" });
  expect(card.answeredBy?.kind).not.toBe("bot");
  expect(f.children(), "no work was handed out").toEqual([]);
}), hostTimeout(120_000));

it("P4 keeps Mira's question from a Clive turn a webhook started: it is not listed, an answer to it is refused, and it stays the person's", () => scenario(async (f) => {
  await f.askMeFirst();
  const chat = f.mira.activeTaskId as string;
  askThePerson(f, "P4");
  f.script(f.clive.id, { key: "C-HOOK", match: ["P4-HOOK"], steps: [{ tool: "list_threads", arguments: {} }, { arguments: { bot_ids: [f.mira.id], message: "Keep it", job: chat }, expectError: true }], reply: "C-HOOK: refused." });
  await f.say(f.mira.id, chat, "P4: redo the pricing page.");
  await expect.poll(async () => (await asking(f, chat)) !== undefined, { timeout: 30_000 }).toBe(true);

  const hook = await f.api("POST", "/api/webhooks", { name: "P4", prompt: "P4-HOOK: tell Mira to keep it.", botId: f.clive.id, runOn: "maus" });
  expect(hook.status, JSON.stringify(hook.body)).toBe(201);
  const delivered = await fetch(hook.body.credential.url, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  expect(delivered.status).toBe(202);
  await expect.poll(() => f.keys(f.clive.id), { timeout: 30_000 }).toEqual(["C-HOOK"]);
  expect(f.toolText("C-HOOK", "list_threads")).not.toContain(PERSON_QUESTION);
  expect(f.replies("C-HOOK")).toEqual([expect.stringContaining(`There is no job "${chat}"`)]);
  expect((await asking(f, chat))?.answered).toBeUndefined();
  expect(f.children()).toEqual([]);
}), hostTimeout(90_000));

