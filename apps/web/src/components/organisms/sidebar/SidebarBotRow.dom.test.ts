// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { endCall } from "@/lib/call";
import { currentLink } from "@/lib/call/link";
import { openStandInCall } from "@/lib/call/stand-in";
import { activityPreview } from "@/lib/failed-turn";
import { setLocale, t } from "@/lib/i18n";
import { noteTurnEvent, resetTurnLive } from "@/state/turn-status";
import { formatTime, reducer, type AppState, type Bot } from "@/state/store";
import { sidebarBot, sidebarPage } from "@/testing/sidebar-page";
import type { RuntimeEvent } from "../../../../../../packages/shared/runtime-events";

const atlas = (extra: Partial<Bot> = {}) => sidebarBot("atlas", { name: "Atlas", ...extra });
const shown = async (extra: Partial<Bot> = {}, { avatars = false, ...state }: Partial<AppState> & { avatars?: boolean } = {}) => {
  const page = await sidebarPage({ bots: [atlas(extra), sidebarBot("other")], ...state }, { avatars, saved: { "tako.sidebarNeedsYou": "off" } });
  return { ...page, words: () => page.row("atlas").textContent!, mark: (name: string) => page.row("atlas").querySelector(`[data-testid="${name}"]`) };
};
const reply = (text: string, at = 1) => ({ id: `b${at}`, role: "bot", kind: "text", text, at });
const chat = (...messages: object[]) => ({ messages: messages as unknown as Bot["messages"] });
const FAILED = { name: "error: this computer isn't a place on your Tako cloud: its bots run in the cloud.", ok: false };

afterEach(() => {
  currentLink()?.hangUp();
  endCall();
  resetTurnLive();
});

