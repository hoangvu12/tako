import { afterEach, describe, expect, it } from "vite-plus/test";
import { botWork } from "../../../../scripts/testing/fixtures/bot-work";
import type { Message, OptionCardData } from "@/state/store";
import { loadLocale, setLocale } from "./i18n";
import { eventOf, linesInARow, namingBots, settledCardLine } from "./event-of";

const NOW = Date.UTC(2026, 11, 23, 12);
const { transcripts } = botWork(NOW);
const drawn = (threadId: string, botId: string) => transcripts[threadId]!.flatMap((row) => {
  const line = eventOf(row, { botId });
  return line ? [{ row, line }] : [];
});
const said = (threadId: string, botId: string, has: (row: Message) => boolean) =>
  drawn(threadId, botId).filter(({ row }) => has(row)).map(({ line }) => [line.words, line.ring ? "ring" : line.arrow ? "arrow" : "", line.tone]);

describe("the line a message is drawn as", () => {
  it("says each state of a request in the asking bot's chat, with a ring while it goes and an arrow once it has ended", () => {
    expect(said("otto-chat", "otto", (row) => Boolean(row.botJob))).toEqual([
      ["Messaged Juno", "ring", "quiet"],
      ["Waiting for Juno to come online", "ring", "quiet"],
      ["Messaged Juno", "ring", "quiet"],
      ["Messaged Juno", "ring", "quiet"],
      ["Juno needs your answer", "arrow", "quiet"],
      ["Juno needs your OK", "arrow", "quiet"],
      ["Juno replied", "arrow", "quiet"],
      ["Juno couldn't finish", "arrow", "failed"],
      ["Juno couldn't share the answer", "arrow", "failed"],
      ["You stopped Juno", "arrow", "quiet"],
      ["Stopped Juno", "arrow", "quiet"],
      ["Messaged Juno again", "ring", "quiet"],
    ]);
  });

  it("says the same requests from the working bot's side, and names the person only when the person stopped it", () => {
    expect(said("juno-chat", "juno", (row) => Boolean(row.botJob))).toEqual([
      ["Message from Otto", "ring", "quiet"],
      ["Message from Otto", "ring", "quiet"],
      ["Message from Otto", "ring", "quiet"],
      ["Message from Otto", "ring", "quiet"],
      ["Message from Otto", "ring", "quiet"],
      ["Replied to Otto", "arrow", "quiet"],
      ["Message from Otto", "arrow", "quiet"],
      ["Replied to Otto", "arrow", "quiet"],
      ["You stopped this", "arrow", "quiet"],
      ["Otto stopped this", "arrow", "quiet"],
      ["Message from Otto", "ring", "quiet"],
    ]);
  });

  it("opens the two bots' conversation at the request, or the card's own thread while one waits for the person", () => {
    const opens = drawn("otto-chat", "otto").filter(({ row }) => row.botJob).map(({ line }) => line.opens);
    expect(opens[6]).toEqual({ kind: "dm", withBotId: "juno", at: { jobId: "job-7" } });
    expect(opens[5]).toEqual({ kind: "thread", botId: "juno", threadId: "juno-drafts", messageId: "drafts-permission", name: "Juno" });
  });

  it("says what happened to each subagent", () => {
    expect(said("otto-chat", "otto", (row) => Boolean(row.opened))).toEqual([
      ["Opened subagent Label inboxes", "ring", "quiet"],
      ["Opened subagent Build the Windows installer on Laptop", "ring", "quiet"],
      ["Collect the numbers finished", "arrow", "quiet"],
      ["Sort the receipts couldn't finish", "arrow", "failed"],
      ["You stopped Compare the two quotes", "arrow", "quiet"],
      ["Stopped Rewrite the footer", "arrow", "quiet"],
    ]);
  });

  it("says what the app itself did in the app's own words, without the clock times", () => {
    const withoutTime = (words: string) => words.replace(/ \d{1,2}:\d{2}.*$/, " …");
    expect(drawn("otto-chat", "otto").filter(({ row }) => row.event).map(({ line }) => [withoutTime(line.words), line.ring ? "ring" : "", line.tone])).toEqual([
      ["Waiting for the computer", "ring", "quiet"],
      ["Waited 3 min for the computer", "", "quiet"],
      ["Stopped waiting for the computer", "", "quiet"],
      ["Waiting for the browser", "ring", "quiet"],
      ["Waited 1 min for the browser", "", "quiet"],
      ["Stopped waiting for the browser", "", "quiet"],
      ["Switched to Codex until …", "", "quiet"],
      ["Switched to Claude Opus 5.6", "", "quiet"],
      ["Codex answered instead", "", "quiet"],
      ["Claude is still at its limit", "", "failed"],
      ["Couldn't continue", "", "failed"],
      ["Trying again", "ring", "quiet"],
      ["Reconnected", "", "quiet"],
      ["Paused at 3 of 50", "ring", "quiet"],
      ["Added app Linear", "", "quiet"],
      ["Updated app Linear", "", "quiet"],
      ["Removed app Linear", "", "quiet"],
      ["Paused routine Morning summary", "", "quiet"],
      ["Stopped routine Morning summary", "", "quiet"],
      ["Routine Tickets for Friday is done", "", "quiet"],
      ["Routine Price of the kettle couldn't check", "", "quiet"],
      ["Learned a job: “Start a game with an account”", "", "quiet"],
      ["Used a job it knows: “Start a game with an account”", "", "quiet"],
      ["Shares a name with Sam", "", "quiet"],
      ["Answered Juno for you", "", "quiet"],
    ]);
  });

  it("turns a row from before requests had one line each into the same line, opening the conversation at its time", () => {
    const old: Message = {
      id: "old", role: "bot", kind: "activity", at: NOW - 5_000_000,
      threadRef: { botId: "juno", threadId: "juno-before", title: "@Otto · work" },
      handoff: { phase: "sent", from: { botId: "otto", name: "Otto", color: "orange" }, to: { botId: "juno", name: "Juno", color: "teal" } },
      tool: { name: "Asked Juno to find the blue paint", ok: true },
    } as Message;
    expect(eventOf(old, { botId: "otto" })).toMatchObject({ words: "Messaged Juno", ring: false, arrow: true, opens: { kind: "dm", withBotId: "juno", at: { time: old.at } } });
    const answered: Message = {
      ...old, id: "answered", from: { botId: "juno", name: "Juno", color: "teal" }, roomRequest: { id: "as_1", phase: "result" },
      threadRef: { ...old.threadRef!, device: "Desk" }, tool: { name: "Juno replied", ok: true },
    } as Message;
    expect(eventOf(answered, { botId: "otto" })).toMatchObject({ words: "Juno replied", arrow: true, opens: { kind: "dm", withBotId: "juno" } });
  });
});

