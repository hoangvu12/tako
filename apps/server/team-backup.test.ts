import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { DATA_DIR } from "./config.ts";
import { Store, UNTITLED_TASK } from "./store.ts";
import { RoutineManager } from "./routines.ts";
import { importTeamBackup } from "./team-backup.ts";
import { parseTeamBackup, type BackupTask, type TeamBackup } from "../../packages/shared/team-backup.ts";
import { approvalModeFor } from "../../packages/shared/approval-mode.ts";
import { takoBodyId } from "../../packages/shared/tako-looks.ts";
import { soulFile, soulHash } from "./bot-folder.ts";
import { botScope, factsIn } from "./memory-library.ts";

type SavedBot = TeamBackup["bots"][number];
type SavedMessage = BackupTask["messages"][number];

const selection = () => ({ instanceId: "fixture", model: "fixture-model" });
const SOUL = "  Cite sources.\nRespect the user's current request. 🐭\n";
const PLAYBOOK = { key: "research", name: "Research", summary: "Find evidence", triggers: ["research"], instructions: "Cite sources" };

function fixture() {
  const store = new Store(selection);
  const routines = new RoutineManager({
    botState: (id) => store.bot(id) ? "ready" : "missing",
    goalState: (botId) => store.bot(botId) ? "ready" : "missing",
    createTask: (id, title) => store.createTask(id, title),
    startTurn: async () => { throw new Error("Import must never run a bot"); },
  });
  const chief = store.createBot({ name: "Mira", section: "Engineering" }, { seedMessages: false });
  store.createBot({ name: "Scout", section: "Engineering" }, { seedMessages: false });
  const otherChief = store.createBot({ name: "Ava", section: "Operations" }, { seedMessages: false });
  const archived = store.createBot({ name: "Archived" }, { seedMessages: false });
  store.patchBot(archived.id, { hidden: true });
  store.setChiefOfStaff(otherChief.id);
  store.appendMessage(chief.threadId, { role: "user", kind: "text", text: "Already here" });
  routines.create({ name: "Daily", prompt: "Report progress", botId: chief.id, enabled: true, schedule: { type: "daily", time: "09:00", weekdays: [1, 2, 3, 4, 5] } });
  return { store, routines, chief, otherChief, archived };
}

const line = (id: string, role: "bot" | "user", text: string, parentId: string | null, fields: Partial<SavedMessage> = {}): SavedMessage =>
  ({ id, role, text, at: 100, parentId, ...fields });
const chat = (key: string, title: string, messages: SavedMessage[] = [], fields: Partial<BackupTask> = {}): BackupTask =>
  ({ key, title, createdAt: 1, activeLeafId: messages.at(-1)?.id ?? null, messages, ...fields });
const saved = (key: string, name: string, fields: Partial<SavedBot> = {}): SavedBot => ({
  key, name, title: "", description: "", color: "green", chiefOfStaff: false, hidden: false, playbooks: [],
  activeTask: `${key}-main`, tasks: [chat(`${key}-main`, "Conversation")], ...fields,
});

/** What an older version saved: Mira with three conversations, Scout, Ava the Chief, and an archived bot. */
function file(): TeamBackup {
  return {
    format: "dusk.backup", version: 1, name: "My team", exportedAt: 1, warnings: [],
    bots: [
      saved("mira", "Mira", {
        section: "Engineering", description: "Full instructions\n".repeat(400), soul: SOUL, playbooks: [PLAYBOOK], activeTask: "second",
        tasks: [
          chat("second", "Second conversation", [
            line("q", "user", "Current question", null),
            line("a", "bot", "Current answer", "q", { replyToId: "q" }),
          ], { openedBy: { botId: "scout", name: "Scout", kind: "pair", at: 99 }, closedBy: { botId: "scout", name: "Scout", at: 103 } }),
          chat("strangers", "Opened by a deleted bot", [], { openedBy: { botId: "gone", name: "Gone", at: 98 }, closedBy: { botId: "gone", name: "Gone", at: 102 } }),
          chat("first", "First conversation", [
            line("one", "user", "Original question", null), line("two", "bot", "Original answer", "one"), line("edited", "user", "Edited question", null),
          ], { activeLeafId: "two" }),
        ],
      }),
      saved("scout", "Scout", { section: "Engineering", mascotBody: "pip", look: "shark-hood", mascotFaceColor: "black" }),
      saved("ava", "Ava", { section: "Operations", chiefOfStaff: true }),
      saved("archived", "Archived", { hidden: true }),
    ],
    routines: [
      { name: "Daily", prompt: "Report progress", target: "bot", botId: "mira", runOn: "maus", durationMinutes: 30, schedule: { type: "daily", time: "09:00", weekdays: [1, 2, 3, 4, 5] } },
      { name: "Standup", prompt: "Discuss progress", target: "room-goal", botId: "mira", runOn: "maus", durationMinutes: 30, schedule: { type: "interval", everyMinutes: 30, anchorAt: 0 } },
    ],
  };
}