describe("the line under a bot's name", () => {
  it("is its last reply as plain words, not the receipt after it", async () => {
    const page = await shown(chat(reply("I read **[the notes](https://example.com/notes)**. Run `pnpm install` first."),
      { id: "d1", role: "bot", kind: "digest", text: "[digest] · tools: Write ×1", at: 3, digest: { turnId: "t1", tools: [{ name: "Write", count: 1 }], hookCoverage: "full" } }));
    expect(page.words()).toContain("I read the notes. Run pnpm install first.");
    expect(page.words()).not.toContain("[digest]");
  });

  it("names a tool step in plain words", async () => {
    const page = await shown(chat({ id: "step", role: "bot", kind: "activity", at: 1, tool: { name: "mcp__tako__computer_batch", ok: true } }));
    expect(page.words()).toContain("Use the screen");
    expect(page.words()).not.toContain("mcp__tako__computer_batch");
  });

  it("says a turn failed without the raw error", async () => {
    const page = await shown(chat({ id: "u1", role: "user", kind: "text", text: "check the site", at: 1 }, { id: "e1", role: "bot", kind: "activity", at: 2, tool: FAILED }));
    expect(page.words()).toContain(activityPreview(FAILED, undefined));
    expect(page.words()).not.toContain("isn't a place");
  });

  it("says which repair the main conversation needs, by that conversation's own connection", async () => {
    const connection = (instanceId: string, access: string) => ({ instanceId, driver: instanceId, displayName: instanceId, access, snapshot: { state: "available", authenticated: true } }) as unknown as AppState["instances"][number];
    const page = await sidebarPage({
      instances: [connection("plan", "subscription"), connection("keyed", "api")],
      bots: [atlas({
        threadId: "side", mainThreadId: "main", modelSelection: { instanceId: "plan", model: "m" },
        tasks: [
          { threadId: "main", title: "Main", createdAt: 1, modelSelection: { instanceId: "keyed", model: "m" } },
          { threadId: "side", title: "Side", createdAt: 2 },
        ] as unknown as Bot["tasks"],
      })],
    }, { answer: ({ path }) => path.startsWith("/api/threads/main/") ? { messages: [{ id: "e1", role: "bot", kind: "activity", at: 2, tool: { name: "error: unauthorized", ok: false, reason: "signed_out" } }], activeLeafId: null } : {} });
    await vi.waitFor(() => expect(page.row("atlas").textContent).toContain(t("failedReply.keyRejected", { engine: "keyed" })));
  });

  const at = (minute: number) => new Date(2026, 9, 6, 10, minute).getTime();
  const spoken = { id: "u1", role: "user", kind: "text", text: "what is the weather", at: at(0), via: "call", callId: "c1" };
  const record = { id: "r1", role: "bot", kind: "call", at: at(2), text: "call with Atlas · 1:42", call: { callId: "c1", botId: "atlas", client: "ios", startedAt: at(0), endedAt: at(2), seconds: 102, endReason: "hung-up" } };

  it("is the last reply of a call that ended, at the reply's own time, not the record of the call", async () => {
    const page = await shown(chat(spoken, reply("Sunny in Pune.", at(1)), record), { selectedId: "atlas", activeView: "chat" });
    expect(page.words()).toContain("Sunny in Pune.");
    expect(page.words()).not.toContain("call with Atlas");
    expect(page.words()).not.toContain(formatTime(at(2)));
  });

  it("still says a call's turn failed", async () => {
    const page = await shown(chat(spoken, { id: "e1", role: "bot", kind: "activity", at: at(1), tool: FAILED }, record));
    expect(page.words()).toContain(activityPreview(FAILED, undefined));
  });

  it.each([
    ["Approval needed", {}],
    ["Allowed", { answered: "allow" }],
    ["Denied", { answered: "deny" }],
    ["Denied", { answered: "unavailable", dismissed: true }],
    ["No answer in time", { expired: true, options: [] }],
  ])("says %s for an approval that is %o", async (words, card) => {
    const page = await shown(chat({ id: "c1", role: "bot", kind: "options", at: 2, card: { title: "Approval needed", subtitle: "ls -la", options: ["allow", "deny"], requestId: "r1", tool: "Bash", ...card } }));
    expect(page.words()).toContain(words);
    if (words !== "Approval needed") expect(page.words()).not.toContain("Approval needed");
  });

  const leads = { threadId: "leads", title: "Leads", createdAt: 1 };
  const working = { threadId: "leads", busy: true, tasks: [{ ...leads, busy: true, activity: "working" as const }] };

  it("names a working bot's step in plain words, and describes the row by the bot's last words", async () => {
    noteTurnEvent({ eventId: "e1", provider: "claudeAgent", threadId: "leads", createdAt: "2026-10-28T12:00:00.000Z", turnId: "t1",
      type: "turn.progress", activity: "command", itemId: "c1", target: "scrape.py", quiet: { kind: "busy" } } as RuntimeEvent);
    const page = await shown({ ...working, ...chat(reply("Here are the leads from Monday.")) });
    expect(page.row("atlas").getAttribute("aria-description")).toBe("Here are the leads from Monday.");
    expect(page.words()).toContain("Running a command");
    expect(page.words()).not.toContain("scrape.py");
  });

  it("says Queued only once the bot is idle", async () => {
    const page = await shown({ ...working, ...chat(reply("Running long_job.py")) }, { pendingQueued: { leads: [{ queueId: "q", text: "then summarize it" }] } });
    expect(page.words()).toContain("Running long_job.py");
    await page.update((state) => ({ ...state, bots: state.bots.map((bot) => bot.id === "atlas" ? { ...bot, busy: false, tasks: [{ ...leads, busy: false, activity: "idle" as const }] } : bot) }));
    expect(page.words()).toContain("Queued");
  });
});