describe("a retried thread of another bot", () => {
  it("opens that thread, not the two bots' conversation", () => {
    const retried = { id: "r", role: "bot", kind: "activity", at: NOW, threadRef: { botId: "juno", threadId: "t1", title: "Blue paint" }, tool: { name: "Retried Juno's thread #Blue paint", ok: true } } as Message;
    expect(eventOf(retried, { botId: "otto" })).toMatchObject({ words: "Retried Juno's thread #Blue paint", opens: { kind: "thread", botId: "juno", threadId: "t1" } });
  });
});

describe("lines of one kind that stand in a row", () => {
  it("are said once, by name for two bots and by count for more", () => {
    const job = (id: string, botId: string, name: string): Message =>
      ({ id, role: "bot", kind: "activity", at: NOW, botJob: { id, side: "asked", peer: { botId, name }, title: id, state: "replied" } }) as Message;
    const two = [job("a", "juno", "Juno"), job("b", "milo", "Milo")];
    const three = [...two, job("c", "moss", "Moss")];
    const once = (rows: Message[]) => [...linesInARow(rows, (row) => eventOf(row, { botId: "otto" })).values()].flatMap((run) => run === "joined" ? [] : [run.line.words]);
    expect(once(two)).toEqual(["Juno and Milo replied"]);
    expect(once(three)).toEqual(["3 bots replied"]);
  });
});

