import { describe, expect, it } from "vite-plus/test";

import type { HandoffView } from "../coordinator.ts";
import type { BotRecord, Message } from "../store.ts";
import { createSignInSettle, lineSettlesSignIn, type SignInSettleDeps } from "./sign-in-settle.ts";

function world(parked?: Partial<HandoffView>) {
  let rows: Message[] = [];
  let ids = 0;
  const add = (message: Partial<Message>) => { const full = { id: `m${++ids}`, at: 1_000 + ids, role: "bot", ...message } as Message; rows.push(full); return full; };
  const answered: Array<{ messageId: string; text: string }> = [];
  const released: string[] = [];
  const handedBack: string[] = [];
  const node = parked ? { id: "as_1", threadId: "work", botId: "dachs", status: "waiting", createdAt: 1_000, ...parked } as HandoffView : undefined;
  const deps: SignInSettleDeps = {
    store: {
      activePath: () => rows,
      bot: (id: string) => ({ id, name: "Dachs" }) as BotRecord,
      patchMessage: (_threadId: string, id: string, patch: Partial<Message>) => { rows = rows.map((row) => (row.id === id ? { ...row, ...patch } : row)); return null; },
    } as unknown as SignInSettleDeps["store"],
    signInMessage: (_botId, _threadId, messageId) => rows.find((row) => row.id === messageId) ?? null,
    answerCardNode: (_threadId, messageId, text) => { answered.push({ messageId, text }); return true; },
    releaseCardNode: (_threadId, messageId) => { released.push(messageId); },
    resumableCards: () => [],
    parkedDirect: () => node,
    settleHelp: () => [],
    handBackBrowser: (bot) => { handedBack.push(bot.id); },
    releaseComputer: () => {},
    computerKey: () => "computer",
  };
  return { settle: createSignInSettle(deps), add, rows: () => rows, answered, released, handedBack };
}

const card = (site = "notion.so") => ({ kind: "signin" as const, text: `Sign in to ${site}`, signIn: { url: `https://${site}`, site, place: "browser" as const } });

describe("a sign-in the person answers in the chat", () => {
  it("ends a person's own parked conversation, which goes on with the turn their line starts", () => {
    const w = world({ cards: ["m1"] });
    w.add(card());
    w.settle.settleForNewTurn("dachs", "work", "Bin angemeldet");
    expect(w.released).toEqual(["m1"]);
    expect(w.answered).toEqual([]);
    expect(w.rows()[0]!.signIn).toMatchObject({ answeredInChat: true });
    expect(w.handedBack).toEqual(["dachs"]);
  });

  it("tells the turn the person's line starts that it answered the sign-in, so the bot checks the page instead of asking again", () => {
    const w = world({ cards: ["m1"] });
    w.add(card());
    expect(w.settle.settleForNewTurn("dachs", "work", "done")).toMatch(/signed in to notion\.so.*do not ask/i);

    const quiet = world();
    quiet.add(card("example.com"));
    expect(quiet.settle.settleForNewTurn("dachs", "work", "skip it, just use the public page")).toMatch(/skipped the sign-in to example\.com/);

    expect(world().settle.settleForNewTurn("dachs", "work", "done")).toBe("");
  });
});

describe("which of the person's lines settle an open sign-in card", () => {
  it("keeps the card open for a question and settles it for done, skip, cancel or a new task", () => {
    for (const line of ["where is the browser tab", "Where do I sign in?", "how do I see your browser", "is it open?", "is it done?", "is it done", "Am I signed in?", "am I logged in", "has the login worked", "did you stop", "why did you stop?", "Should I skip this?"]) expect(lineSettlesSignIn(line), line).toBe(false);
    for (const line of ["done", "I signed in, go on.", "logged in", "skip PayPal", "cancel that", "never mind", "Bin angemeldet", "Find me a flight to Rome instead", "can you skip it?", "What now? I'm signed in", "Have signed in", "Did it, I'm signed in"]) {
      expect(lineSettlesSignIn(line), line).toBe(true);
    }
  });
});

describe("a sign-in settled without the person pressing Done", () => {
  it("is done once the bot goes on with that site in the same turn, and keeps waiting otherwise", () => {
    const w = world();
    w.add(card());
    w.add({ kind: "activity", tool: { name: "browser_open", ok: true, input: JSON.stringify({ url: "https://www.notion.so/workspace" }) } });
    w.add(card("github.com"));
    w.add({ kind: "activity", tool: { name: "browser_open", ok: false, input: JSON.stringify({ url: "https://github.com/login" }) } });
    w.settle.verified("dachs", "work", 0);
    expect(w.rows().filter((row) => row.signIn).map((row) => [row.signIn!.site, row.signIn!.done ?? false])).toEqual([["notion.so", true], ["github.com", false]]);
  });
});