describe("what a row says about its bot", () => {
  it("marks an unread one once and for screen readers", async () => {
    const page = await shown({ unread: true, ...chat(reply("Done.")) });
    expect(page.mark("unread-dot")).not.toBeNull();
    expect(page.words()).toContain("Unread");
    const read = await shown(chat(reply("Done.")));
    expect(read.mark("unread-dot")).toBeNull();
    expect(read.words()).not.toContain("Unread");
  });

  it.each([true, false])("says only that a bot needs the person while it waits on them, unread %s", async (unread) => {
    const page = await shown({ unread, activity: "waiting-on-you", ...chat(reply("send the reply to Sam?")) });
    expect(page.mark("waiting-dot")).not.toBeNull();
    expect(page.mark("unread-dot")).toBeNull();
    expect(page.words()).toContain("Waiting for you: send the reply to Sam?");
  });

  it("says a bot waits on a teammate, which is not work", async () => {
    const page = await shown({ waitingForTeammates: true, busy: false, activity: "idle" });
    expect(page.mark("teammate-wait-dot")).not.toBeNull();
    expect(page.mark("working-dot")).toBeNull();
    expect(page.words()).toContain("Waiting on a teammate…");
  });

  it("stars the main bot, and no other Chief of Staff", async () => {
    const main = await shown({ chiefOfStaff: true });
    expect(main.mark("main-bot-star")).not.toBeNull();
    expect(main.words()).toContain("Main bot");
    expect(main.row("other").querySelector('[data-testid="main-bot-star"]')).toBeNull();
  });

  it.each([false, true])("says which bot is on a call, as avatars alone: %s", async (avatars) => {
    const page = await shown({}, { avatars });
    expect(page.mark("live-call-badge")).toBeNull();
    vi.stubGlobal("takoDesktop", { speechStop: vi.fn(async () => {}) });
    await act(async () => { openStandInCall({ botId: "atlas", threadId: "atlas-thread" }); });
    expect(page.mark("live-call-badge")).not.toBeNull();
    expect(avatars ? page.row("atlas").getAttribute("aria-label") : page.words()).toContain("On a call");
    expect(page.row("other").querySelector('[data-testid="live-call-badge"]')).toBeNull();
  });

  it("counts a call made on another computer without the time it was on hold", async () => {
    const now = Date.now();
    const call = { callId: "c1", botId: "atlas", threadId: "atlas-thread", client: "desktop", service: "deepgram", startedAt: now - 95_000, status: "live" } as const;
    const held = await shown({}, { liveCall: { ...call, paused: true, heldAt: now - 60_000 } });
    expect(held.mark("live-call-badge")!.textContent).toBe("0:35");
    expect(held.words()).toContain("On hold");
    expect(held.words()).not.toContain("On a call");
    const goesOn = await shown({}, { liveCall: { ...call, heldMs: 30_000 } });
    expect(goesOn.mark("live-call-badge")!.textContent).toBe("1:05");
    expect(goesOn.words()).toContain("On a call");
  });

  it("stays, marked offline, while its computer does not answer, and shows its last reply once it does", async () => {
    const page = await shown({ device: { id: "laptop-c", name: "laptop-c" }, deviceOffline: true, ...chat(reply("Repos checked.")) });
    expect(page.mark("offline-mark")).not.toBeNull();
    expect(page.words()).toContain("laptop-c is offline");
    await page.update((state) => reducer(state, { type: "botPatched", bot: { ...state.bots[0]!, deviceOffline: false } }));
    expect(page.mark("offline-mark")).toBeNull();
    expect(page.words()).toContain("Repos checked.");
  });

  it("speaks the person's language, also after they change it", async () => {
    const page = await shown({ busy: true });
    await act(async () => setLocale("pt-br"));
    await page.update((state) => ({ ...state }));
    expect(page.words()).toContain(t("chat.activity.working"));
    expect(page.words()).not.toContain("Working");
    expect(page.button(t("sidebar.bot.actions", { name: "Atlas" }))).toBeDefined();
  });
});

describe.each([false, true])("opening a bot from its row, as avatars alone: %s", (avatars) => {
  const thread = (threadId: string, extra = {}) => ({ threadId, title: threadId, createdAt: 1, ...extra });
  const openings = async (extra: Partial<Bot>) => {
    const page = await shown(extra, { avatars, selectedId: "other", activeView: "chat" });
    const took = (action: object) => { expect(page.actions).toEqual([action]); page.actions.length = 0; };
    return async (expected: object) => {
      await page.press(page.row("atlas"));
      took(expected);
      for (const key of ["Enter", " "]) {
        await page.type(page.row("atlas"), key);
        took(expected);
      }
    };
  };

  it("goes to its chat, by mouse and by keyboard", async () => {
    await (await openings({ threadId: "atlas-thread", tasks: [thread("atlas-thread"), thread("history")] }))({ type: "select", id: "atlas" });
  });

  it("goes to the thread the person last wrote in", async () => {
    await (await openings({ mainThreadId: "history", tasks: [thread("atlas-thread"), thread("history")] }))({ type: "switchTask", botId: "atlas", threadId: "history" });
  });

  it("goes to the thread that waits on the person", async () => {
    await (await openings({ tasks: [thread("atlas-thread"), thread("approval", { busy: false, activity: "waiting-on-you" }), thread("working", { busy: true, activity: "working" })] }))({ type: "switchTask", botId: "atlas", threadId: "approval" });
  });
});
