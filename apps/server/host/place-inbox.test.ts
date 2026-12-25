import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import type { Notification } from "../../../packages/shared/notification.ts";
import type { PersonWait } from "../../../packages/shared/person-wait.ts";
import type { OptionCardData } from "../../../packages/shared/wire.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createPlaceInbox, PLACE_MESSAGES_HOURLY, type OpenCardRow, type PlaceInboxDeps } from "./place-inbox.ts";

const OWNER: RequestAuth = { kind: "loopback", scopes: ["admin", "client"] };
const PAIRED = { kind: "session", via: "cookie", scopes: ["client"], session: { id: "s" } } as unknown as RequestAuth;
const SHELL: RequestAuth = { kind: "loopback", scopes: ["client"], trust: "service" };

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

type Said = { id: string; at: number; role: string; peerAsk?: boolean; relayed?: boolean; via?: string; text?: string; inbox?: unknown };

function setup(over: Partial<PlaceInboxDeps> = {}, dataDir = mkdtempSync(join(tmpdir(), "place-inbox-"))) {
  dirs.push(dataDir);
  let clock = 1_000;
  let serial = 0;
  const said = new Map<string, Said[]>();
  const cards: OpenCardRow[] = [];
  const sent: Notification[] = [];
  const handed = new Map<string, string>();
  const bots: Record<string, { id: string; name: string; threadId: string; color: string; notifications?: boolean }> = {
    eli: { id: "eli", name: "Eli", threadId: "eli-main", color: "blue" }, mira: { id: "mira", name: "Mira", threadId: "mira-main", color: "red" },
  };
  const titles: Record<string, string> = { "eli-main": "Eli", "eli-pricing": "Pricing work", "eli-launch": "Launch work" };
  const listeners: Array<(change: { type: string; threadId: string }) => void> = [];
  const store = {
    bot: (id: string) => bots[id],
    botByThread: (threadId: string) => (threadId.startsWith("eli") ? bots.eli : threadId.startsWith("mira") ? bots.mira : undefined),
    taskByThread: (_botId: string, threadId: string) => (titles[threadId] ? { threadId, title: titles[threadId] } : undefined),
    appendMessage: (threadId: string, line: Omit<Said, "id" | "at">) => {
      const posted = { ...line, id: `m${++serial}`, at: clock };
      said.set(threadId, [...(said.get(threadId) ?? []), posted]);
      return posted;
    },
    patchTask: () => undefined, patchGroup: () => undefined,
    messagesFor: (threadId: string) => said.get(threadId) ?? [],
    onChange: (listener: (change: { type: string; threadId: string }) => void) => { listeners.push(listener); return () => undefined; },
  };
  const inbox = createPlaceInbox({
    dataDir, store: store as unknown as PlaceInboxDeps["store"], openCards: () => cards,
    mayAnswer: (auth) => auth !== SHELL,
    handedBy: (threadId) => handed.get(threadId) ?? null,
    send: (one) => sent.push(one), now: () => clock, ...over,
  });
  const ask = (threadId: string, requestId: string, card: Partial<OptionCardData> = {}, at = clock) => {
    const row = { threadId, id: `card-${requestId}`, at, fromBotId: null, card: JSON.stringify({ requestId, title: "Ask", subtitle: `Ask ${requestId}`, options: ["Yes", "No"], requestType: "question", ...card }) };
    cards.push(row);
    return row;
  };
  return { inbox, store, said, cards, sent, handed, bots, listeners, ask, dataDir, tick: (ms: number) => { clock += ms; } };
}

