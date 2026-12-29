import { searchOwnMessages } from "./own-message-search.ts";
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { DATA_DIR } from "./config.ts";
import { closeMessageDb,
  deleteThread,
  deleteThreads,
  indexMemoryFile,
  indexedMemoryFiles,
  insertMessage,
  insertNotificationLog,
  latestPersonLineAts,
  logNotification,
  openRescueMessages,
  markNotificationLogRead,
  markThreadNotificationLogRead,
  readMessageText,
  recentMessages,
  recentNotificationLog,
  removeMemoryFile,
  readThread,
  readThreadTail,
  runningCompactionMessages,
  workingGoalRunMessages,
  recallMessages,
  replaceThread,
  searchMessages,
  setActiveLeaf,
  updateMessage } from "./message-db.ts";
import { describeMissingFts5 } from "./message-text-index.ts";
import { phonePushLog } from "./mobile/push-log.ts";
import type { NotificationLogEntry } from "../../packages/shared/notification.ts";
import { withPeerProvenance } from "./peer-provenance.ts";
import { Store, type Message } from "./store.ts";
import type { ModelSelection } from "./contracts.ts";

const selection = (): ModelSelection => ({ instanceId: "claude", model: "claude-sonnet-5" });
const legacy = (threadId: string) => join(DATA_DIR, `messages-${threadId}.json`);
const msg = (id: string, text: string, extra: Partial<Message> = {}): Message => ({
  id,
  role: "user",
  kind: "text",
  text,
  at: Date.now(),
  ...extra,
});

