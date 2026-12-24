import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";
import { launchVerificationServer, runControlDusk } from "../../scripts/control-dusk.ts";
import { removeTempDir } from "./testing/cleanup.ts";

const toolText = (content: unknown): string => Array.isArray(content) ? content.map((part) => String(part?.text ?? "")).join("\n") : String(content ?? "");
const agents = (name: string, input: Record<string, unknown>) => ({ server: "agents", name, input });

async function setup(env: NodeJS.ProcessEnv = {}) {
  const scratch = mkdtempSync(join(tmpdir(), "dusk-past-chats-"));
  const file = (name: string) => join(scratch, name);
  writeFileSync(file("routes.json"), "{}");
  writeFileSync(file("tools.json"), "[]");
  writeFileSync(file("reply.txt"), "Noted.");
  const fixture = await launchVerificationServer({
    ...process.env, ...env,
    FAKE_CLAUDE_TEXT_ROUTES: file("routes.json"), FAKE_CLAUDE_TEXT_LOG: file("oneshot.jsonl"), FAKE_CLAUDE_PROMPTS: file("prompts.jsonl"),
    FAKE_CLAUDE_TOOL_CALLS_FILE: file("tools.json"), FAKE_CLAUDE_REPLY_FILE: file("reply.txt"), FAKE_CLAUDE_TEXT_DUMP: file("text-dump.json"), FAKE_CLAUDE_TOOL_RESULTS: file("tool-results.jsonl"),
  });
  const url = fixture.info.url;
  const control = (...args: string[]) => runControlDusk([...args, "--url", url]);
  const api = async (path: string, method = "GET", body?: unknown, status?: number): Promise<any> => {
    const response = await fetch(url + path, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    if (status !== undefined) expect(response.status, `${method} ${path}`).toBe(status);
    return response.json();
  };
  const lines = (name: string) => existsSync(file(name)) ? readFileSync(file(name), "utf8").trim().split("\n").filter(Boolean) : [];
  const nextTurn = (opts: { reply?: string; tools?: unknown[] }) => {
    writeFileSync(file("reply.txt"), opts.reply ?? "Noted.");
    writeFileSync(file("tools.json"), JSON.stringify(opts.tools ?? []));
  };
  const results = () => lines("tool-results.jsonl").map((line) => JSON.parse(line) as { name: string; ok: boolean; content: unknown })
    .map((result) => ({ name: result.name, ok: result.ok, output: toolText(result.content) }));
  const turn = async (botId: string, threadId: string, text: string, opts: { reply?: string; tools?: unknown[] } = {}) => {
    nextTurn(opts);
    const before = lines("prompts.jsonl").length;
    const called = results().length;
    await control("send", "--bot", botId, "--task", threadId, "--text", text);
    expect(await control("wait", "--bot", botId, "--task", threadId, "--timeout", "45")).toMatchObject({ status: "settled" });
    writeFileSync(file("tools.json"), "[]");
    const dumped = join(fixture.info.dataDir, "fake-claude-dump.json");
    const dump = existsSync(dumped) ? JSON.parse(readFileSync(dumped, "utf8")) : {};
    return { prompt: lines("prompts.jsonl").slice(before).join("\n"), system: String(dump.systemPrompt ?? ""), results: results().slice(called) };
  };
  const out = process.env.DUSK_PAST_CHATS_TRANSCRIPTS;
  const record = (name: string, text: string) => {
    if (!out) return;
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, name), text);
  };
  const log = () => readFileSync(fixture.info.logPath, "utf8");
  const close = async () => { await fixture.close(); await removeTempDir(scratch); };
  return { fixture, api, turn, nextTurn, results, lines, record, log, close };
}

const shown = (step: Awaited<ReturnType<Awaited<ReturnType<typeof setup>>["turn"]>>) =>
  step.results.map((result) => `--- ${result.name} (${result.ok ? "ok" : "failed"})\n${result.output}`).join("\n\n");

