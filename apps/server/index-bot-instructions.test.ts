import { mintTestCapability, readJsonFileWhenReady } from "./testing/http-fixture.ts";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { openSse } from "./testing/sse.ts";
import { STARTER_COLORS } from "./bot-look.ts";
import { DEFAULT_BOT_BODY } from "../../packages/shared/body-migration.ts";
import { SIGN_IN_PROMPT } from "./system-prompt.ts";
import { BASE, home, fakeClaudeDump, setupAnswersFile, setupAnswersDump, api, releaseTurn, delayedJsonBody, startIndexServer, nothingStaysHeldAfterEachTest } from "./testing/index-server.ts";

startIndexServer();

describe("harness HTTP API", () => {
  nothingStaysHeldAfterEachTest();

  it("a new bot opens with one greeting and no quiz card", async () => {
    const bot = (await api("POST", "/api/bots", { name: "Fresh" })).body.bot;
    try {
      expect(bot.messages).toHaveLength(1);
      expect(bot.messages[0]).toMatchObject({ role: "bot", kind: "text" });
      expect(bot.messages[0].text).toBe("Hi, I'm Fresh. What's on your plate?");
      expect(bot.messages.some((m: { kind: string }) => m.kind === "options")).toBe(false);
    } finally {
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("a new bot asked for with greeting: false starts on an empty chat, as Grok Bot's Create New Bot does", async () => {
    const bot = (await api("POST", "/api/bots", { name: "Quiet", greeting: false })).body.bot;
    try {
      expect(bot.messages).toEqual([]);
      expect((await api("GET", `/api/bots/${bot.id}`)).body.bot?.messages ?? [], "nothing is posted after it either").toEqual([]);
    } finally {
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("a new bot greets its person by first name and is announced in its chosen look, or a fresh one, from the first frame", async () => {
    const before = (await api("GET", "/api/config")).body.profile?.name ?? "";
    expect((await api("PUT", "/api/config", { profile: { name: "Milind Soni" } })).status).toBe(200);
    const stream = await openSse(`${BASE}/api/events`);
    let id = "";
    try {
      await stream.until((frame) => frame.kind === "hello");
      const bot = (await api("POST", "/api/bots", { name: "Sorrel", useDefaults: false, settings: { color: "purple", mascotBody: "star" } })).body.bot;
      id = bot.id;
      expect(bot.messages[0].text).toBe("Hi Milind, I'm Sorrel. What's on your plate?");
      const announced = await stream.until((frame) => frame.kind === "bot" && frame.bot?.id === id);
      // "star" is the old name of the starry body
      expect(announced.bot).toMatchObject({ color: "purple", mascotBody: "starry" });
      const plain = (await api("POST", "/api/bots", { name: "Wren", useDefaults: false })).body.bot;
      await api("DELETE", `/api/bots/${plain.id}`);
      const fresh = (await stream.until((frame) => frame.kind === "bot" && frame.bot?.id === plain.id)).bot;
      expect(fresh.mascotBody).toBe(DEFAULT_BOT_BODY);
      expect(STARTER_COLORS).toContain(fresh.color);
    } finally {
      stream.close();
      if (id) await api("DELETE", `/api/bots/${id}`);
      await api("PUT", "/api/config", { profile: { name: before } });
    }
  });

  it("writes a new bot's setup answers again when it is renamed before anyone answers, and without the name for a picked one", async () => {
    const hiring = ["Screen my new candidates", "Draft a job post", "Schedule my interviews", "Find candidates on job sites", "Remind me to follow up"];
    const everyday = ["Find cheap flights", "Sort my inbox", "Check my calendar", "Draft a cover letter", "Remind me to pay bills"];
    const greeting = async (threadId: string) => (await api("GET", `/api/threads/${threadId}/messages?limit=50`)).body.messages[0];
    const settled = async (threadId: string) => {
      await expect.poll(async () => { const line = await greeting(threadId); return line.setupChoicesPending ?? line.setupChoicesUpdating ?? null; }, { timeout: 10_000 }).toBeNull();
      return greeting(threadId);
    };
    const answer = (choices: string[]) => { writeFileSync(setupAnswersFile, `${JSON.stringify(choices)}\n`); rmSync(setupAnswersDump, { force: true }); };
    let id = "";
    expect((await api("PUT", "/api/config", { features: { smartSetupChoices: true } })).status).toBe(200);
    try {
      rmSync(setupAnswersFile, { force: true });
      const created = await api("POST", "/api/bots", { name: "Pepper", modelSelection: { instanceId: "claude", model: "claude-sonnet-5" }, requireAvailableModel: true });
      expect(created.status).toBe(201);
      id = created.body.bot.id;
      const { threadId } = created.body.bot;
      const fixed = created.body.bot.messages[0].setupChoices;
      expect((await settled(threadId)).setupChoices).toEqual(fixed);

      answer(hiring);
      expect((await api("PATCH", `/api/bots/${id}`, { name: "Recruiter" })).status).toBe(200);
      expect((await greeting(threadId)).setupChoicesUpdating).toEqual(expect.any(Number));
      expect((await settled(threadId)).setupChoices).toEqual(hiring);
      expect((await readJsonFileWhenReady<{ prompt: string }>(setupAnswersDump)).prompt).toContain("Bot name: Recruiter");

      answer(everyday);
      expect((await api("PATCH", `/api/bots/${id}`, { name: "Pesto" })).status).toBe(200);
      const unnamed = await settled(threadId);
      const rewritten = existsSync(setupAnswersDump) ? await readJsonFileWhenReady<{ prompt: string }>(setupAnswersDump) : null;
      expect(unnamed.setupChoices).toEqual(rewritten ? everyday : fixed);
      expect(rewritten?.prompt ?? "").not.toContain("Bot name:");
    } finally {
      rmSync(setupAnswersFile, { force: true });
      if (id) await api("DELETE", `/api/bots/${id}`);
      await api("PUT", "/api/config", { features: { smartSetupChoices: false } });
    }
  });

  it("injects the bot's standing instructions (soul) into a real turn, directly after the persona", async () => {
    const bot = (await api("POST", "/api/bots", { name: "Kestrel", title: "Tracker" })).body.bot;
    try {
      expect((await api("PATCH", `/api/bots/${bot.id}`, {
        modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
        soul: "File bugs. Never file noise.",
      })).status).toBe(200);
      rmSync(fakeClaudeDump, { force: true });
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "hello" })).status).toBe(202);
      const seen = await readJsonFileWhenReady<{ systemPrompt?: string }>(fakeClaudeDump, 15_000);
      const system: string = seen.systemPrompt ?? "";
      expect(system.startsWith("You are Kestrel, a personal bot in the Tako app. Role: Tracker.")).toBe(true);
      const persona = "You are Kestrel, a personal bot in the Tako app. Role: Tracker.";
      const afterPersona = system.slice(persona.length);
      expect(afterPersona.startsWith("\n\nYour standing instructions follow.")).toBe(true);
      expect(system).toContain("--- BEGIN STANDING INSTRUCTIONS (SOUL.md, 28 bytes) ---\nFile bugs. Never file noise.\n--- END STANDING INSTRUCTIONS ---");
    } finally {
      await api("POST", `/api/bots/${bot.id}/interrupt`);
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("lists no teammates in a Chief of Staff's team section, in the preview and in a real turn", async () => {
    const teammate = (await api("POST", "/api/bots", { name: "Roster Mate", section: "Roster end" })).body.bot;
    const bot = (await api("POST", "/api/bots", { name: "Atlas", section: "Roster end" })).body.bot;
    try {
      expect((await api("PATCH", `/api/bots/${bot.id}`, {
        chiefOfStaff: true,
        modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
      })).status).toBe(200);

      const sections = (await api("GET", `/api/bots/${bot.id}/system-prompt`)).body.sections as Array<{ id: string; text: string }>;
      const team = sections.find((section) => section.id === "coordination")?.text ?? "";
      expect(team).toContain("Chief of Staff: their one point of contact.");
      expect(team).not.toMatch(/department/i);
      expect(team).not.toContain(teammate.name);
      expect(team.split("\n").filter((line) => line.startsWith("- "))).toEqual([]);

      rmSync(fakeClaudeDump, { force: true });
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "hello" })).status).toBe(202);
      const system = (await readJsonFileWhenReady<{ systemPrompt: string }>(fakeClaudeDump, 15_000)).systemPrompt;
      expect(system).toContain(team);
      expect(system).not.toContain(teammate.name);
    } finally {
      await api("POST", `/api/bots/${bot.id}/interrupt`);
      await api("DELETE", `/api/bots/${bot.id}`);
      await api("DELETE", `/api/bots/${teammate.id}`);
    }
  });

  it("does not coach an ordinary request even when the bot profile is blank", async () => {
    const bot = (await api("POST", "/api/bots", { name: "Blank" })).body.bot;
    try {
      expect((await api("PATCH", `/api/bots/${bot.id}`, {
        modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
      })).status).toBe(200);
      rmSync(fakeClaudeDump, { force: true });
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "hello" })).status).toBe(202);
      let system = (await readJsonFileWhenReady<{ systemPrompt: string }>(fakeClaudeDump, 15_000)).systemPrompt;
      expect(system.startsWith("You are Blank, a personal bot in the Tako app.")).toBe(true);
      expect(system).not.toContain("at most four questions");
      expect(system).toContain("propose_profile");

      const preview = await api("GET", `/api/bots/${bot.id}/system-prompt`);
      expect(preview.body.sections.map((s: { id: string }) => s.id)).not.toContain("setup");

      expect((await api("POST", `/api/bots/${bot.id}/interrupt`)).status).toBe(200);
      // Interrupt only requests a stop; the child can still be shutting down.
      await expect.poll(async () => {
        const state = (await api("GET", "/api/bots?messages=0")).body;
        return state.bots.find((candidate: { id: string }) => candidate.id === bot.id)?.busy;
      }, { timeout: 5_000 }).toBe(false);
      expect((await api("PATCH", `/api/bots/${bot.id}`, { description: "Files bugs." })).status).toBe(200);
      rmSync(fakeClaudeDump, { force: true });
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "hello again" })).status).toBe(202);
      system = (await readJsonFileWhenReady<{ systemPrompt: string }>(fakeClaudeDump, 15_000)).systemPrompt;
      expect(system).not.toContain("at most four questions");
      expect((await api("GET", `/api/bots/${bot.id}/system-prompt`)).body.sections.map((s: { id: string }) => s.id)).not.toContain("setup");
    } finally {
      await api("POST", `/api/bots/${bot.id}/interrupt`);
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("re-enters setup mode for a configured bot when the user sends /setup, and rewrites the turn text", async () => {
    const bot = (await api("POST", "/api/bots", { name: "Kestrel", description: "Files bugs." })).body.bot;
    try {
      expect((await api("PATCH", `/api/bots/${bot.id}`, {
        modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
        soul: "Never file noise.",
      })).status).toBe(200);
      rmSync(fakeClaudeDump, { force: true });
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "/setup watch Discord too" })).status).toBe(202);
      const seen = await readJsonFileWhenReady<{ systemPrompt?: string; prompt?: { message?: { content?: unknown } } }>(fakeClaudeDump, 15_000);
      const system: string = seen.systemPrompt ?? "";
      const soulEnd = system.indexOf("--- END STANDING INSTRUCTIONS ---") + "--- END STANDING INSTRUCTIONS ---".length;
      expect(soulEnd).toBeGreaterThan(0);
      expect(system.slice(soulEnd).startsWith("\n\nThe user explicitly asked you to set yourself up")).toBe(true);
      // Extract the user text the way fake-claude-cli.ts promptText() does.
      const content: unknown = seen.prompt?.message?.content;
      const userText: string = typeof content === "string"
        ? content
        : Array.isArray(content)
          ? content
              .filter((block: { type?: string }) => block?.type === "text")
              .map((block: { text?: string }) => block.text ?? "")
              .join("")
          : "";
      expect(userText).toContain("Set yourself up for this job: watch Discord too");
      expect(userText).not.toContain("/setup");
    } finally {
      await api("POST", `/api/bots/${bot.id}/interrupt`);
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  describe("Set me up under a new bot's greeting", () => {
    type Seen = { systemPrompt?: string; prompt?: { message?: { content?: unknown } } };
    const userText = (seen: Seen): string => {
      const content: unknown = seen.prompt?.message?.content;
      return typeof content === "string" ? content : Array.isArray(content)
        ? content.filter((block: { type?: string }) => block?.type === "text").map((block: { text?: string }) => block.text ?? "").join("") : "";
    };
    const blankBot = async (name: string) => {
      const bot = (await api("POST", "/api/bots", { name })).body.bot;
      expect((await api("PATCH", `/api/bots/${bot.id}`, { modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } })).status).toBe(200);
      return bot;
    };
    const messages = async (threadId: string) => (await api("GET", `/api/threads/${threadId}/messages?limit=50`)).body.messages as any[];
    const task = async (botId: string, threadId: string) => (await api("GET", "/api/bots?messages=0")).body.bots
      .find((candidate: { id: string }) => candidate.id === botId)?.tasks?.find((one: { threadId: string }) => one.threadId === threadId);
    const turn = async (botId: string, text: string, threadId?: string) => {
      rmSync(fakeClaudeDump, { force: true });
      expect((await api("POST", `/api/bots/${botId}/messages`, { text, ...(threadId ? { threadId } : {}) })).status).toBe(202);
      const seen = await readJsonFileWhenReady<Seen>(fakeClaudeDump, 15_000);
      await releaseTurn(botId);
      return seen;
    };

    it("answers the press at once with the bot's own line and no model, and keeps the waiting mark on the server", async () => {
      const bot = await blankBot("Press");
      try {
        expect(bot.messages[0]).toMatchObject({ role: "bot", kind: "text", text: "Hi, I'm Press. What's on your plate?", setupOffer: true });
        rmSync(fakeClaudeDump, { force: true });
        const pressed = await api("POST", `/api/bots/${bot.id}/setup-request`, { threadId: bot.threadId });
        expect(pressed.status).toBe(200);
        const rows = await messages(bot.threadId);
        expect(rows.map((row) => [row.role, row.setupOffer ?? null])).toEqual([["bot", true], ["bot", null]]);
        expect(rows[1].text).toMatch(/^Great\. Tell me what you'd like help with/);
        expect(await task(bot.id, bot.threadId)).toMatchObject({ setupRequest: { at: rows[1].at } });
        expect((await api("POST", `/api/bots/${bot.id}/setup-request`, { threadId: bot.threadId })).body).toEqual({ ok: true, already: true });
        await new Promise((resolve) => setTimeout(resolve, 300));
        expect(existsSync(fakeClaudeDump)).toBe(false);
      } finally {
        await api("DELETE", `/api/bots/${bot.id}`);
      }
    });

    it("runs the person's next line as setup while the chat keeps their words; other conversations and a cancel leave it alone", async () => {
      const bot = await blankBot("Next line");
      try {
        expect((await api("POST", `/api/bots/${bot.id}/setup-request`, { threadId: bot.threadId })).status).toBe(200);
        const other = (await api("POST", `/api/bots/${bot.id}/tasks`, { title: "Elsewhere" })).body.task;
        const elsewhere = await turn(bot.id, "hello over here", other.threadId);
        expect(elsewhere.systemPrompt).not.toContain("The user explicitly asked you to set yourself up");
        expect(await task(bot.id, bot.threadId)).toMatchObject({ setupRequest: expect.any(Object) });

        const setup = await turn(bot.id, "sort my inbox every morning", bot.threadId);
        expect(setup.systemPrompt).toContain("The user explicitly asked you to set yourself up");
        expect(userText(setup)).toContain("Set yourself up for this job: sort my inbox every morning");
        expect(userText(setup)).not.toContain("/setup");
        const line = (await messages(bot.threadId)).find((row) => row.role === "user");
        expect(line).toMatchObject({ text: "sort my inbox every morning", setupRequest: true });
        expect((await task(bot.id, bot.threadId))?.setupRequest).toBeUndefined();

        const after = await turn(bot.id, "thanks", bot.threadId);
        expect(after.systemPrompt).not.toContain("The user explicitly asked you to set yourself up");
      } finally {
        await api("POST", `/api/bots/${bot.id}/interrupt`);
        await api("DELETE", `/api/bots/${bot.id}`);
      }
    });

    it("forgets the request when its chip is closed", async () => {
      const bot = await blankBot("Cancelled");
      try {
        expect((await api("POST", `/api/bots/${bot.id}/setup-request`, { threadId: bot.threadId })).status).toBe(200);
        expect((await api("DELETE", `/api/bots/${bot.id}/setup-request`, { threadId: bot.threadId })).status).toBe(200);
        expect((await task(bot.id, bot.threadId))?.setupRequest).toBeUndefined();
        const plain = await turn(bot.id, "sort my inbox every morning", bot.threadId);
        expect(plain.systemPrompt).not.toContain("The user explicitly asked you to set yourself up");
        expect(userText(plain)).not.toContain("Set yourself up for this job");
      } finally {
        await api("POST", `/api/bots/${bot.id}/interrupt`);
        await api("DELETE", `/api/bots/${bot.id}`);
      }
    });

    it("reads a queued line the same way, once the bot has a free slot", async () => {
      const bot = await blankBot("Queued setup");
      try {
        expect((await api("PATCH", "/api/config", { threads: { maxConcurrentPerBot: 1 } })).status).toBe(200);
        expect((await api("POST", `/api/bots/${bot.id}/setup-request`, { threadId: bot.threadId })).status).toBe(200);
        const holder = (await api("POST", `/api/bots/${bot.id}/tasks`, { title: "Hold the slot" })).body.task;
        // the main chat is never at capacity: the greeting's chat queues once another one is starred as main
        expect((await api("PATCH", `/api/bots/${bot.id}`, { mainThreadChoice: holder.threadId })).status).toBe(200);
        rmSync(fakeClaudeDump, { force: true });
        expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "hold the one slot", threadId: holder.threadId })).status).toBe(202);
        await readJsonFileWhenReady<Seen>(fakeClaudeDump, 15_000);
        const queued = await api("POST", `/api/bots/${bot.id}/messages`, { text: "sort my inbox", threadId: bot.threadId });
        expect(queued.body).toMatchObject({ queued: true, reason: "capacity" });
        rmSync(fakeClaudeDump, { force: true });
        await releaseTurn(bot.id);
        await expect.poll(() => existsSync(fakeClaudeDump) && userText(JSON.parse(readFileSync(fakeClaudeDump, "utf8")) as Seen).includes("sort my inbox"),
          { timeout: 15_000 }).toBe(true);
        const seen = JSON.parse(readFileSync(fakeClaudeDump, "utf8")) as Seen;
        await releaseTurn(bot.id);
        expect(seen.systemPrompt).toContain("The user explicitly asked you to set yourself up");
        expect(userText(seen)).toContain("Set yourself up for this job: sort my inbox");
      } finally {
        await api("PATCH", "/api/config", { threads: { maxConcurrentPerBot: 3 } });
        await api("POST", `/api/bots/${bot.id}/interrupt`);
        await api("DELETE", `/api/bots/${bot.id}`);
      }
    });

    it("tells a Chief that sets itself up to stay the Chief", async () => {
      const bot = await blankBot("Chief setup");
      try {
        expect((await api("PATCH", `/api/bots/${bot.id}`, { chiefOfStaff: true })).status).toBe(200);
        expect((await api("POST", `/api/bots/${bot.id}/setup-request`, { threadId: bot.threadId })).status).toBe(200);
        const setup = await turn(bot.id, "keep an eye on my inbox", bot.threadId);
        expect(setup.systemPrompt).toContain("You are also the Chief of Staff, and setting yourself up does not change that");
      } finally {
        await api("POST", `/api/bots/${bot.id}/interrupt`);
        await api("DELETE", `/api/bots/${bot.id}`);
      }
    });

    it("never offers it to a bot made with a description", async () => {
      const bot = (await api("POST", "/api/bots", { name: "Described", description: "Files bugs." })).body.bot;
      try {
        expect(bot.messages[0].setupOffer).toBeUndefined();
        expect((await api("PATCH", `/api/bots/${bot.id}`, { modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } })).status).toBe(200);
        expect(await api("POST", `/api/bots/${bot.id}/setup-request`, { threadId: bot.threadId })).toEqual({
          status: 409, body: { error: "This bot already has instructions. To change its job, type /setup and what you'd like it to do." },
        });
      } finally {
        await api("DELETE", `/api/bots/${bot.id}`);
      }
    });

    it("refuses the press when the bot's AI cannot set it up", async () => {
      const bot = (await api("POST", "/api/bots", { name: "No tools" })).body.bot;
      try {
        // A plain chat model with its tools off cannot propose a profile.
        expect((await api("PATCH", `/api/bots/${bot.id}`, { modelSelection: { instanceId: "plainApi", model: "fixture-plain-model" } })).status).toBe(200);
        expect(await api("POST", `/api/bots/${bot.id}/setup-request`, { threadId: bot.threadId })).toEqual({
          status: 409, body: { error: "This bot's AI can't set it up by itself. Tell the bot what you'd like it to do instead." },
        });
        expect(await messages(bot.threadId)).toHaveLength(1);
      } finally {
        await api("DELETE", `/api/bots/${bot.id}`);
      }
    });

    it("reads the line as a typed /setup would, and an edit of it sets up again", async () => {
      const bot = await blankBot("Edited setup");
      try {
        expect((await api("POST", `/api/bots/${bot.id}/setup-request`, { threadId: bot.threadId })).status).toBe(200);
        rmSync(fakeClaudeDump, { force: true });
        expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "sort my inbox", threadId: bot.threadId })).status).toBe(202);
        const first = await readJsonFileWhenReady<Seen>(fakeClaudeDump, 15_000);
        await releaseTurn(bot.id);
        expect(userText(first)).toContain("Set yourself up for this job: sort my inbox");
        const line = (await messages(bot.threadId)).find((row) => row.role === "user");
        rmSync(fakeClaudeDump, { force: true });
        expect((await api("POST", `/api/bots/${bot.id}/messages/${line.id}/edit`, { text: "sort my inbox and my calendar", threadId: bot.threadId })).status).toBe(202);
        const edited = await readJsonFileWhenReady<Seen>(fakeClaudeDump, 15_000);
        await releaseTurn(bot.id);
        expect(edited.systemPrompt).toContain("The user explicitly asked you to set yourself up");
        expect(userText(edited)).toContain("Set yourself up for this job: sort my inbox and my calendar");
        expect((await messages(bot.threadId)).find((row) => row.role === "user" && row.text === "sort my inbox and my calendar")).toMatchObject({ setupRequest: true });
      } finally {
        await api("POST", `/api/bots/${bot.id}/interrupt`);
        await api("DELETE", `/api/bots/${bot.id}`);
      }
    });
  });

  it("tells a /setup turn to connect an app itself when its connected-apps tools are mounted, and names the switch when they are off", async () => {
    type Dump = { systemPrompt: string; mcpConfig: { mcpServers: Record<string, unknown> } };
    const setupTurn = async (botId: string) => {
      rmSync(fakeClaudeDump, { force: true });
      expect((await api("POST", `/api/bots/${botId}/messages`, { text: "/setup set up my Gmail" })).status).toBe(202);
      return readJsonFileWhenReady<Dump>(fakeClaudeDump, 15_000);
    };
    const on = (await api("POST", "/api/bots", { name: "Inbox" })).body.bot;
    const off = (await api("POST", "/api/bots", { name: "Quiet inbox" })).body.bot;
    try {
      for (const bot of [on, off]) {
        expect((await api("PATCH", `/api/bots/${bot.id}`, {
          modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
        })).status).toBe(200);
      }
      const mounted = await setupTurn(on.id);
      expect(mounted.mcpConfig.mcpServers.apps).toBeDefined();
      expect(mounted.systemPrompt).toContain("make a connect_apps call for it your last tool call");
      expect(mounted.systemPrompt).toContain("The user gets a Connect card in this chat");

      expect((await api("PATCH", `/api/bots/${off.id}`, { composio: false })).status).toBe(200);
      const switchedOff = await setupTurn(off.id);
      expect(switchedOff.mcpConfig.mcpServers.apps).toBeUndefined();
      expect(switchedOff.systemPrompt).toContain("ask the user to turn on Connected apps in your settings under Access");
      expect(switchedOff.systemPrompt).not.toContain("connect_apps");
    } finally {
      for (const bot of [on, off]) {
        await api("POST", `/api/bots/${bot.id}/interrupt`);
        await api("DELETE", `/api/bots/${bot.id}`);
      }
    }
  });

  it("never lets an out-of-band SOUL.md edit reach the prompt, and surfaces it as drift instead", async () => {
    const bot = (await api("POST", "/api/bots", { name: "Kestrel", title: "Tracker" })).body.bot;
    try {
      expect((await api("PATCH", `/api/bots/${bot.id}`, {
        modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
        soul: "Record text.",
      })).status).toBe(200);
      // An edit made directly to the mirror file, bypassing the app entirely.
      writeFileSync(join(home, ".tako", "bots", bot.id, "SOUL.md"), "File text.");
      rmSync(fakeClaudeDump, { force: true });
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "hello" })).status).toBe(202);
      const seen = await readJsonFileWhenReady<{ systemPrompt?: string }>(fakeClaudeDump, 15_000);
      const systemPrompt: string = seen.systemPrompt ?? "";
      expect(systemPrompt).toContain("Record text.");
      expect(systemPrompt).not.toContain("File text.");
      const bots = (await api("GET", "/api/bots")).body.bots;
      expect(bots.find((candidate: { id: string }) => candidate.id === bot.id)?.soulDrift).toBe(true);
    } finally {
      await api("POST", `/api/bots/${bot.id}/interrupt`);
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("keeps skill authoring on by default and persists an explicit opt-out", async () => {
    const before = await api("GET", "/api/config");
    expect(before.status).toBe(200);
    expect(before.body.features).toEqual({ advancedMode: false, advancedStopInComposer: false, browser: false, skillAuthoring: true, showToolCalls: false, llmThreadTitles: true, quickUpdates: false, compactIdleChats: true });
    const untouched = JSON.parse(readFileSync(join(home, ".tako", "config.json"), "utf8"));
    expect(untouched.features?.skillAuthoring).toBeUndefined();

    const saved = await api("PATCH", "/api/config", {
      features: { skillAuthoring: false },
    });
    expect(saved.status).toBe(200);
    expect(saved.body.features).toEqual({ advancedMode: false, advancedStopInComposer: false, browser: false, skillAuthoring: false, showToolCalls: false, llmThreadTitles: true, quickUpdates: false, compactIdleChats: true });

    const disk = JSON.parse(readFileSync(join(home, ".tako", "config.json"), "utf8"));
    // Earlier browser coverage may have persisted its own toggle: opting out must preserve sibling settings.
    expect(disk.features).toEqual({ ...untouched.features, skillAuthoring: false });

    const tools = await api("PATCH", "/api/config", { features: { showToolCalls: true } });
    expect(tools.status).toBe(200);
    expect(tools.body.features).toEqual({ advancedMode: false, advancedStopInComposer: false, browser: false, skillAuthoring: false, showToolCalls: false, llmThreadTitles: true, quickUpdates: false, compactIdleChats: true });

    const bot = (await api("POST", "/api/bots", {})).body.bot;
    try {
      const token = await mintTestCapability(BASE, bot.id, bot.threadId, { skillAuthoring: true });
      const listing = await fetch(
        `${BASE}/api/internal/skills?fromBotId=${encodeURIComponent(bot.id)}&fromThreadId=${encodeURIComponent(bot.threadId)}`,
        { headers: { authorization: `Bearer ${token}` } },
      );
      expect(listing.status).toBe(403);
      expect((await listing.json() as { error: string }).error).toBe("skill authoring is not enabled in Settings");
    } finally {
      await api("DELETE", `/api/bots/${bot.id}`);
    }

    await api("PATCH", "/api/config", { features: { skillAuthoring: true, showToolCalls: false } });
  });
});

