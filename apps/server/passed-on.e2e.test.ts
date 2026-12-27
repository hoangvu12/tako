import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { runControlTako } from "../../scripts/control-tako.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";

type Entry = { key: string; match: string[]; repeat?: boolean; [field: string]: unknown };
type Turn = { botId: string; threadId: string; planKey?: string; unplanned?: boolean; prompt?: { message?: { content?: string | Array<{ text?: string }> } }; approval?: { behavior: string } };
type Bot = { id: string; threadId: string };
type Row = { role: string; kind: string; text?: string; card?: { requestId?: string; tool?: string; answered?: string } };

let linked: LinkedServers;
let desktopD: LinkedServer;
let serverA: LinkedServer;
const plans = new Map<LinkedServer, Record<string, { script: Entry[] }>>();

const api = async (server: LinkedServer, method: string, path: string, body?: unknown): Promise<any> => {
  const res = await fetch(`${server.url}${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: res.status, ...(await res.json().catch(() => ({})) as object) };
};
const listed = async (server: LinkedServer, id: string) => ((await api(server, "GET", "/api/bots?messages=0")).bots as Array<Bot & { deviceOffline?: boolean }>).find((one) => one.id === id);
async function newBot(server: LinkedServer, name: string): Promise<Bot> {
  const { id } = (await runControlTako(["new-bot", "--name", name, "--url", server.url]) as { bot: { id: string } }).bot;
  return (await listed(server, id))!;
}
function script(server: LinkedServer, bot: Bot, ...entries: Entry[]): void {
  const plan = plans.get(server) ?? {};
  plans.set(server, plan);
  (plan[bot.id] ??= { script: [{ key: "else", match: [], repeat: true, reply: "Noted." }] }).script.unshift(...entries);
  writeFileSync(server.planPath, JSON.stringify(plan));
}
const turns = (server: LinkedServer): Turn[] => existsSync(`${server.planPath}.evidence.jsonl`)
  ? readFileSync(`${server.planPath}.evidence.jsonl`, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as Turn) : [];
const received = (turn: Turn): string => {
  const content = turn.prompt?.message?.content;
  return typeof content === "string" ? content : (content ?? []).map((part) => part.text ?? "").join("\n");
};
async function turnOf(server: LinkedServer, key: string): Promise<Turn> {
  await expect.poll(() => turns(server).some((turn) => turn.planKey === key), { timeout: 60_000 }).toBe(true);
  return turns(server).find((turn) => turn.planKey === key)!;
}
const settle = (server: LinkedServer, bot: Bot, threadId = bot.threadId) => runControlTako(["wait", "--bot", bot.id, "--task", threadId, "--timeout", "60", "--url", server.url]);
async function say(bot: Bot, text: string): Promise<void> {
  await settle(desktopD, bot);
  await runControlTako(["send", "--bot", bot.id, "--task", bot.threadId, "--text", text, "--url", desktopD.url]);
}
const rows = async (server: LinkedServer, threadId: string) => (await api(server, "GET", `/api/threads/${threadId}/messages?limit=200`)).messages as Row[];
const start = (title: string, message: string, more = {}) => ({ tool: "start_thread", arguments: { title, message, ...more } });

beforeAll(async () => {
  linked = await launchLinkedServers(["desktop-d", "server-a"], { scripted: true });
  [desktopD, serverA] = linked.servers as [LinkedServer, LinkedServer];
}, 180_000);

afterAll(async () => { await linked?.close(); }, 60_000);

describe("work a bot hands on brings the person's own words", () => {
  it.each(["desktop-d", "server-a"])("to a thread on %s, to the thread that one opens, and a correction to a follow-up", async (device) => {
    const bot = await newBot(desktopD, `Builder ${device}`), there = device === "desktop-d" ? desktopD : serverA;
    const key = (name: string) => `${device}-${name}`;
    const worker: Entry[] = [
      { key: key("form"), match: ["Rework the login form."], steps: [start("Tests", "Write the form's tests.")], reply: "Form done." },
      { key: key("tests"), match: ["Write the form's tests."], reply: "Tests done." },
      { key: key("button"), match: ["Change the button too."], reply: "Button done." },
    ];
    script(there, bot, ...worker);
    script(desktopD, bot,
      { key: key("hello"), match: ["What time is it in Oslo?"], reply: "Nine." },
      { key: key("go"), match: ["Fix the login page"], steps: [start("Login form", "Rework the login form.", there === serverA ? { device } : {})], reply: "On it." });

    await say(bot, "What time is it in Oslo?");
    await say(bot, "Fix the login page,\nbut don't touch the colours");
    const form = await turnOf(there, key("form"));
    expect(received(form)).toMatch(/> What time is it in Oslo\?\n\n> Fix the login page,\n> but don't touch the colours\n\n[\s\S]*Rework the login form\.$/);
    expect(received(await turnOf(there, key("tests")))).toContain("> Fix the login page,\n> but don't touch the colours\n\n");
    expect((await rows(there, form.threadId))[0]!.text).not.toContain("colours");
    await settle(there, bot, form.threadId);

    script(desktopD, bot, { key: key("fix"), match: ["Actually, make the button green"], steps: [{ tool: "message_thread", arguments: { thread_id: form.threadId, message: "Change the button too." } }], reply: "Passed on." });
    await say(bot, "Actually, make the button green");
    const button = received(await turnOf(there, key("button")));
    expect(button).toMatch(/> Actually, make the button green\n\n[\s\S]*Change the button too\./);
    expect(button.slice(button.lastIndexOf("[From your person"))).not.toContain("> Fix the login page");
  }, 240_000);

  it.each(["desktop-d", "server-a"])("to a teammate on %s", async (device) => {
    const lead = await newBot(desktopD, `Lead ${device}`), there = device === "desktop-d" ? desktopD : serverA;
    const mate = await newBot(there, `Mate ${device}`);
    await expect.poll(async () => { const row = await listed(desktopD, mate.id); return Boolean(row) && row!.deviceOffline !== true; }, { timeout: 60_000 }).toBe(true);
    script(there, mate, { key: `mate-${device}`, match: ["Rework the sign-up form."], reply: "Done." });
    script(desktopD, lead, { key: `lead-${device}`, match: ["Fix the sign-up page"], steps: [{ arguments: { title: "Work", bot_ids: [mate.id], message: "Rework the sign-up form." } }], reply: "Handed on." });
    await say(lead, "Fix the sign-up page, but don't touch the colours");
    const text = received(await turnOf(there, `mate-${device}`));
    expect(text).toMatch(/> Fix the sign-up page, but don't touch the colours\n\nBrief from @Lead [\w-]+:\nRework the sign-up form\.$/);
    expect(text.match(/don't touch the colours/g)).toHaveLength(1);
  }, 180_000);

  it("but only those of the job at hand, also when words are added to one of two open jobs", async () => {
    const lead = await newBot(desktopD, "Chief one"), mate = await newBot(desktopD, "Shared mate");
    const mayEnd = `${desktopD.planPath}.shared-may-end`;
    const work = (name: string, brief: string): Entry[] => [
      { key: `shared-${name}`, match: [brief], steps: [start(`Part ${name}`, `Work on ${name}.`)], reply: "Started." },
      { key: `part-${name}`, match: [`Work on ${name}.`], gateFile: mayEnd, reply: "Done." }];
    const hands = (key: string, said: string, title: string, message: string): Entry =>
      ({ key, match: [said], steps: [{ arguments: { title, bot_ids: [mate.id], message } }], reply: "Handed on." });
    script(desktopD, mate, ...work("form", "Rework the form."), ...work("trip", "Plan the trip."), ...work("buttons", "Do the buttons too."),
      { key: "shared-rest", match: ["#Part trip"], steps: [start("Rest", "Finish the trip.")], reply: "One more part." }, { key: "part-rest", match: ["Finish the trip."], reply: "Done." });
    script(desktopD, lead, hands("lead-form", "Keep the colours", "Form", "Rework the form."), hands("lead-trip", "Take the train", "Trip", "Plan the trip."),
      { key: "lead-more", match: ["Round buttons"], steps: [{ tool: "list_threads", arguments: {}, capture: { form: "job (\\S+): \"Form\"" } }, { arguments: { job: "{{form}}", message: "Do the buttons too." } }], reply: "Passed on." });

    for (const [said, handled] of [["Keep the colours", "shared-form"], ["Take the train", "shared-trip"], ["Round buttons", "shared-buttons"]] as const) {
      await runControlTako(["send", "--bot", lead.id, "--task", lead.threadId, "--text", said, "--url", desktopD.url]);
      await turnOf(desktopD, handled);
    }
    writeFileSync(mayEnd, "");
    const form = received(await turnOf(desktopD, "part-form")), buttons = received(await turnOf(desktopD, "part-buttons")), rest = received(await turnOf(desktopD, "part-rest"));
    expect(form).toContain("> Keep the colours");
    expect(form).not.toContain("Take the train");
    expect(buttons).toContain("> Round buttons");
    expect(rest).toContain("> Take the train");
    expect(rest).not.toContain("Round buttons");
  }, 180_000);

  it("and a quoted yes approves nothing in the thread that reads it", async () => {
    const bot = await newBot(desktopD, "Cleaner");
    expect((await api(desktopD, "PATCH", "/api/config", { permissions: { mode: "supervised" } })).status).toBe(200);
    script(desktopD, bot,
      { key: "clean", match: ["yes, delete it"], steps: [start("Clean up", "Remove the old export.")], reply: "Started." },
      { key: "remove", match: ["Remove the old export."], approve: { tool_name: "Bash", input: { command: "rm -rf old-export" } }, reply: "Removed.", replyIfDenied: "Not removed." });
    await say(bot, "yes, delete it");
    const startCard = async () => (await rows(desktopD, bot.threadId)).find((row) => row.card?.requestId && !row.card.answered)?.card;
    await expect.poll(startCard, { timeout: 60_000 }).toBeDefined();
    await api(desktopD, "POST", `/api/threads/${bot.threadId}/respond`, { requestId: (await startCard())!.requestId, behavior: "allow" });
    const thread = async () => ((await api(desktopD, "GET", "/api/bots?messages=0")).bots as Array<{ id: string; tasks: Array<{ threadId: string; title: string }> }>).find((one) => one.id === bot.id)!.tasks.find((task) => task.title === "Clean up")?.threadId;
    await expect.poll(thread, { timeout: 60_000 }).toBeDefined();
    const threadId = (await thread())!;
    const card = async () => (await rows(desktopD, threadId)).find((row) => row.card?.tool === "Bash")?.card;
    await expect.poll(card, { timeout: 60_000 }).toBeDefined();
    await new Promise((resolve) => setTimeout(resolve, 3_000));
    expect((await card())!.answered).toBeUndefined();

    await api(desktopD, "POST", `/api/threads/${threadId}/respond`, { requestId: (await card())!.requestId, behavior: "deny" });
    const turn = await turnOf(desktopD, "remove");
    expect(received(turn)).toContain("> yes, delete it");
    expect(turn.approval?.behavior).toBe("deny");
  }, 180_000);
});