describe("a card the person settled where two bots talk", () => {
  const asker = { botId: "juno", name: "Juno" };
  const question: OptionCardData = { title: "Which room?", subtitle: "", options: ["A", "B"], requestType: "question", requestId: "q" };
  const permission: OptionCardData = { title: "Run a command", subtitle: "", options: ["Allow", "Deny"], requestType: "permission", requestId: "p", tool: "Bash" };
  it("turns into one line that says what the person did", () => {
    expect(settledCardLine({ ...question }, asker)).toBeNull();
    expect(settledCardLine({ ...question, answered: "allow", answeredText: "A" }, asker)?.words).toBe("You answered Juno");
    expect(settledCardLine({ ...question, dismissed: true }, asker)?.words).toBe("You skipped the question");
    expect(settledCardLine({ ...permission, answered: "allow" }, asker)?.words).toBe("You allowed it");
    expect(settledCardLine({ ...permission, answered: "deny" }, asker)?.words).toBe("You said no");
    expect(settledCardLine({ ...permission, expired: true }, asker)?.words).toBe("Juno didn't get an answer");
  });
});

describe("a turn whose reply came back but a step failed", () => {
  it("is one quiet line with the cause behind it, and nothing under a reply that already said what failed", () => {
    const cause = "Stopped because the tool call “read_file” failed.";
    const row = (more: object): Message => ({ id: "m1", role: "bot", kind: "activity", at: 1, tool: { name: `error: ${cause}`, ok: false, partial: true, ...more } });
    expect(eventOf(row({}), { botId: "fox" })).toMatchObject({ words: "Partly done", tone: "quiet", opens: { kind: "text", text: cause } });
    expect(eventOf(row({ owned: true }), { botId: "fox" })).toBeNull();
  });
  it("leaves a saved row whose routine state no longer exists to its own text", () => {
    const saved = {
      id: "saved", role: "bot", kind: "activity", at: NOW, tool: { name: "Not there yet. Checking again at 9:15 AM.", ok: true },
      event: { kind: "routine", state: "checking-again", name: "Invoice check", at: NOW },
    } as unknown as Message;
    expect(eventOf(saved, { botId: "otto" })).toBeNull();
  });
});

describe("the bots a line names", () => {
  const job = (id: string, name: string, state: "working" | "replied"): Message =>
    ({ id, role: "bot", kind: "activity", at: NOW, botJob: { id, side: "asked", peer: { botId: name.toLowerCase(), name }, title: "Plan", state } }) as Message;
  const named = (line: ReturnType<typeof eventOf>) => line?.parts?.map((part) => typeof part === "string" ? part : [part.words, part.bots.map((bot) => bot.name)]);
  const runOf = (...rows: Message[]) => {
    const run = linesInARow(rows, (row) => eventOf(row, { botId: "otto" })).get(rows[0]!);
    return run && run !== "joined" ? run.line : null;
  };
  afterEach(() => { setLocale("en"); });

  it("marks the name itself, also when the same letters stand earlier in the sentence", () => {
    expect(named(eventOf(job("1", "Message", "working"), { botId: "otto" }))).toEqual(["Messaged ", ["Message", ["Message"]]]);
    expect(named(eventOf(job("1", "replied", "replied"), { botId: "otto" }))).toEqual([["replied", ["replied"]], " replied"]);
  });

  it("marks both names of two bots, and the count of more with every bot behind it", () => {
    expect(named(runOf(job("1", "Juno", "working"), job("2", "Ember", "working")))).toEqual(["Messaged ", ["Juno", ["Juno"]], " and ", ["Ember", ["Ember"]]]);
    expect(named(runOf(job("1", "Juno", "replied"), job("2", "Ember", "replied"), job("3", "Quill", "replied")))).toEqual([["3 bots", ["Juno", "Ember", "Quill"]], " replied"]);
  });

  it("marks the bot something was done for, and keeps the picture in front", () => {
    const line = namingBots("chat.line.forBot", [{ name: "Juno" }], { icon: { kind: "glyph", name: "clock" } }, { line: "Created routine for Juno" });
    expect(line.icon).toEqual({ kind: "glyph", name: "clock" });
    expect(line.words).toBe("Created routine for Juno for Juno");
    expect(named(line)).toEqual(["Created routine for Juno for ", ["Juno", ["Juno"]]]);
  });

  it("does so in a language that puts the count last", async () => {
    await loadLocale("pl");
    const line = runOf(job("1", "Juno", "replied"), job("2", "Ember", "replied"), job("3", "Quill", "replied"));
    expect(line?.words).toBe("Boty, które odpowiedziały: 3");
    expect(named(line)).toEqual(["Boty, które odpowiedziały: ", ["3", ["Juno", "Ember", "Quill"]]]);
  });
});