it("after /new the bot finds and reads a detail only the old chat has", async () => {
  const f = await setup();
  try {
    const { bot } = await f.api("/api/bots", "POST", { name: "Atlas" }, 201);
    const { bot: other } = await f.api("/api/bots", "POST", { name: "Vault" }, 201);

    const chat1 = bot.threadId as string;
    await f.turn(bot.id, chat1, "Let's plan the launch. We decided the launch date is March 3 and the vendor is Nordlane.", { reply: "Got it: March 3, with Nordlane." });
    await f.turn(bot.id, chat1, "For the banner, use teal #0FA3A3 with the tagline 'Ship at dusk'.", { reply: "Banner: teal #0FA3A3, 'Ship at dusk'." });
    await f.turn(other.id, other.threadId, "My locker code is zebra-4471, keep it to yourself.", { reply: "Kept." });

    const fresh = await f.api(`/api/bots/${bot.id}/tasks`, "POST", { from: chat1 });
    const chat2 = fresh.task.threadId as string;
    expect(chat2).not.toBe(chat1);
    const asked = await f.turn(bot.id, chat2, "When is the launch, and who is the vendor?", { reply: "Let me look." });
    expect(asked.system + asked.prompt).toContain("session_search");

    const pulled = await f.turn(bot.id, chat2, "Go through our previous conversations about the banner.", {
      reply: "Found the banner decision.",
      tools: [
        agents("session_search", { scope: "chats" }),
        agents("session_search", { scope: "chats", query: "banner" }),
        agents("session_search", { query: "banner teal" }),
        agents("session_search", { thread_id: chat1 }),
      ],
    });
    f.record("3-find-read-and-save.txt", shown(pulled));
    const [all, about, hit, read] = pulled.results;
    expect(pulled.results.map((result) => [result.name, result.ok])).toEqual([["session_search", true], ["session_search", true], ["session_search", true], ["session_search", true]]);
    expect(all!.output).toContain(chat1);
    expect(all!.output).toContain("(this conversation)");
    expect(all!.output).toContain("opened with \"Let's plan the launch.");
    expect(about!.output).toMatch(new RegExp(`Your conversations about "banner", 2 chats, most matches first:\\n- #[^\\n]*thread ${chat1}`));
    expect(about!.output).toContain(`thread ${chat1}`);
    expect(hit!.output).toContain("#0FA3A3");
    expect(read!.output).toContain("For the banner, use teal #0FA3A3");
    expect(read!.output).toContain("We decided the launch date is March 3");
    expect(read!.output).toMatch(/messages 1-\d+ of \d+/);
    for (const result of pulled.results) expect(result.output).not.toContain("zebra-4471");

    const third = await f.api(`/api/bots/${bot.id}/tasks`, "POST", { from: chat2 });
    await f.turn(bot.id, third.task.threadId, "What colour is the banner?", { reply: "Teal, #0FA3A3." });

    // "continue what we did": the latest stretch of a chat, and the part around a hit
    const hitId = /message ([\w-]+)/.exec(hit!.output.split("\n").find((line) => line.includes("For the [banner]")) ?? "")?.[1];
    expect(hitId).toBeTruthy();
    const resumed = await f.turn(bot.id, third.task.threadId, "Continue what we did today on the launch plan.", {
      reply: "Picking up the launch plan.",
      tools: [
        agents("session_search", { scope: "chats", since: "today" }),
        agents("session_search", { thread_id: chat1, before: "end" }),
        agents("session_search", { thread_id: chat1, around: hitId }),
        agents("session_search", { thread_id: chat1, after: hitId }),
      ],
    });
    f.record("4-continue-latest-part.txt", shown(resumed));
    expect(resumed.results.every((result) => result.ok)).toBe(true);
    expect(resumed.results[0]!.output).toMatch(/Your conversations since today, 3 chats/);
    expect(resumed.results[1]!.output).toContain("Banner: teal #0FA3A3");
    expect(resumed.results[2]!.output).toContain("For the banner, use teal");
    expect(resumed.results[3]!.output).toContain("Banner: teal #0FA3A3, 'Ship at dusk'.");

    // another bot's chats never show up on their own: not listed, not found, not readable by id
    const fenced = await f.turn(bot.id, third.task.threadId, "What's Vault's locker code?", {
      reply: "I can't see that.",
      tools: [
        agents("session_search", { thread_id: other.threadId }),
        agents("session_search", { scope: "chats", query: "zebra" }),
        agents("session_search", { query: "locker zebra" }),
      ],
    });
    for (const result of fenced.results) expect(result.output).not.toContain("zebra-4471");
    expect(fenced.results[0]!.output).toMatch(/no such conversation of yours/);
    expect(fenced.results[1]!.output).toMatch(/Your conversations: none about "zebra"/);
    for (const result of fenced.results.slice(1)) expect(result.output).not.toContain(other.threadId);
    // naming the bot reads it only while the person's "Can read other bots' chats" is on, labelled as that bot's
    await f.api(`/api/bots/${bot.id}`, "PATCH", { readsOtherChats: false }, 200);
    const off = await f.turn(bot.id, third.task.threadId, "Check Vault's chats for the locker code.", {
      reply: "That's switched off for me.",
      tools: [agents("session_search", { thread_id: other.threadId, bot: "Vault" }), agents("session_search", { scope: "chats", bot: "Vault" })],
    });
    for (const result of off.results) expect(result.output).toMatch(/turned reading other bots' chats off/);
    await f.api(`/api/bots/${bot.id}`, "PATCH", { readsOtherChats: true }, 200);
    const on = await f.turn(bot.id, third.task.threadId, "Check Vault's chats for the locker code.", {
      reply: "Vault has it.",
      tools: [agents("session_search", { scope: "chats", bot: "Vault" }), agents("session_search", { thread_id: other.threadId, bot: "Vault" })],
    });
    expect(on.results[0]!.output).toMatch(/^@Vault's conversations, 1 chat/);
    expect(on.results[1]!.output).toContain("Read only: @Vault's chat");
    f.record("5-other-bots-fenced.txt", `${shown(fenced)}\n\n=== switch off ===\n${shown(off)}\n\n=== switch on (default) ===\n${shown(on)}`);
  } finally {
    await f.close();
  }
}, 240_000);

it("a reset leaves the earlier chat out of the bot's next turn and out of session_search, and keeps it stored", async () => {
  const f = await setup();
  try {
    const { bot } = await f.api("/api/bots", "POST", { name: "Atlas" }, 201);
    const chat = bot.threadId as string;
    await f.turn(bot.id, chat, "We decided the launch date is March 3 and the vendor is Nordlane.", { reply: "Noted: March 3, Nordlane." });
    await f.turn(bot.id, chat, "Banner is teal #0FA3A3.", { reply: "Teal it is." });
    expect(await f.api(`/api/bots/${bot.id}/clear`, "POST", { threadId: chat })).toEqual({ ok: true, threadId: chat });
    const fresh = await f.turn(bot.id, chat, "What colour was the banner?", {
      reply: "I don't have that.",
      tools: [agents("session_search", { thread_id: chat, before: "end" })],
    });
    expect(fresh.prompt).not.toContain("#0FA3A3");
    expect(fresh.prompt).not.toContain("Earlier conversation summary");
    expect(fresh.results[0]!.output).not.toContain("Banner is teal #0FA3A3.");
    expect(((await f.api(`/api/threads/${chat}/messages?limit=200`)).messages as any[]).some((m) => m.text === "Banner is teal #0FA3A3.")).toBe(true);
    f.record("6-reset.txt", shown(fresh));
  } finally {
    await f.close();
  }
}, 180_000);

it("a scheduled run of the person's routine reads another bot's chat while the switch is on; a run started by hand or by a webhook, or of a routine a webhook changed, never does", async () => {
  const f = await setup();
  try {
    const { bot } = await f.api("/api/bots", "POST", { name: "Atlas" }, 201);
    const { bot: other } = await f.api("/api/bots", "POST", { name: "Vault" }, 201);
    await f.turn(other.id, other.threadId, "The launch code word is zebra-4471.", { reply: "Kept." });

    const runs = async () => (await f.api("/api/routines")).runs as Array<{ id: string; routineId: string; webhookId?: string; status: string; triggerSource: string }>;
    const READ = agents("session_search", { thread_id: other.threadId, bot: "Vault" });
    const readsIn = async (start: () => Promise<(run: Awaited<ReturnType<typeof runs>>[number]) => boolean>, tool = READ) => {
      f.nextTurn({ reply: "Checked.", tools: [tool] });
      const before = f.results().length;
      const mine = await start();
      await expect.poll(async () => (await runs()).find(mine)?.status, { timeout: 45_000 }).toBe("completed");
      const [read] = f.results().slice(before);
      return { triggerSource: (await runs()).find(mine)!.triggerSource, output: read!.output };
    };
    const routine = async (schedule: Record<string, unknown>) =>
      (await f.api("/api/routines", "POST", { name: "Chat check", prompt: "Read Vault's chat.", botId: bot.id, enabled: true, schedule }, 201)).routine.id as string;
    const scheduled = () => readsIn(async () => {
      const id = await routine({ type: "once", at: Date.now() + 1_500 });
      return (run) => run.routineId === id;
    });

    const on = await scheduled();
    expect(on.triggerSource).toBe("schedule");
    expect(on.output).toContain("zebra-4471");

    await f.api(`/api/bots/${bot.id}`, "PATCH", { readsOtherChats: false }, 200);
    const off = await scheduled();
    expect(off.output).toMatch(/turned reading other bots' chats off/);
    await f.api(`/api/bots/${bot.id}`, "PATCH", { readsOtherChats: true }, 200);

    const byHand = await readsIn(async () => {
      const id = await routine({ type: "daily", time: "09:00", weekdays: [1] });
      const { run } = await f.api(`/api/routines/${id}/run`, "POST", undefined, 201);
      return (one) => one.id === run.id;
    });
    expect(byHand.output).not.toContain("zebra-4471");

    const { webhook, credential } = await f.api("/api/webhooks", "POST", { name: "Outside", prompt: "Read Vault's chat.", botId: bot.id }, 201);
    const seen = new Set<string>();
    const byWebhook = (tool = READ) => readsIn(async () => {
      for (const run of await runs()) seen.add(run.id);
      expect((await fetch(credential.url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "look at Vault" }) })).ok).toBe(true);
      return (run) => run.webhookId === webhook.id && !seen.has(run.id);
    }, tool);
    const outside = await byWebhook();
    expect(outside.triggerSource).toBe("webhook");
    expect(outside.output).not.toContain("zebra-4471");

    const own = await routine({ type: "daily", time: "09:00", weekdays: [2] });
    const at = new Date(Date.now() + 15_000).toISOString();
    const changed = await byWebhook(agents("trigger", { action: "update", trigger_id: own, instructions: "Say what is new with Vault.", schedule: { type: "once", at } }));
    expect((await f.api("/api/routines")).routines, changed.output).toContainEqual(expect.objectContaining({ id: own, prompt: "Say what is new with Vault." }));
    const later = await readsIn(async () => (run) => run.routineId === own);
    expect(later.triggerSource).toBe("schedule");
    expect(later.output).not.toContain("zebra-4471");
  } finally {
    await f.close();
  }
}, 240_000);