describe("the inbox", () => {
  it("lists what was already waiting, whenever it was asked, with no copy and no notification of its own", () => {
    const f = setup();
    f.ask("eli-main", "old", { tool: "Bash", requestType: "permission" }, 1);
    f.ask("mira-main", "new");
    const { rows } = f.inbox.view(OWNER);
    expect(rows.map((row) => [row.id, row.kind, row.tab, row.from.name, row.origin?.threadId, row.card?.requestId])).toEqual([
      ["card-new", "ask", "needs-you", "Mira", "mira-main", "new"],
      ["card-old", "ask", "needs-you", "Eli", "eli-main", "old"],
    ]);
    expect(f.inbox.count(OWNER)).toBe(2);
    expect(f.sent).toEqual([]);
    expect(f.said.size, "nothing was copied anywhere").toBe(0);
  });

  it("drops an ask as soon as its card leaves the open cards, however it was answered", () => {
    const f = setup();
    f.ask("eli-main", "q");
    expect(f.inbox.count(OWNER)).toBe(1);
    f.cards.length = 0;
    expect(f.inbox.count(OWNER)).toBe(0);
    expect(f.inbox.view(OWNER).rows).toEqual([]);
  });

  it("leaves out offers and receipts, and a card somebody already settled", () => {
    const f = setup();
    f.ask("eli-main", "offer", { quotaSwitch: {} as never });
    f.ask("eli-main", "auto", { autoApplied: true });
    f.ask("eli-main", "answered", { answered: "allow" });
    expect(f.inbox.view(OWNER).rows).toEqual([]);
  });

  it("lists a password, a sign-in and an app to connect the person's conversation rests on, each with the chat's own card", () => {
    const waits: Array<PersonWait & { threadId: string }> = [];
    const f = setup({ waiting: () => waits });
    const secret = { target: "custom", label: "Stripe key", description: "", placeholder: "", helpUrl: "", requestKey: "k" };
    const signIn = { url: "https://shop.test", site: "shop.test", place: "browser" };
    const connector = { label: "Gmail", description: "Read mail", resumeKey: "r1" };
    f.said.set("eli-pricing", [
      { id: "pw", at: 10, role: "bot", kind: "secret", secret } as never,
      { id: "si", at: 11, role: "bot", kind: "signin", signIn } as never,
      { id: "co", at: 12, role: "bot", kind: "connector", connector } as never,
    ]);
    waits.push(
      { kind: "password", messageId: "pw", at: 10, label: "Stripe key", threadId: "eli-pricing" },
      { kind: "sign-in", messageId: "si", at: 11, label: "shop.test", threadId: "eli-pricing" },
      { kind: "connect", messageId: "co", at: 12, label: "Gmail", threadId: "eli-pricing" },
    );
    const rows = f.inbox.view(OWNER).rows;
    expect(rows.map((row) => row.id)).toEqual(["co", "si", "pw"]);
    expect(rows.find((row) => row.id === "pw")).toMatchObject({ kind: "ask", tab: "needs-you", text: "Stripe key", secret, origin: { threadId: "eli-pricing", title: "Pricing work", messageId: "pw" } });
    expect(rows.find((row) => row.id === "si")).toMatchObject({ signIn });
    expect(rows.find((row) => row.id === "co")).toMatchObject({ connector });
    expect(f.inbox.count(OWNER)).toBe(3);
    expect(f.inbox.view(SHELL).rows).toEqual([]);
    expect(f.inbox.markRead(OWNER, "pw")).toBe(true);
    expect(f.inbox.view(OWNER).rows.find((row) => row.id === "pw")!.unread).toBe(false);
    waits.splice(0, 1);
    expect(f.inbox.view(OWNER).rows.map((row) => row.id), "gone once it no longer waits").toEqual(["co", "si"]);
  });

  it("says who a bot was working for, and which conversation an item came from", () => {
    const f = setup();
    f.handed.set("eli-pricing", "mira");
    f.ask("eli-pricing", "a");
    f.ask("eli-launch", "b");
    const rows = f.inbox.view(OWNER).rows;
    const of = (id: string) => rows.find((row) => row.id === id)!;
    expect(of("card-a")).toMatchObject({ workingFor: { botId: "mira", name: "Mira" }, origin: { threadId: "eli-pricing", title: "Pricing work" } });
    expect(of("card-b").workingFor).toBeUndefined();
    expect(of("card-b").origin).toMatchObject({ threadId: "eli-launch", title: "Launch work" });
  });

  it("gets a bot's message to the person once: one line, one row, one notification, and their words settle it", () => {
    const f = setup();
    const sent = f.inbox.message("eli", "eli-pricing", "The report is ready.");
    expect(sent.status).toBe(200);
    expect(f.sent.map((one) => [one.kind, one.threadId, one.body])).toEqual([["mention", "eli-pricing", "The report is ready."]]);
    const [row] = f.inbox.view(OWNER).rows;
    expect(row).toMatchObject({ kind: "message", tab: "info", unread: true, replies: true, from: { name: "Eli" }, origin: { threadId: "eli-pricing", messageId: row!.id } });
    expect(f.said.get("eli-pricing")!.map((line) => line.id)).toEqual([row!.id]);
    expect(f.inbox.count(OWNER)).toBe(1);

    f.tick(10);
    f.store.appendMessage("eli-pricing", { role: "user", relayed: true });
    expect(f.inbox.view(OWNER).rows[0]!.tab, "a line relayed from another app isn't the person's answer").toBe("info");
    f.store.appendMessage("eli-pricing", { role: "user", text: "Thanks" });
    expect(f.inbox.view(OWNER).rows[0]!.tab).toBe("done");
    expect(f.inbox.count(OWNER)).toBe(0);
  });

  it("stops a loop of messages from one conversation, and refuses a conversation that isn't the bot's", () => {
    const f = setup();
    for (let index = 0; index < PLACE_MESSAGES_HOURLY; index++) expect(f.inbox.message("eli", "eli-main", `m${index}`).status).toBe(200);
    expect(f.inbox.message("eli", "eli-main", "one more").status).toBe(429);
    expect(f.sent).toHaveLength(PLACE_MESSAGES_HOURLY);
    expect(f.inbox.message("eli", "somewhere-else", "hi").status).toBe(403);
    expect(f.inbox.message("nobody", "eli-main", "hi").status).toBe(403);
  });

  it("counts news until it is read, and a routine's report notifies only through the notification it came with", () => {
    const f = setup();
    const note: Notification = { kind: "done", botId: "eli", botName: "Eli", threadId: "eli-main", title: "Daily digest", body: "3 new leads" };
    expect(f.inbox.route(note, { routine: true })).toBe(note);
    expect(f.sent).toEqual([]);
    const [row] = f.inbox.view(OWNER).rows;
    expect(row).toMatchObject({ kind: "result", text: "3 new leads", tab: "info", unread: true });
    expect(row!.replies).toBeUndefined();
    expect(f.inbox.count(OWNER)).toBe(1);
    expect(f.inbox.markRead(OWNER, row!.id)).toBe(true);
    expect(f.inbox.count(OWNER)).toBe(0);
    expect(f.inbox.markDone(OWNER, row!.id)).toBe("done");
    expect(f.inbox.view(OWNER).rows[0]!.tab).toBe("done");
  });

  it("gives a line to nothing the person is sitting in front of: a chat's own finish and own failure stay out", () => {
    const f = setup();
    f.inbox.route({ kind: "done", botId: "eli", botName: "Eli", threadId: "eli-main", title: "Done", body: "" });
    f.inbox.route({ kind: "turn-failed", botId: "eli", botName: "Eli", threadId: "eli-main", title: "Failed", body: "" });
    f.inbox.route({ kind: "approval", botId: "eli", botName: "Eli", threadId: "eli-main", title: "Approve", body: "" }, { routine: true });
    expect(f.inbox.view(OWNER).rows, "an approval is its card, never a second line").toEqual([]);
    f.inbox.route({ kind: "routine-failed", botId: "eli", botName: "Eli", threadId: "eli-main", title: "Failed", body: "It broke" }, { routine: true });
    f.handed.set("eli-pricing", "mira");
    f.inbox.route({ kind: "turn-failed", botId: "eli", botName: "Eli", threadId: "eli-pricing", title: "Failed", body: "Handed work broke" });
    expect(f.inbox.view(OWNER).rows.map((row) => [row.kind, row.text])).toEqual(expect.arrayContaining([["notice", "It broke"], ["notice", "Handed work broke"]]));
  });

  it("reads an ask as seen without settling it: it still counts, and only its answer closes it", () => {
    const f = setup();
    f.ask("eli-main", "q");
    expect(f.inbox.view(OWNER).rows[0]!.unread).toBe(true);
    expect(f.inbox.markRead(OWNER, "card-q")).toBe(true);
    expect(f.inbox.view(OWNER).rows[0]!.unread).toBe(false);
    expect(f.inbox.count(OWNER)).toBe(1);
    expect(f.inbox.markDone(OWNER, "card-q")).toBe("an ask");
    expect(f.inbox.markRead(OWNER, "not-a-line")).toBe(false);
    expect(f.inbox.markDone(OWNER, "not-a-line")).toBe("unknown");
  });

  it("opening a conversation reads what waited there", () => {
    const f = setup();
    f.inbox.message("eli", "eli-main", "News");
    f.inbox.seen(OWNER, "eli-main");
    expect(f.inbox.view(OWNER).rows[0]!.unread).toBe(false);
  });

  it("forgets a deleted conversation's lines", () => {
    const f = setup();
    f.inbox.message("eli", "eli-main", "News");
    for (const listener of f.listeners) listener({ type: "thread.deleted", threadId: "eli-main" });
    expect(f.inbox.view(OWNER).rows).toEqual([]);
  });

  it("keeps its lines and what was seen across a restart", () => {
    const f = setup();
    f.ask("eli-main", "q");
    f.inbox.markRead(OWNER, "card-q");
    f.inbox.message("eli", "eli-main", "News");
    const again = setup({ openCards: () => f.cards, store: f.store as unknown as PlaceInboxDeps["store"], now: () => 2_000 }, f.dataDir);
    expect(again.inbox.view(OWNER).rows.map((row) => [row.kind, row.unread])).toEqual(expect.arrayContaining([["ask", false], ["message", true]]));
  });

  it("is the same on every device the person signed in with, and empty for a bot's shell on a server", () => {
    const f = setup();
    f.ask("eli-main", "q");
    f.inbox.message("eli", "eli-main", "News");
    expect(f.inbox.view(PAIRED)).toEqual(f.inbox.view(OWNER));
    expect(f.inbox.view(SHELL).rows).toEqual([]);
    expect(f.inbox.count(SHELL)).toBe(0);
    const news = f.inbox.view(OWNER).rows.find((row) => row.kind === "message")!.id;
    expect(f.inbox.markRead(SHELL, news)).toBe(false);
    expect(f.inbox.markDone(SHELL, news)).toBe("unknown");
  });
});