describe("importing a team backup an older version saved", () => {
  beforeEach(() => rmSync(DATA_DIR, { recursive: true, force: true }));

  it("keeps tool restrictions without restoring execution grants", () => {
    const { store, routines } = fixture();
    const backup = file();
    const scope = { allow: ["native:read", "mcp:notes:read"], deny: ["mcp:notes:write"] };
    Object.assign(backup.bots[0]!, { toolScope: scope });
    Object.assign(backup.bots[1]!, { toolScope: { allow: [] } });
    const restored = importTeamBackup(store, routines, backup, selection());
    expect(restored.bots.find((bot) => bot.name === "Mira 2")).toMatchObject({ toolScope: scope, computer: "off", composio: false, connectorTools: {} });
    expect(approvalModeFor(restored.bots.find((bot) => bot.name === "Mira 2")!)).toBe("full");
    expect(restored.bots.find((bot) => bot.name === "Scout 2")).toHaveProperty("toolScope", { allow: [] });
    Object.assign(backup.bots[0]!, { toolScope: { allow: null } });
    expect(() => parseTeamBackup(backup)).toThrow();
  });

  it("restores a silver bot in silver", () => {
    const { store, routines } = fixture();
    const restored = importTeamBackup(store, routines, { ...file(), bots: [saved("dusk", "Dusk", { color: "silver" })], routines: [] }, selection());
    expect(restored.bots[0]).toMatchObject({ name: "Dusk", color: "silver" });
  });

  it("restores a bot saved before tako bodies, wearing a dropped hat, with its colour, as plain and no body, and a tall bot as tall", () => {
    const { store, routines } = fixture();
    const bots = [saved("pebble", "Pebble", { color: "plum", look: "crown" }), saved("reed", "Reed", { color: "teal", look: "shark-hood", takoBody: "tall" })];
    const [pebble, reed] = importTeamBackup(store, routines, { ...file(), bots, routines: [] }, selection()).bots;
    expect(pebble).toMatchObject({ color: "plum", look: "plain" });
    expect(pebble).not.toHaveProperty("takoBody");
    expect(takoBodyId(pebble!.takoBody)).toBe("regular");
    expect(reed).toMatchObject({ color: "teal", look: "shark-hood", takoBody: "tall" });
  });

  it("reads a body id no version draws as the regular body", () => {
    const { store, routines } = fixture();
    const backup = file();
    backup.bots[0]!.takoBody = "melty";
    expect(importTeamBackup(store, routines, backup, selection()).bots[0]!.takoBody).toBe("regular");
  });

  it("keeps a bot off the helper model when the file says never, and ignores a file that says it may use it", () => {
    const { store, routines } = fixture();
    const backup = file();
    backup.bots[0]!.helperModel = false;
    backup.bots[1]!.helperModel = true;
    const restored = importTeamBackup(store, routines, backup, selection());
    expect(restored.bots.find((bot) => bot.name === "Mira 2")).toHaveProperty("helperModel", false);
    expect(restored.bots.find((bot) => bot.name === "Scout 2")).not.toHaveProperty("helperModel");
    Object.assign(backup.bots[0]!, { helperModel: "false" });
    expect(() => parseTeamBackup(backup)).toThrow();
  });

  it("puts a bot's library and its older notes into the restored bot's library", () => {
    const { store, routines } = fixture();
    const backup = file();
    backup.bots[0]!.memory = {
      file: "", logs: [], topics: [{ name: "deploys.md", text: "- 2026-09-10 · Deploys run railway up from main\n" }],
      library: [{ type: "workstream", kind: null, name: "Acme", text: "Acme pays on the 5th", learnedAt: 1, writer: null, writerName: null, messageId: null, state: "live" }],
    };
    const result = importTeamBackup(store, routines, backup, selection());
    const restored = (name: string) => factsIn([botScope(result.bots.find((bot) => bot.name === name)!.id)], ["live", "history", "quarantine"]).map((fact) => fact.text);
    expect(restored("Mira 2")).toEqual(expect.arrayContaining(["Acme pays on the 5th", "Deploys run railway up from main"]));
    expect(restored("Scout 2")).toEqual([]);
  });

  it("brings in all bots, sections, Chiefs, tasks and branches without changing what is here", () => {
    const { store, routines, chief, otherChief, archived } = fixture();
    const originalBots = structuredClone(store.bots);
    const originalMessages = structuredClone(store.messagesFor(chief.threadId));
    const originalRoutines = routines.listRoutines();
    const result = importTeamBackup(store, routines, file(), selection());
    expect(result.bots).toHaveLength(4);
    for (const bot of originalBots) expect(store.bot(bot.id)).toEqual(bot);
    for (const routine of originalRoutines) expect(routines.listRoutines().find((r) => r.id === routine.id)).toEqual(routine);
    const importedChief = result.bots.find((bot) => bot.name === "Mira 2")!;
    const importedScout = result.bots.find((bot) => bot.name === "Scout 2")!;
    expect(importedChief.soul).toBe(SOUL);
    expect(importedChief.soulHash).toBe(soulHash(SOUL));
    expect(readFileSync(soulFile(importedChief.id), "utf8")).toBe(SOUL);
    // one Chief per workspace (5199eb9df): Ava stays it, and no imported bot takes the role from her
    expect(importedChief).toMatchObject({ section: "Engineering 2", chiefOfStaff: false, description: "Full instructions\n".repeat(400), computer: "off", composio: false, browser: false, resumeCursors: {}, playbooks: [PLAYBOOK] });
    expect(approvalModeFor(importedChief)).toBe("full");
    expect(result.bots.find((bot) => bot.name === "Ava 2")).toMatchObject({ section: "Operations 2", chiefOfStaff: false });
    expect(store.bots.filter((bot) => bot.chiefOfStaff).map((bot) => bot.id)).toEqual([otherChief.id]);
    expect(new Store(selection).bots.filter((bot) => bot.chiefOfStaff).map((bot) => bot.id)).toEqual([otherChief.id]);
    expect(result.bots.find((bot) => bot.name === "Archived 2")).toMatchObject({ hidden: true });
    expect(store.bot(archived.id)?.hidden).toBe(true);
    expect(importedChief.tasks?.every((task) => task.activity === "idle" && task.busy === false
      && task.unread === false && task.modelSelection === undefined
      && store.projectBotForTask(importedChief.id, task.threadId)?.modelSelection.instanceId === selection().instanceId)).toBe(true);
    expect(importedScout).toMatchObject({ mascotBody: "pip", look: "shark-hood", mascotFaceColor: "black" });
    expect(result.routines.every((routine) => !routine.enabled && routine.nextRunAt === null)).toBe(true);
    expect(result.routines.find((routine) => routine.target === "room-goal")).toMatchObject({ botId: importedChief.id });
    const task = (title: string) => importedChief.tasks!.find((one) => one.title === title)!;
    expect(task("Second conversation").openedBy).toEqual({ botId: importedScout.id, name: "Scout", kind: "pair", at: 99 });
    expect(task("Second conversation").closedBy).toEqual({ botId: importedScout.id, name: "Scout", at: 103 });
    for (const title of ["Opened by a deleted bot", "First conversation"]) {
      expect(task(title)).not.toHaveProperty("openedBy");
      expect(task(title)).not.toHaveProperty("closedBy");
    }
    const first = task("First conversation").threadId;
    expect(store.messagesFor(first).map((message) => message.text)).toEqual(["Original question", "Original answer", "Edited question"]);
    expect(store.activePath(first).map((message) => message.text)).toEqual(["Original question", "Original answer"]);
    const [question, answer] = store.messagesFor(importedChief.threadId);
    expect(question).toMatchObject({ role: "user", kind: "text", text: "Current question" });
    expect(answer).toMatchObject({ role: "bot", kind: "text", text: "Current answer", replyToId: question!.id });
    const reloaded = new Store(selection);
    expect(reloaded.bot(importedChief.id)?.soul).toBe(SOUL);
    expect(reloaded.activePath(first)).toEqual(store.activePath(first));
    expect(reloaded.bot(importedChief.id)?.tasks).toEqual(importedChief.tasks);
    expect(reloaded.messagesFor(chief.threadId)).toEqual(originalMessages);
    const second = importTeamBackup(store, routines, file(), selection());
    expect(second.bots.find((bot) => bot.name === "Mira 3")).toMatchObject({ section: "Engineering 3", chiefOfStaff: false });
    expect(store.bot(importedChief.id)).toEqual(importedChief);
  });

  it("lands bots grant-less when the file names connector grants", () => {
    const { store, routines } = fixture();
    const backup = file();
    backup.bots[0]!.connectorTools = { gmail: { tools: ["GMAIL_SEND_EMAIL"] } };
    const imported = importTeamBackup(store, routines, backup, selection()).bots.find((bot) => bot.name === "Mira 2")!;
    expect(imported.composio).toBe(false);
    expect(imported.connectorTools).toEqual({});
    backup.bots[0]!.connectorTools = { gmail: { tools: [] } };
    expect(() => parseTeamBackup(backup)).toThrow();
  });

  it("keeps a conversation that work from outside reached marked", () => {
    const { store, routines } = fixture();
    const backup = file();
    backup.bots[0]!.tasks.push(chat("event", "Event chat", [], { outside: true }));
    const restored = importTeamBackup(store, routines, backup, selection()).bots.find((bot) => bot.name === "Mira 2")!.tasks!;
    expect(restored.find((task) => task.title === "Event chat")!.outside).toBe(true);
    expect(restored.find((task) => task.title === "First conversation")).not.toHaveProperty("outside");
  });

  it("keeps a chat-app group's conversation and a Bot API thread locked, with who wrote each line there", () => {
    const { store, routines } = fixture();
    const backup = JSON.parse(JSON.stringify(file()));
    backup.bots[0].tasks.push(
      chat("club", "Book club", [
        line("asked", "user", "what are you for?", null, { via: "telegram", relayed: true, writer: "Robin" }),
        line("answered", "bot", "Books.", "asked", { via: "telegram" }),
        line("gone", "bot", "From an app that is gone.", "answered", { via: "slack" as never }),
        line("nameless", "user", "me too", "gone", { via: "telegram", relayed: true, writer: "\uFEFF" }),
      ], { outside: true, chatGroup: { app: "telegram", chatId: "-100200" } }),
      chat("api", "From the API", [], { outside: true, botApi: true }),
    );
    const restored = importTeamBackup(store, routines, backup, selection());
    const tasks = store.tasks(restored.bots.find((bot) => bot.name === "Mira 2")!.id);
    const club = tasks.find((task) => task.title === "Book club")!;
    expect(club).toMatchObject({ outside: true, chatGroup: { app: "telegram", chatId: "-100200" } });
    expect(tasks.find((task) => task.title === "From the API")).toMatchObject({ outside: true, botApi: true });
    const [asked, answered, gone, nameless] = store.messagesFor(club.threadId);
    expect(asked).toMatchObject({ via: "telegram", relayed: true, sender: { name: "Robin" } });
    expect(answered).toMatchObject({ via: "telegram" });
    expect(gone).not.toHaveProperty("via");
    expect(nameless).toMatchObject({ text: "me too", relayed: true });
  });

  it("never names a conversation again that its first message already named", () => {
    const { store, routines } = fixture();
    const backup = file();
    backup.bots[0]!.tasks.push(chat("payroll", "Audit the payroll export", [], { titleFromFirstMessage: true }));
    const restoredBot = importTeamBackup(store, routines, backup, selection()).bots.find((bot) => bot.name === "Mira 2")!;
    const restored = restoredBot.tasks!.find((task) => task.title === "Audit the payroll export")!;
    store.renameTask(restoredBot.id, restored.threadId, UNTITLED_TASK);
    expect(store.titleTaskFromFirstMessage(restoredBot.id, "A later message", restored.threadId)).toBeNull();
    expect(restoredBot.tasks!.find((task) => task.title === "First conversation")).not.toHaveProperty("titleFromFirstMessage");
  });

  it.each(["unknown-version", "duplicate-bot", "cycle", "dangling-task", "duplicate-chief", "oversized-soul"])("rejects %s before any writes", (corruption) => {
    const { store, routines } = fixture();
    const backup = file();
    const before = readFileSync(join(DATA_DIR, "bots.json"), "utf8");
    const source = backup.bots[0]!;
    if (corruption === "unknown-version") Object.assign(backup, { version: 2 });
    if (corruption === "duplicate-bot") backup.bots.push(source);
    if (corruption === "cycle") source.tasks[0].messages[0].parentId = source.tasks[0].messages[0].id;
    if (corruption === "dangling-task") source.activeTask = "missing";
    if (corruption === "duplicate-chief") Object.assign(backup.bots[1]!, { chiefOfStaff: true, section: "Operations" });
    if (corruption === "oversized-soul") source.soul = "🐭".repeat(6_001);
    expect(() => importTeamBackup(store, routines, backup, selection())).toThrow("Invalid backup");
    expect(readFileSync(join(DATA_DIR, "bots.json"), "utf8")).toBe(before);
  });

  it("accepts backups without soul and enforces its UTF-8 byte cap", () => {
    const { store, routines } = fixture();
    const backup = file();
    delete backup.bots[0]!.soul;
    expect(importTeamBackup(store, routines, backup, selection()).bots.every((bot) => bot.soul === "")).toBe(true);
    backup.bots[0].soul = "🐭".repeat(6_000);
    expect(parseTeamBackup(backup).bots[0].soul).toBe(backup.bots[0].soul);
    backup.bots[0].soul += "!";
    expect(() => parseTeamBackup(backup)).toThrow("24000 bytes");
  });

  it("strips injected permissions, IDs and live actions from untrusted files", () => {
    const { store, routines, chief } = fixture();
    const backup = file();
    const source = backup.bots[0]!;
    Object.assign(source, { id: chief.id, threadId: chief.threadId, cwd: "/tmp", composio: true, approvalMode: "full", autoApprove: true, alwaysAllow: ["Bash"], browser: true, computer: "local", resumeCursors: { fixture: "secret-session" } });
    Object.assign(source.tasks[0].messages[0], { kind: "options", queued: true, card: { requestId: "live-approval" }, attachments: [{ path: "/etc/passwd" }] });
    const imported = importTeamBackup(store, routines, backup, selection()).bots.find((bot) => bot.name === "Mira 2")!;
    expect(imported.id).not.toBe(chief.id);
    expect(imported.threadId).not.toBe(chief.threadId);
    expect(imported.approvalMode).toBeUndefined();
    expect(imported).not.toHaveProperty("cwd");
    expect(imported).not.toHaveProperty("alwaysAllow");
    expect(approvalModeFor(imported)).toBe("full");
    expect(JSON.stringify([imported, store.messagesFor(imported.threadId)])).not.toMatch(/live-approval|secret-session|\/etc\/passwd/);
  });

  it("rolls back fresh bots and transcripts after a late failure", () => {
    const { store, routines, chief } = fixture();
    const onDisk = () => {
      const reloaded = new Store(selection);
      return { bots: reloaded.bots, sections: reloaded.sections, messages: reloaded.messagesFor(chief.threadId) };
    };
    const before = onDisk();
    const write = vi.spyOn(routines, "create").mockImplementationOnce(() => { throw new Error("fixture disk failure"); });
    expect(() => importTeamBackup(store, routines, file(), selection())).toThrow("fixture disk failure");
    write.mockRestore();
    expect(onDisk()).toEqual(before);
  });

  it("refuses to populate a thread that already has history", () => {
    const { store, chief } = fixture();
    const before = structuredClone(store.messagesFor(chief.threadId));
    expect(() => store.importTranscript(chief.threadId, [], null)).toThrow("existing conversation");
    expect(store.messagesFor(chief.threadId)).toEqual(before);
  });

  it("also rolls back a creation that throws before returning its new record", () => {
    const { store, routines } = fixture();
    const beforeSections = [...store.sections];
    const before = structuredClone(store.bots);
    const create = store.createBot.bind(store);
    const fail = vi.spyOn(store, "createBot").mockImplementationOnce((...args) => {
      create(...args);
      throw new Error("creation failed before returning");
    });
    expect(() => importTeamBackup(store, routines, file(), selection())).toThrow("creation failed");
    fail.mockRestore();
    expect(store.bots).toEqual(before);
    expect(new Store(selection).bots.map((bot) => bot.id)).toEqual(before.map((bot) => bot.id));
    expect(new Store(selection).sections).toEqual(beforeSections);
  });

  it("brings a Chief in as Chief only into a workspace that has none", () => {
    const { store, routines, otherChief } = fixture();
    store.setChiefOfStaff(null);
    const imported = importTeamBackup(store, routines, file(), selection());
    const ava = imported.bots.find((bot) => bot.name === "Ava 2")!;
    expect(ava.chiefOfStaff).toBe(true);
    expect(store.bot(otherChief.id)?.chiefOfStaff).toBe(false);
    expect(new Store(selection).bots.filter((bot) => bot.chiefOfStaff).map((bot) => bot.id)).toEqual([ava.id]);
  });
});