describe("bot memory API", () => {
  it("reads empty memory for a fresh bot and 404s a bot that does not exist", async () => {
    const bot = (await api("POST", "/api/bots")).body.bot;
    try {
      const fresh = await api("GET", `/api/bots/${bot.id}/library`);
      expect(fresh.status).toBe(200);
      expect(fresh.body).toMatchObject({ facts: [], review: [] });
      expect((await api("GET", "/api/bots/does-not-exist/library")).status).toBe(404);
    } finally {
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  const soulFileOf = (botId: string) => join(home, ".tako", "bots", botId, "SOUL.md");

  it("round-trips soul through both PATCH routes and mirrors it to SOUL.md", async () => {
    const bot = (await api("POST", "/api/bots")).body.bot;
    try {
      expect(bot.soul).toBe("");
      expect(readFileSync(soulFileOf(bot.id), "utf8")).toBe("");

      const broad = await api("PATCH", `/api/bots/${bot.id}`, { soul: "Be brief." });
      expect(broad.status).toBe(200);
      expect(broad.body.bot.soul).toBe("Be brief.");
      expect(readFileSync(soulFileOf(bot.id), "utf8")).toBe("Be brief.");

      const paired = await api("PATCH", `/api/bots/${bot.id}/profile`, { soul: "Be kind." });
      expect(paired.status).toBe(200);
      expect(paired.body.bot.soul).toBe("Be kind.");
      expect(readFileSync(soulFileOf(bot.id), "utf8")).toBe("Be kind.");

      const over = await api("PATCH", `/api/bots/${bot.id}`, { soul: "x".repeat(24_001) });
      expect(over).toEqual({ status: 400, body: { error: "standing instructions must be at most 24000 bytes" } });
    } finally {
      await api("DELETE", `/api/bots/${bot.id}`);
    }
    expect(existsSync(join(home, ".tako", "bots", bot.id))).toBe(false);
  });

  it("keeps mixed-request runtime revocations effective when profile persistence fails", async () => {
    const bot = (await api("POST", "/api/bots", { name: "Mixed profile safety" })).body.bot;
    const botsFile = join(home, ".tako", "bots.json");
    let saved: string | undefined;
    try {
      expect((await api("PATCH", `/api/bots/${bot.id}`, { soul: "old", browser: true, browserProfile: "guest" })).status).toBe(200);
      saved = readFileSync(botsFile, "utf8");
      rmSync(botsFile);
      mkdirSync(botsFile);
      const failed = await api("PATCH", `/api/bots/${bot.id}`, { soul: "new", browser: false, browserProfile: null });
      expect(failed.status).toBe(500);
      const current = (await api("GET", "/api/bots?messages=0")).body.bots.find((candidate: any) => candidate.id === bot.id);
      expect(current.browser).toBe(false);
      expect(current.browserProfile).toBeUndefined();
      expect(current.soul).toBe("old");
      expect(current.soulHash).toBe(createHash("sha256").update("old").digest("hex"));
      expect(readFileSync(soulFileOf(bot.id), "utf8")).toBe("old");
    } finally {
      if (saved !== undefined) {
        rmSync(botsFile, { recursive: true, force: true });
        writeFileSync(botsFile, saved);
      }
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("reads the soul with its file path, and reports, applies, or discards drift", async () => {
    const bot = (await api("POST", "/api/bots")).body.bot;
    try {
      await api("PATCH", `/api/bots/${bot.id}`, { soul: "Be brief." });
      const clean = await api("GET", `/api/bots/${bot.id}/soul`);
      expect(clean.status).toBe(200);
      expect(clean.body).toEqual({
        soul: "Be brief.",
        revision: expect.any(String),
        bytes: 9,
        limit: 24_000,
        file: soulFileOf(bot.id),
        drift: false,
      });
      expect((await api("POST", `/api/bots/${bot.id}/soul/apply-file`)).status).toBe(409);

      writeFileSync(soulFileOf(bot.id), "Be verbose.");
      const drifted = await api("GET", `/api/bots/${bot.id}/soul`);
      expect(drifted.body.drift).toBe(true);
      expect(drifted.body.fileText).toBe("Be verbose.");
      expect(drifted.body.soul).toBe("Be brief.");

      const discarded = await api("POST", `/api/bots/${bot.id}/soul/discard-file`, { fileText: drifted.body.fileText, expectedRevision: drifted.body.revision });
      expect(discarded.status).toBe(200);
      expect(discarded.body.bot.soul).toBe("Be brief.");
      expect(readFileSync(soulFileOf(bot.id), "utf8")).toBe("Be brief.");

      writeFileSync(soulFileOf(bot.id), "Be thorough.");
      const reviewed = (await api("GET", `/api/bots/${bot.id}/soul`)).body;
      const applied = await api("POST", `/api/bots/${bot.id}/soul/apply-file`, { fileText: reviewed.fileText, expectedRevision: reviewed.revision });
      expect(applied.status).toBe(200);
      expect(applied.body.bot.soul).toBe("Be thorough.");
      expect(applied.body.bot.soulDrift).toBe(false);
      expect((await api("GET", `/api/bots/${bot.id}/soul`)).body.drift).toBe(false);
      const historyAfterApply = await api("GET", `/api/bots/${bot.id}/history`);
      expect(historyAfterApply.body.rows).toContainEqual(
        expect.objectContaining({ field: "soul", actor: "file", via: "ui" }),
      );

      const current = (await api("GET", `/api/bots/${bot.id}/soul`)).body;
      writeFileSync(soulFileOf(bot.id), "x".repeat(24_001));
      expect((await api("GET", `/api/bots/${bot.id}/soul`)).status).toBe(400);
      expect((await api("POST", `/api/bots/${bot.id}/soul/apply-file`, { fileText: "x".repeat(24_001), expectedRevision: current.revision })).status).toBe(400);
      expect((await api("GET", "/api/bots/does-not-exist/soul")).status).toBe(404);
    } finally {
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("apply-file refuses to apply text the client did not actually see", async () => {
    const bot = (await api("POST", "/api/bots")).body.bot;
    try {
      await api("PATCH", `/api/bots/${bot.id}`, { soul: "Be brief." });
      writeFileSync(soulFileOf(bot.id), "A");
      const seen = (await api("GET", `/api/bots/${bot.id}/soul`)).body;
      expect(seen.fileText).toBe("A");

      writeFileSync(soulFileOf(bot.id), "B");
      const stale = await api("POST", `/api/bots/${bot.id}/soul/apply-file`, { fileText: "A", expectedRevision: seen.revision });
      expect(stale.status).toBe(409);
      expect(stale.body.error).toBe("SOUL.md changed since you read it; reload and look again");
      expect((await api("GET", `/api/bots/${bot.id}/soul`)).body.soul).toBe("Be brief.");

      const fresh = await api("POST", `/api/bots/${bot.id}/soul/apply-file`, { fileText: "B", expectedRevision: seen.revision });
      expect(fresh.status).toBe(200);
      expect(fresh.body.bot.soul).toBe("B");
    } finally {
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("pins rollback to a unique row and refuses stale or bodyless undo", async () => {
    const bot = (await api("POST", "/api/bots", { name: "History safety" })).body.bot;
    try {
      await api("PATCH", `/api/bots/${bot.id}`, { soul: "one" });
      await api("PATCH", `/api/bots/${bot.id}`, { soul: "two" });
      const seen = (await api("GET", `/api/bots/${bot.id}/history`)).body;
      const first = seen.rows.find((row: any) => row.field === "soul");
      expect(first.id).toEqual(expect.any(String));
      await api("PATCH", `/api/bots/${bot.id}`, { soul: "three" });
      expect((await api("POST", `/api/bots/${bot.id}/history/rollback`, { id: first.id, expectedRevision: seen.revision })).status).toBe(409);
      expect((await api("POST", `/api/bots/${bot.id}/history/rollback`, { at: first.at })).status).toBe(409);
      const current = (await api("GET", `/api/bots/${bot.id}/history`)).body;
      const restored = await api("POST", `/api/bots/${bot.id}/history/rollback`, { id: first.id, expectedRevision: current.revision });
      expect(restored.status).toBe(200);
      expect(restored.body.bot.soul).toBe("one");
    } finally { await api("DELETE", `/api/bots/${bot.id}`); }
  });

  it("refuses redacted history restores without changing SOUL and still restores exact safe text", async () => {
    const bot = (await api("POST", "/api/bots", { name: "Redacted history" })).body.bot;
    const file = join(home, ".tako", "bots", bot.id, "history.ndjson");
    const exact = "  Be brief.\n\nKeep this whitespace.  \n";
    const current = "Current instructions.";
    try {
      for (const soul of [exact, "Use sk-ant-api03-SECRETSECRETSECRETSECRET privately.", current]) {
        expect((await api("PATCH", `/api/bots/${bot.id}`, { soul })).status).toBe(200);
      }
      const history = (await api("GET", `/api/bots/${bot.id}/history`)).body;
      const unsafe = history.rows[0];
      expect(unsafe).toMatchObject({ field: "soul", canRestore: false });
      expect(unsafe.before).toBeUndefined();
      expect(unsafe.restoreUnavailableReason).toMatch(/redacted.*cannot be restored/);
      const full = (await api("GET", `/api/bots/${bot.id}/history?full=1`)).body;
      expect(JSON.stringify(full)).not.toContain("SECRETSECRET");
      expect(readFileSync(file, "utf8")).not.toContain("SECRETSECRET");
      const safe = full.rows.find((row: any) => row.before === exact);
      expect(safe.canRestore).toBe(true);

      // Logs written before eligibility metadata existed must also fail safe.
      writeFileSync(file, JSON.stringify({ at: 1, actor: "user", field: "soul", before: "Use «redacted 40 chars».", after: current }) + "\n", { flag: "a" });
      const legacyHistory = (await api("GET", `/api/bots/${bot.id}/history`)).body;
      const legacy = legacyHistory.rows[0];
      expect(legacy.canRestore).toBe(false);
      for (const row of [unsafe, legacy]) {
        const rejected = await api("POST", `/api/bots/${bot.id}/history/rollback`, { id: row.id, expectedRevision: history.revision });
        expect(rejected.status).toBe(400);
        expect(rejected.body.error).toMatch(/redacted.*cannot be restored/);
        const unchanged = (await api("GET", `/api/bots/${bot.id}/soul`)).body;
        expect(unchanged.soul).toBe(current);
        expect(unchanged.revision).toBe(history.revision);
        expect(readFileSync(soulFileOf(bot.id), "utf8")).toBe(current);
      }
      const restored = await api("POST", `/api/bots/${bot.id}/history/rollback`, { id: safe.id, expectedRevision: history.revision });
      expect(restored.status).toBe(200);
      expect(restored.body.bot.soul).toBe(exact);
      expect(readFileSync(soulFileOf(bot.id), "utf8")).toBe(exact);
    } finally { await api("DELETE", `/api/bots/${bot.id}`); }
  });

  it("guards file actions against new profile/file edits and reports unreadable mirrors", async () => {
    const bot = (await api("POST", "/api/bots", { name: "File safety" })).body.bot;
    let held: Awaited<ReturnType<typeof delayedJsonBody>> | undefined;
    try {
      await api("PATCH", `/api/bots/${bot.id}`, { soul: "canonical" });
      writeFileSync(soulFileOf(bot.id), "reviewed");
      const seen = (await api("GET", `/api/bots/${bot.id}/soul`)).body;
      held = await delayedJsonBody("POST", `/api/bots/${bot.id}/soul/apply-file`, { fileText: seen.fileText, expectedRevision: seen.revision });
      await api("PATCH", `/api/bots/${bot.id}`, { soul: "new canonical" });
      expect((await held.finish()).status).toBe(409);
      writeFileSync(soulFileOf(bot.id), "reviewed again");
      const next = (await api("GET", `/api/bots/${bot.id}/soul`)).body;
      writeFileSync(soulFileOf(bot.id), "unseen edit");
      expect((await api("POST", `/api/bots/${bot.id}/soul/discard-file`, { fileText: next.fileText, expectedRevision: next.revision })).status).toBe(409);
      expect(readFileSync(soulFileOf(bot.id), "utf8")).toBe("unseen edit");
      rmSync(soulFileOf(bot.id));
      mkdirSync(soulFileOf(bot.id));
      expect((await api("GET", `/api/bots/${bot.id}/soul`)).status).toBe(500);
      expect((await api("POST", `/api/bots/${bot.id}/soul/discard-file`, { fileText: "unseen edit", expectedRevision: next.revision })).status).toBe(500);
    } finally {
      held?.close();
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("previews the system prompt the model will see, section by section", async () => {
    const bot = (await api("POST", "/api/bots", { name: "Kestrel", title: "Tracker", description: "Files bugs." })).body.bot;
    try {
      const before = await api("GET", `/api/bots/${bot.id}/system-prompt`);
      expect(before.status).toBe(200);
      expect(before.body.sections[0]).toEqual({
        id: "persona",
        label: "Identity",
        text: "You are Kestrel, a personal bot in the Tako app. Role: Tracker. About: Files bugs.",
        bytes: 82,
      });
      expect(before.body.sections.map((s: { id: string }) => s.id)).not.toContain("soul");
      expect(before.body.sections.map((s: { id: string }) => s.id)).toContain("memory");
      expect((await api("GET", "/api/config")).body).not.toHaveProperty("cloudHome");
      expect(before.body.totalBytes).toBe(
        before.body.sections.reduce((n: number, s: { bytes: number }) => n + s.bytes, 0),
      );
      expect(before.body.approxTokens).toBe(Math.ceil(before.body.totalBytes / 4));
      expect(typeof before.body.note).toBe("string");

      await api("PATCH", `/api/bots/${bot.id}`, { soul: "Never file noise." });
      const after = await api("GET", `/api/bots/${bot.id}/system-prompt`);
      expect(after.body.sections[1].id).toBe("soul");
      expect(after.body.sections[1].text).toContain("Never file noise.");
      expect(after.body.sections[1].bytes).toBe(Buffer.byteLength(after.body.sections[1].text, "utf8"));
      expect((await api("PUT", "/api/config", { vps: { sshAlias: "fixture-vps", mode: "shared" } })).status).toBe(200);
      expect((await api("PATCH", `/api/bots/${bot.id}`, {
        modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
      })).status).toBe(200);
      const withComputer = await api("GET", `/api/bots/${bot.id}/system-prompt`);
      expect(withComputer.body.sections.find((section: { id: string }) => section.id === "plan").text).toContain("Everything you do on screen happens on the cloud computer");
      const computerSection = withComputer.body.sections.find((section: { id: string }) => section.id === "computer");
      expect(computerSection.text).toContain(SIGN_IN_PROMPT);
      expect(computerSection.text).not.toMatch(/never type their (?:credentials|password)/i);
      expect((await api("GET", "/api/bots/does-not-exist/system-prompt")).status).toBe(404);
    } finally {
      await api("PUT", "/api/config", { vps: { sshAlias: "" } });
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("builds a plain-language overview from a bot's real settings and history", async () => {
    const bot = (await api("POST", "/api/bots", { name: "Kestrel", title: "Tracker", description: "Files bugs." })).body.bot;
    try {
      // Pin the settings-dependent sentences a fresh record would not guarantee (composio false whatever the connector reports).
      await api("PATCH", `/api/bots/${bot.id}`, { peers: [], composio: false });

      const fresh = await api("GET", `/api/bots/${bot.id}/overview`);
      expect(fresh.status).toBe(200);
      expect(fresh.body.who.name).toBe("Kestrel");
      expect(fresh.body.wont).toEqual([
        "Cannot initiate contact with other bots.",
        "Has no connected apps.",
        "Won't act on a schedule.",
      ]);
      expect(fresh.body.recent).toEqual([]);

      await api("PATCH", `/api/bots/${bot.id}`, { soul: "Never file noise.\n\nSecond paragraph." });
      const after = await api("GET", `/api/bots/${bot.id}/overview`);
      expect(after.body.who.soulLead).toBe("Never file noise.");
      expect(after.body.recent[0].summary).toMatch(/^soul:/);

      expect((await api("GET", "/api/bots/does-not-exist/overview")).status).toBe(404);
    } finally {
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });
});