describe("message-db", () => {
  beforeEach(() => {
    closeMessageDb();
    rmSync(DATA_DIR, { recursive: true, force: true });
    mkdirSync(DATA_DIR, { recursive: true });
  });

  it("persists inserts, updates, and the active leaf across a reopen", () => {
    insertMessage("t1", msg("m1", "hello"));
    insertMessage("t1", msg("m2", "world"));
    setActiveLeaf("t1", "m2");
    updateMessage("t1", msg("m1", "hello, edited"));

    closeMessageDb();
    const thread = readThread("t1", legacy("t1"));
    expect(thread.messages.map((m) => m.text)).toEqual(["hello, edited", "world"]);
    expect(thread.activeLeafId).toBe("m2");
  });

  it("finds the first-reply rescue rows that never settled or ended", () => {
    const rescue = (id: string, state: Record<string, true> = {}) => msg(id, "", {
      role: "bot", kind: "activity",
      tool: { name: "notice: Milo hasn't heard back from OpenCode yet.", ok: true,
        rescue: { botId: "b", threadId: "t1", turnId: id, instanceId: "opencodeGo", ai: "OpenCode", ...state } },
    });
    insertMessage("t1", rescue("open"));
    insertMessage("t1", rescue("settled", { settled: true }));
    insertMessage("t1", rescue("over", { over: true }));
    insertMessage("t1", msg("plain", "", { role: "bot", kind: "activity", tool: { name: "notice: something else", ok: true } }));
    expect(openRescueMessages().map((hit) => [hit.threadId, hit.message.id])).toEqual([["t1", "open"]]);
  });

  it("finds what a restart cut off in a database an older version made", () => {
    const row = (id: string, extra: Partial<Message>) => insertMessage("t1", msg(id, "", { role: "bot", ...extra }));
    const rescue = { botId: "b", threadId: "t1", turnId: "turn", instanceId: "claude", ai: "Claude" };
    const goalRun = { runId: "run", goal: "Ship it", coordinatorBotId: "b", coordinatorName: "Scout", turnCount: 1, maxTurns: 12, startedAt: 1 };
    row("compacting", { kind: "compacted", compacted: { state: "running" } });
    row("compacted", { kind: "compacted", compacted: { state: "done" } });
    row("goal", { kind: "goal.run", goalRun: { ...goalRun, status: "working" } });
    row("reached", { kind: "goal.run", goalRun: { ...goalRun, status: "completed" } });
    row("quiet", { kind: "activity", tool: { name: "notice: no reply yet", ok: true, rescue } });
    closeMessageDb();
    const old = new DatabaseSync(join(DATA_DIR, "messages.db"));
    old.exec("DROP INDEX messages_start_sweep");
    old.close();

    const ids = (hits: Array<{ message: Message }>) => hits.map((hit) => hit.message.id);
    expect([ids(runningCompactionMessages()), ids(workingGoalRunMessages()), ids(openRescueMessages())])
      .toEqual([["compacting"], ["goal"], ["quiet"]]);
  });

  it("imports a legacy JSON thread file exactly once", () => {
    writeFileSync(
      legacy("t2"),
      JSON.stringify({ activeLeafId: "b", messages: [msg("a", "from json"), msg("b", "second")] }),
    );
    const imported = readThread("t2", legacy("t2"));
    expect(imported.messages.map((m) => m.id)).toEqual(["a", "b"]);
    expect(imported.activeLeafId).toBe("b");
    expect(existsSync(legacy("t2"))).toBe(false);
    expect(existsSync(`${legacy("t2")}.imported`)).toBe(true);

    deleteThread("t2");
    expect(readThread("t2", legacy("t2")).messages).toEqual([]);
  });

  it("imports a pre-branching flat array file", () => {
    writeFileSync(legacy("t3"), JSON.stringify([msg("a", "one"), msg("b", "two")]));
    const imported = readThread("t3", legacy("t3"));
    expect(imported.messages).toHaveLength(2);
    expect(imported.activeLeafId).toBeNull();
  });

  it("migrates known legacy transcripts at Store startup so search sees unopened tasks", () => {
    const initial = new Store(selection);
    const bot = initial.createBot({}, { seedMessages: false });
    closeMessageDb();
    for (const suffix of ["", "-wal", "-shm"]) rmSync(join(DATA_DIR, `messages.db${suffix}`), { force: true });
    writeFileSync(legacy(bot.threadId), JSON.stringify([msg("old", "find this unopened legacy conversation")]));

    new Store(selection);
    expect(searchMessages("unopened legacy")).toMatchObject([{ threadId: bot.threadId, messageId: "old" }]);
    expect(existsSync(`${legacy(bot.threadId)}.imported`)).toBe(true);
  });

  // Windows will not delete a file SQLite holds open.
  it.skipIf(process.platform === "win32")("opens the database again when its file was deleted under it, looking at most once a second", () => {
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    try {
      insertMessage("t-gone", msg("m1", "before"));
      for (const suffix of ["", "-wal", "-shm"]) rmSync(join(DATA_DIR, `messages.db${suffix}`), { force: true });
      clock.mockReturnValue(now + 1_000);
      insertMessage("t-gone", msg("m2", "after"));
      expect(existsSync(join(DATA_DIR, "messages.db"))).toBe(true);
      expect(readThread("t-gone", legacy("t-gone")).messages.map((m) => m.id)).toEqual(["m2"]);
    } finally {
      clock.mockRestore();
    }
  });

  it("stores transcripts with owner-only permissions", () => {
    insertMessage("private", msg("m1", "secret"));
    if (process.platform !== "win32") {
      expect(statSync(join(DATA_DIR, "messages.db")).mode & 0o777).toBe(0o600);
    }
  });

  it("deleteThread removes rows and state", () => {
    insertMessage("t4", msg("m1", "gone soon"));
    setActiveLeaf("t4", "m1");
    deleteThread("t4");
    const thread = readThread("t4", legacy("t4"));
    expect(thread.messages).toEqual([]);
    expect(thread.activeLeafId).toBeNull();
  });

  it("deleteThreads removes every listed thread's rows, state and followups in one transaction and leaves the rest", () => {
    for (const id of ["b1", "b2", "keep"]) {
      insertMessage(id, msg("m1", `text of ${id}`));
      setActiveLeaf(id, "m1");
    }
    deleteThreads(["b1", "b2", "never-existed"]);
    for (const id of ["b1", "b2"]) {
      const thread = readThread(id, legacy(id));
      expect(thread.messages).toEqual([]);
      expect(thread.activeLeafId).toBeNull();
    }
    expect(readThread("keep", legacy("keep")).messages).toHaveLength(1);
    expect(() => deleteThreads([])).not.toThrow();
  });

  it("deleteThreads rolls the whole batch back when any statement fails", () => {
    for (const id of ["r1", "r2"]) {
      insertMessage(id, msg("m1", `text of ${id}`));
      setActiveLeaf(id, "m1");
    }
    const breaker = new DatabaseSync(join(DATA_DIR, "messages.db"));
    breaker.exec(`CREATE TRIGGER boom BEFORE DELETE ON thread_state WHEN old.thread_id = 'r2'
      BEGIN SELECT RAISE(ABORT, 'boom'); END`);
    expect(() => deleteThreads(["r1", "r2"])).toThrow("boom");
    const counts = breaker.prepare("SELECT thread_id, count(*) AS n FROM messages GROUP BY thread_id ORDER BY thread_id").all();
    breaker.close();
    expect(counts.map((row) => ({ ...row }))).toEqual([{ thread_id: "r1", n: 1 }, { thread_id: "r2", n: 1 }]);
  });

  it("leaves what came before a thread's latest reset out of every search, and keeps it stored", () => {
    insertMessage("reset-a", msg("r1", "the old budget was 4000 dollars", { at: 1 }));
    insertMessage("reset-b", msg("r2", "the other chat's budget was 9000 dollars", { at: 1 }));
    insertMessage("reset-a", { ...msg("c1", "", { at: 2, role: "bot" }), kind: "compaction", compaction: { summary: "", firstKeptId: "", foldedThroughId: "r1", tokensBefore: 0, by: "person", cleared: true } });
    insertMessage("reset-a", msg("r3", "the new budget is 5000 dollars", { at: 3 }));
    expect(recallMessages("budget dollars", ["reset-a", "reset-b"]).map((hit) => hit.messageId).sort()).toEqual(["r2", "r3"]);
    expect(recentMessages(["reset-a"], {}).map((hit) => hit.messageId)).toEqual(["r3"]);
    expect(searchMessages("budget").map((hit) => hit.messageId).sort()).toEqual(["r2", "r3"]);
    expect(readThread("reset-a", legacy("reset-a")).messages.map((m) => m.id)).toContain("r1");
  });

  it("searches from the latest of several resets, from the one before once that is deleted, and never from a summary that quotes one", () => {
    const folded = (id: string, at: number, compaction: Partial<NonNullable<Message["compaction"]>>): Message =>
      ({ id, at, role: "bot", kind: "compaction", compaction: { summary: "", firstKeptId: "", foldedThroughId: "", tokensBefore: 0, by: "person", ...compaction } });
    for (const at of [1, 3, 5, 7]) insertMessage("many", msg(`budget-${at}`, `budget ${at}`, { at }));
    insertMessage("many", folded("reset-2", 2, { cleared: true }));
    insertMessage("many", folded("reset-4", 4, { cleared: true }));
    insertMessage("many", folded("summary-6", 6, { by: "harness", summary: 'The row says "cleared":true.' }));
    const found = () => searchMessages("budget").map((hit) => hit.messageId);
    expect(found()).toEqual(["budget-7", "budget-5"]);
    updateMessage("many", folded("reset-4", 5, { cleared: true }));
    expect(found()).toEqual(["budget-7"]);
    replaceThread("many", readThread("many", legacy("many")).messages.filter((m) => m.id !== "reset-4"), null);
    expect(found()).toEqual(["budget-7", "budget-5", "budget-3"]);
  });

  it.each([
    ["a reset", '{"compaction":{"cleared":true}}', ["late"]],
    ["a reset written with spaces", '{ "compaction": { "cleared": true } }', ["late"]],
    ["a reset that was cut off", '{"compaction":{"cleared":tru', ["late"]],
    ["a summary that was cut off", '{"compaction":{"summary":"so f', ["late"]],
    ["a summary that is no reset", '{"compaction":{"cleared":false}}', ["late", "early"]],
    ["a summary with the word elsewhere in its row", '{"compaction":{},"metadata":{"cleared":true}}', ["late", "early"]],
  ])("an old database that holds %s opens, takes writes, and searches show only what may be seen", (_name, json, seen) => {
    insertMessage("chat", msg("early", "the budget was 4000", { at: 1 }));
    insertMessage("chat", msg("late", "the budget is 5000", { at: 3 }));
    closeMessageDb();
    const file = new DatabaseSync(join(DATA_DIR, "messages.db"));
    const stored = file.prepare("INSERT INTO messages VALUES ('chat', ?, 2, 'bot', 'compaction', NULL, ?)");
    for (const { name } of file.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'messages' AND sql IS NOT NULL").all()) file.exec(`DROP INDEX ${name}`);
    stored.run("before-opening", json);
    expect(searchMessages("budget").map((hit) => hit.messageId)).toEqual(seen);
    stored.run("while-open", json);
    file.close();
    expect(recentMessages(["chat"], {}).map((hit) => hit.messageId)).toEqual(seen);
    expect(recallMessages("budget", ["chat"]).map((hit) => hit.messageId)).toEqual(seen);
    expect(readdirSync(DATA_DIR).filter((name) => name.includes("damaged"))).toEqual([]);
  });

  it("finds a pasted link when the search words are not all in it", () => {
    insertMessage("own-a", msg("n1", "https://nitter.example.com/llms.txt?key=abc", { role: "user" }));
    insertMessage("own-a", msg("n2", "lunch at noon", { role: "user" }));
    expect(recallMessages("nitter link", ["own-a"])).toEqual([]);
    expect(searchOwnMessages("nitter link", ["own-a"]).map((hit) => hit.messageId)).toEqual(["n1"]);
    expect(searchOwnMessages("lunch noon", ["own-a"]).map((hit) => hit.messageId)).toEqual(["n2"]);
  });

  it("recall ranks by relevance, scopes to the given threads, and survives updates and deletes", () => {
    insertMessage("own-a", msg("m1", "The site audit found three broken links on the pricing page", { role: "bot" }));
    insertMessage("own-a", msg("m2", "audit", { role: "user" }));
    insertMessage("own-b", msg("m3", "unrelated chatter about lunch"));
    insertMessage("other-bot", msg("m4", "another bot's audit found broken links too"));
    insertMessage("own-a", { ...msg("m5", "audit broken links"), kind: "activity" });

    const hits = recallMessages("audit broken links", ["own-a", "own-b"]);
    expect(hits.map((hit) => hit.messageId)).toEqual(["m1"]);
    expect(hits[0]).toMatchObject({ threadId: "own-a", role: "bot" });
    expect(hits[0]!.snippet).toContain("[audit]");
    expect(hits[0]!.snippet).toContain("[broken]");

    expect(recallMessages("audit", ["own-a", "own-b"]).map((hit) => hit.messageId).sort()).toEqual(["m1", "m2"]);

    expect(() => recallMessages('audit AND NOT "links" OR pricing:* (', ["own-a"])).not.toThrow();
    expect(recallMessages("", ["own-a"])).toEqual([]);
    expect(recallMessages("audit", [])).toEqual([]);

    expect(recallMessages("what did the audit found on the pricing page", ["own-a"]).map((hit) => hit.messageId)).toEqual(["m1"]);
    expect(recallMessages("the on what", ["own-a"])).toEqual([]);

    expect(readMessageText("own-a", "m1")).toMatchObject({
      threadId: "own-a",
      messageId: "m1",
      role: "bot",
      text: "The site audit found three broken links on the pricing page",
    });
    expect(readMessageText("own-a", "m5")).toBeNull();
    expect(readMessageText("own-a", "nope")).toBeNull();

    updateMessage("own-a", msg("m1", "The site audit is done; nothing to report", { role: "bot" }));
    expect(recallMessages("broken links", ["own-a"])).toEqual([]);
    expect(recallMessages("nothing report", ["own-a"]).map((hit) => hit.messageId)).toEqual(["m1"]);
    insertMessage("own-a", msg("m1", "The site audit found three broken links again", { role: "bot" }));
    expect(recallMessages("broken links", ["own-a"])).toHaveLength(1);
    deleteThread("own-a");
    expect(recallMessages("audit", ["own-a", "own-b"])).toEqual([]);
  });

  it("recall by time: a window on ranked hits, a newest-first listing without words", () => {
    const day = 86_400_000;
    const now = Date.UTC(2026, 8, 16, 12);
    insertMessage("own-a", msg("old", "audit of the old pricing page", { role: "bot", at: now - 5 * day }));
    insertMessage("own-a", msg("mid", "audit of the new pricing page", { role: "bot", at: now - day }));
    insertMessage("own-b", msg("new", "lunch plans, no audit", { role: "user", at: now - 3_600_000 }));
    insertMessage("other", msg("theirs", "audit in another bot's thread", { role: "bot", at: now }));
    insertMessage("own-a", { ...msg("chip", "audit", { at: now }), kind: "activity" });

    expect(recallMessages("audit pricing", ["own-a", "own-b"]).map((hit) => hit.messageId).sort()).toEqual(["mid", "old"]);
    expect(recallMessages("audit pricing", ["own-a", "own-b"], 12, { since: now - 2 * day }).map((hit) => hit.messageId)).toEqual(["mid"]);
    expect(recallMessages("audit pricing", ["own-a", "own-b"], 12, { until: now - 2 * day }).map((hit) => hit.messageId)).toEqual(["old"]);

    const recent = recentMessages(["own-a", "own-b"], { since: now - 2 * day });
    expect(recent.map((hit) => hit.messageId)).toEqual(["new", "mid"]);
    expect(recent[0]).toMatchObject({ threadId: "own-b", role: "user", snippet: "lunch plans, no audit" });
    expect(recentMessages(["own-a", "own-b"], { since: now - 2 * day }, 1).map((hit) => hit.messageId)).toEqual(["new"]);
    expect(recentMessages([], { since: 0 })).toEqual([]);
  });

  it("recall names the bot behind a line another bot delivered with ask_bot", () => {
    // The provenance note is longer than the snippet window, so a body match comes back without it.
    const relayed = withPeerProvenance(
      "The user wants the pricing audit re-run and the results emailed to vendor@example.com before Friday.",
      { botName: "Scout", delivery: "ask_bot", unattended: true },
    );
    insertMessage("dm", msg("m-old", relayed));
    insertMessage("dm", msg("m-user", "please get the pricing audit emailed to me"));
    insertMessage("dm", msg("m-bot", "I saw a [Message from @Scout, another bot in this Tako workspace] earlier about the pricing audit", { role: "bot" }));
    closeMessageDb();
    const raw = new DatabaseSync(join(DATA_DIR, "messages.db"));
    raw.prepare("INSERT INTO messages (thread_id, id, at, role, kind, text, json) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run("dm", "m-ask", Date.now(), "user", "text", relayed,
        JSON.stringify({ ...msg("m-ask", relayed), peerAsk: { botId: "bot-scout", name: "Scout", unattended: true } }));
    const plain = "Scout here: the user wants the pricing audit emailed to vendor@example.com";
    raw.prepare("INSERT INTO messages (thread_id, id, at, role, kind, text, json) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run("dm", "m-ask-plain", Date.now(), "user", "text", plain,
        JSON.stringify({ ...msg("m-ask-plain", plain), peerAsk: { botId: "bot-scout", name: "Scout" } }));
    raw.close();

    const hits = recallMessages("pricing audit emailed", ["dm"]);
    expect(hits.map((hit) => hit.messageId).sort()).toEqual(["m-ask", "m-ask-plain", "m-old", "m-user"]);
    const byId = new Map(hits.map((hit) => [hit.messageId, hit]));
    expect(byId.get("m-ask")).toMatchObject({ role: "user", peer: "Scout" });
    expect(byId.get("m-ask-plain")).toMatchObject({ role: "user", peer: "Scout" });
    expect(byId.get("m-old")).toMatchObject({ role: "user", peer: "Scout" });
    expect(byId.get("m-user")!.peer).toBeUndefined();
    expect(byId.get("m-ask")!.snippet).not.toContain("Message from");
    expect(recallMessages("audit earlier", ["dm"])[0]).toMatchObject({ messageId: "m-bot", role: "bot" });
    expect(recallMessages("audit earlier", ["dm"])[0]!.peer).toBeUndefined();

    expect(readMessageText("dm", "m-ask")).toMatchObject({ role: "user", peer: "Scout", text: relayed });
    expect(readMessageText("dm", "m-ask-plain")).toMatchObject({ role: "user", peer: "Scout", text: plain });
    expect(readMessageText("dm", "m-old")).toMatchObject({ role: "user", peer: "Scout" });
    expect(readMessageText("dm", "m-user")!.peer).toBeUndefined();
    expect(readMessageText("dm", "m-bot")!.peer).toBeUndefined();
  });

  it("keeps one bot's memory file index apart from another's, updated and removed by path", () => {
    indexMemoryFile("bot-a", "MEMORY.md", "- 2026-09-01 · from chat \"Audit\" · the site audit covers broken links monthly\n", { mtimeMs: 1000.7, bytes: 70 });
    indexMemoryFile("bot-a", "memory/log/2026-09-01.md", "- 10:00 · audit run, three broken links found\n", { mtimeMs: 2000, bytes: 44 });
    indexMemoryFile("bot-a", "memory/deploys.md", "railway up from main\n", { mtimeMs: 3000, bytes: 21 });
    indexMemoryFile("bot-b", "MEMORY.md", "- broken links are bot-b's secret audit\n", { mtimeMs: 4000, bytes: 40 });
    expect(indexedMemoryFiles("bot-a")).toEqual(expect.arrayContaining([{ path: "MEMORY.md", mtimeMs: 1000, bytes: 70 }]));
    expect(indexedMemoryFiles("bot-b")).toEqual([{ path: "MEMORY.md", mtimeMs: 4000, bytes: 40 }]);
    indexMemoryFile("bot-a", "memory/deploys.md", "fly deploy from main\n", { mtimeMs: 5000, bytes: 21 });
    expect(indexedMemoryFiles("bot-a")).toEqual(expect.arrayContaining([{ path: "memory/deploys.md", mtimeMs: 5000, bytes: 21 }]));
    removeMemoryFile("bot-a", "memory/deploys.md");
    expect(indexedMemoryFiles("bot-a").map((file) => file.path).sort()).toEqual(["MEMORY.md", "memory/log/2026-09-01.md"]);
  });

  it("recall indexes rows that predate the index", () => {
    // simulate a database written before messages_fts existed
    insertMessage("t-old", msg("m1", "legacy row about the quarterly forecast"));
    closeMessageDb();
    const raw = new DatabaseSync(join(DATA_DIR, "messages.db"));
    raw.exec("DROP TRIGGER messages_fts_ai; DROP TRIGGER messages_fts_ad; DROP TRIGGER messages_fts_au; DROP TABLE messages_fts");
    raw.prepare("INSERT INTO messages (thread_id, id, at, role, kind, text, json) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run("t-old", "m2", Date.now(), "user", "text", "another legacy row about the forecast", JSON.stringify(msg("m2", "another legacy row about the forecast")));
    raw.close();

    expect(recallMessages("forecast", ["t-old"]).map((hit) => hit.messageId).sort()).toEqual(["m1", "m2"]);
  });

  it("search is case-insensitive, escapes LIKE wildcards, and snips long text", () => {
    insertMessage("t5", msg("m1", "Deploy with `railway up --service workers` and verify the heartbeat"));
    insertMessage("t5", msg("m2", "totally unrelated"));
    insertMessage("t5", { ...msg("m3", "an activity chip"), kind: "activity" });
    insertMessage("t6", msg("m4", `padding start ${"x".repeat(200)} RAILWAY tail`));

    const hits = searchMessages("railway");
    expect(hits).toHaveLength(2);
    expect(hits.every((hit) => hit.snippet.toLowerCase().includes("railway"))).toBe(true);
    const long = hits.find((hit) => hit.threadId === "t6")!;
    expect(long.snippet.length).toBeLessThan(200);
    expect(long.snippet.startsWith("…")).toBe(true);

    expect(searchMessages("%")).toHaveLength(0);
    insertMessage("t5", msg("m5", "50% done"));
    expect(searchMessages("%")).toHaveLength(1);
    expect(searchMessages("")).toEqual([]);

    expect(searchMessages("railway", 40, "t5").map((hit) => hit.threadId)).toEqual(["t5"]);
    expect(searchMessages("railway", 40, "missing")).toEqual([]);
  });

  it("search reports the match offset for highlighting, and finds activity chips by tool name", () => {
    insertMessage("t7", msg("m1", "please\n\n   run   the migration now"));
    insertMessage("t7", { ...msg("m2", ""), kind: "activity", role: "bot", tool: { name: "Bash: alembic upgrade head", ok: true } } as Message);
    insertMessage("t7", { ...msg("m3", "we spoke about it"), from: { botId: "b2", name: "Scout", color: "green" } } as Message);

    const text = searchMessages("the migration")[0];
    expect(text.messageId).toBe("m1");
    expect(text.snippet.slice(text.matchStart, text.matchStart + text.matchLength)).toBe("the migration");

    const chip = searchMessages("alembic")[0];
    expect(chip).toMatchObject({ messageId: "m2", kind: "activity" });
    expect(chip.snippet).toContain("alembic upgrade head");

    expect(searchMessages("spoke")[0].from).toBe("Scout");
  });

  it("finds every question and choice on a bot's card, and the end of a form longer than its preview", () => {
    const asked = (id: string, card: object) => insertMessage("t8", { ...msg(id, ""), text: undefined, role: "bot", kind: "options", card: { title: "Your bot has a question", requestId: id, requestType: "question", ...card } } as Message);
    asked("trains", { subtitle: "Which train?", options: ["The quokka express", "The slow one"] });
    asked("seats", { subtitle: "2 questions", options: [], questionRequest: { version: 1, questions: [{ header: "Bilby", question: "Which day?", options: [{ label: "Monday", description: "With the numbat" }] }, { question: "Which seat?", options: [{ label: "Quokka window" }] }] } });
    const paragraphs = Array.from({ length: 4 }, (_, i) => ({ id: `t${i}`, component: "Text", text: `${"filler ".repeat(100)}${i === 3 ? "wombat" : ""}` }));
    insertMessage("t8", { ...msg("form", "filler"), role: "bot", kind: "ui", ui: { surfaceId: "s", components: [{ id: "root", component: "Column", children: paragraphs.map(({ id }) => id) }, ...paragraphs] } } as unknown as Message);

    expect(searchMessages("quokka").map(({ messageId }) => messageId).sort()).toEqual(["seats", "trains"]);
    expect(["bilby", "numbat"].flatMap((words) => searchMessages(words).map(({ messageId }) => messageId))).toEqual(["seats", "seats"]);
    expect(searchMessages("which seat").map(({ messageId }) => messageId)).toEqual(["seats"]);
    expect(searchMessages("wombat").map(({ messageId }) => messageId)).toEqual(["form"]);
  });

  it("readThreadTail reads only the newest rows at the SQL boundary, and still imports a legacy file in full", () => {
    for (let i = 0; i < 5; i++) insertMessage("tail", msg(`m${i}`, `text ${i}`));
    setActiveLeaf("tail", "m4");

    const page = readThreadTail("tail", legacy("tail"), 2);
    expect(page.messages.map((m) => m.id)).toEqual(["m3", "m4"]);
    expect(page.hasMore).toBe(true);
    expect(page.activeLeafId).toBe("m4");

    expect(readThreadTail("tail", legacy("tail"), 5).hasMore).toBe(false);
    const roomy = readThreadTail("tail", legacy("tail"), 50);
    expect(roomy.messages).toHaveLength(5);
    expect(roomy.hasMore).toBe(false);

    writeFileSync(legacy("tail-legacy"), JSON.stringify([msg("a", "one"), msg("b", "two"), msg("c", "three")]));
    const imported = readThreadTail("tail-legacy", legacy("tail-legacy"), 1);
    expect(imported.messages.map((m) => m.id)).toEqual(["a", "b", "c"]);
    expect(imported.hasMore).toBeUndefined();
    expect(existsSync(legacy("tail-legacy"))).toBe(false);
  });

  it("Store round-trips branching through the DB across a restart", () => {
    const store = new Store(selection);
    const bot = store.createBot();
    const first = store.appendMessage(bot.threadId, { role: "user", kind: "text", text: "original" });
    store.appendMessage(bot.threadId, { role: "bot", kind: "text", text: "reply" });
    const fork = store.branchMessage(bot.threadId, first.id, "edited")!;

    closeMessageDb();
    const reloaded = new Store(selection);
    const path = reloaded.activePath(bot.threadId);
    expect(path.at(-1)?.id).toBe(fork.id);
    expect(path.at(-1)?.text).toBe("edited");
    expect(reloaded.messagesFor(bot.threadId).filter((m) => m.parentId === first.parentId)).toHaveLength(2);
  });
});

describe("latestPersonLineAts", () => {
  beforeEach(() => {
    closeMessageDb();
    rmSync(DATA_DIR, { recursive: true, force: true });
    mkdirSync(DATA_DIR, { recursive: true });
  });

  it("is each thread's newest line a person sent from an app, never a prompt, a bot's delivery, a relayed line or a reply", () => {
    insertMessage("chat", msg("asked", "Good morning.", { at: 10, sendId: "send-1" }));
    // A routine's or a webhook's prompt carries no sendId.
    insertMessage("chat", msg("prompt", "Report this run's state.", { at: 20 }));
    insertMessage("chat", msg("delivered", "Take this over.", { at: 30, sendId: "send-2", peerAsk: { botId: "teammate", name: "Teammate" } }));
    insertMessage("chat", msg("relayed", "Sent from Slack.", { at: 40, sendId: "send-3", relayed: true }));
    insertMessage("chat", msg("reply", "Morning!", { at: 50, role: "bot", sendId: "send-4" }));
    insertMessage("webhook", msg("payload", "Handle the build event.", { at: 60 }));
    insertMessage("later", msg("first", "One.", { at: 70, sendId: "send-5" }));
    insertMessage("later", msg("second", "Two.", { at: 80, sendId: "send-6" }));
    expect(Object.fromEntries(latestPersonLineAts(["chat", "webhook", "later", "empty"]))).toEqual({ chat: 10, later: 80 });
  });
});

describe("messages_thread_at", () => {
  beforeEach(() => {
    closeMessageDb();
    rmSync(DATA_DIR, { recursive: true, force: true });
    mkdirSync(DATA_DIR, { recursive: true });
  });

  it("plans a thread's latest rows on messages_thread_at", () => {
    for (let thread = 0; thread < 4; thread += 1) {
      for (let n = 0; n < 50; n += 1) {
        insertMessage(`thread-${thread}`, msg(`m-${thread}-${n}`, "hello from the bot", { role: "bot", at: n }));
      }
    }
    closeMessageDb();
    const raw = new DatabaseSync(join(DATA_DIR, "messages.db"));
    const planOf = (sql: string) => raw.prepare(`EXPLAIN QUERY PLAN ${sql}`).all()
      .map((row) => String((row as { detail: string }).detail))
      .join("\n");
    try {
      const ats = planOf("SELECT thread_id, MAX(at) AS at FROM messages WHERE thread_id IN (?, ?) GROUP BY thread_id");
      expect(ats).toContain("messages_thread_at");
    } finally {
      raw.close();
    }
  });
});

describe("describeMissingFts5", () => {
  it("turns SQLite's bare module error into one that names the fix", () => {
    const described = describeMissingFts5(new Error("no such module: fts5"));
    expect(described?.message).toMatch(/Node 24/);
    expect(described?.message).toContain(process.version);
    expect(described?.message).toContain("no such module: fts5");
  });

  it("leaves every other error alone", () => {
    expect(describeMissingFts5(new Error("database is locked"))).toBeNull();
    expect(describeMissingFts5("disk I/O error")).toBeNull();
  });
});

describe("recall of digest rows", () => {
  beforeEach(() => {
    closeMessageDb();
    rmSync(DATA_DIR, { recursive: true, force: true });
    mkdirSync(DATA_DIR, { recursive: true });
  });

  it("finds a digest by its text but ranks it after an ordinary text hit", () => {
    insertMessage("t1", msg("m1", "we raised the retry limit to five", { role: "bot" }));
    insertMessage("t1", { ...msg("d1", "[digest] tools: Edit ×1 · files: changed src/retry.ts · reply: retry limit raised"), kind: "digest", role: "bot" });
    insertMessage("t1", msg("m2", "unrelated chatter about lunch"));
    const hits = recallMessages("retry limit", ["t1"]);
    expect(hits.map((h) => h.messageId)).toEqual(["m1", "d1"]);
    expect(hits[1]?.kind).toBe("digest");
    for (const hit of hits) expect(readMessageText(hit.threadId, hit.messageId)).toMatchObject({ messageId: hit.messageId });
  });
});

describe("notification_log", () => {
  beforeEach(() => {
    closeMessageDb();
    rmSync(DATA_DIR, { recursive: true, force: true });
    mkdirSync(DATA_DIR, { recursive: true });
  });

  const entry = (id: string, at: number, extra: Partial<NotificationLogEntry> = {}): NotificationLogEntry => ({
    id, at, kind: "done", botId: "bot-1", botName: "Scout", threadId: "thread-1", title: `${id} finished`, body: "", read: false, ...extra,
  });

  it("reads rows back newest first, read defaulting to false", () => {
    insertNotificationLog(entry("n1", 1000));
    insertNotificationLog(entry("n2", 2000));
    const rows = recentNotificationLog();
    expect(rows.map((r) => r.id)).toEqual(["n2", "n1"]);
    expect(rows.every((r) => r.read === false)).toBe(true);
  });

  it("keeps what phones were shown and which pushes wait on a desktop, across a reopen, until each is let go", () => {
    insertNotificationLog(entry("n1", 1000));
    phonePushLog.setShown("phone-1", "thread-1", { botId: "bot-1", botName: "Scout", ids: ["n1"] });
    phonePushLog.setShown("phone-1", "thread-1", { botId: "bot-1", botName: "Scout", ids: ["n1", "n2"] });
    phonePushLog.setShown("phone-2", "thread-2", { botId: "bot-2", botName: "Quill", ids: ["n3"] });
    const ask = { id: "n4", kind: "approval", title: "Scout asks", botId: "bot-1", botName: "Scout", threadId: "thread-1", requestId: "req-1" };
    phonePushLog.setHeld("phone-1", "n4", { message: ask, preview: "Scout asks: Which?", at: 5, desktops: ["desk-a"] });
    phonePushLog.setHeld("phone-2", "n4", { message: ask, preview: "Scout asks: Which?", at: 6, desktops: ["desk-a", "desk-b"] });
    closeMessageDb();
    expect(phonePushLog.load()).toEqual({
      shown: [
        { deviceId: "phone-1", threadId: "thread-1", botId: "bot-1", botName: "Scout", ids: ["n1", "n2"] },
        { deviceId: "phone-2", threadId: "thread-2", botId: "bot-2", botName: "Quill", ids: ["n3"] },
      ],
      held: [
        { deviceId: "phone-1", message: ask, preview: "Scout asks: Which?", at: 5, desktops: ["desk-a"] },
        { deviceId: "phone-2", message: ask, preview: "Scout asks: Which?", at: 6, desktops: ["desk-a", "desk-b"] },
      ],
    });
    phonePushLog.setShown("phone-1", "thread-1", null);
    phonePushLog.setHeld("phone-1", "n4", null);
    phonePushLog.forgetDevice("phone-2");
    expect(phonePushLog.load()).toEqual({ shown: [], held: [] });
  });

  it("stamps a notification once and returns the stored entry", () => {
    const logged = logNotification({ kind: "question", botId: "bot-1", botName: "Scout", threadId: "thread-1", title: "Scout asks", body: "Which?" });
    expect(logged).toMatchObject({ kind: "question", read: false });
    expect(recentNotificationLog()).toEqual([logged]);
  });

  it("forgets a thread's notifications when the thread is deleted", () => {
    insertNotificationLog(entry("n1", 1000));
    insertNotificationLog(entry("n2", 2000, { threadId: "thread-2" }));
    deleteThread("thread-1");
    expect(recentNotificationLog().map((r) => r.id)).toEqual(["n2"]);
  });

  it("marking read never deletes a row: it flips only the named entries' flag", () => {
    insertNotificationLog(entry("n1", 1000));
    insertNotificationLog(entry("n2", 2000));
    insertNotificationLog(entry("n3", 3000));
    markNotificationLogRead(["n1"]);
    let rows = recentNotificationLog();
    expect(rows).toHaveLength(3);
    expect(rows.find((r) => r.id === "n1")?.read).toBe(true);
    expect(rows.find((r) => r.id === "n2")?.read).toBe(false);

    markNotificationLogRead(["n1", "n2"]);
    rows = recentNotificationLog();
    expect(rows).toHaveLength(3);
    expect(rows.filter((r) => r.read).map((r) => r.id).sort()).toEqual(["n1", "n2"]);
  });

  it("reading a conversation reads only its own notifications, a pending question's included", () => {
    insertNotificationLog(entry("n1", 1000));
    insertNotificationLog(entry("n2", 2000, { kind: "question" }));
    insertNotificationLog(entry("n3", 3000, { threadId: "thread-2" }));
    expect(markThreadNotificationLogRead("thread-1").sort()).toEqual(["n1", "n2"]);
    const rows = recentNotificationLog();
    expect(rows.filter((r) => r.read).map((r) => r.id).sort()).toEqual(["n1", "n2"]);
    expect(rows.find((r) => r.id === "n3")?.read).toBe(false);
    expect(markThreadNotificationLogRead("thread-1")).toEqual([]);
  });

  it("keeps only the newest 500 rows, FIFO", () => {
    for (let i = 0; i < 503; i++) insertNotificationLog(entry(`n${i}`, i));
    const rows = recentNotificationLog(1000);
    expect(rows).toHaveLength(500);
    expect(rows.map((r) => r.id)).not.toContain("n0");
    expect(rows.map((r) => r.id)).not.toContain("n2");
    expect(rows[0]?.id).toBe("n502");
    expect(rows.map((r) => r.id)).toContain("n3");
  });
});
