// @vitest-environment happy-dom
import { createElement, useMemo, useReducer, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { botWork } from "../../../../../../scripts/testing/fixtures/bot-work";
import type { AppState, InstanceInfo, Message } from "@/state/store";

const { ChatView } = await import("./ChatView");
const { RightSide } = await import("@/components/organisms/right-side/RightSide");
const { DmScreen } = await import("@/mobile/DmScreen");
const { BotEditorStore, initialState, reducer } = await import("@/state/store");
const { emptyRightSide } = await import("@/state/right-side");
const { HeldChatsContext } = await import("@/state/held-chats");
const { createTranscriptCache } = await import("@/state/transcript-cache");
const { useSelectedTranscript } = await import("@/state/use-selected-transcript");
const { useTranscriptCache } = await import("@/state/use-transcript-cache");
const { publishLiveFrame, publishMissedFrames } = await import("@/lib/live-events");

const work = botWork(Date.UTC(2026, 11, 23, 12));
const failing = new Set<string>();
let transcripts: Record<string, Message[]>;
let asked: string[];
const page = (url: string) => {
  asked.push(url);
  const threadId = decodeURIComponent(/\/api\/threads\/([^/]+)\/messages/.exec(url)?.[1] ?? "");
  if (failing.has(threadId)) return new Response(JSON.stringify({ error: "busy" }), { status: 500, headers: { "content-type": "application/json" } });
  return new Response(JSON.stringify({ messages: transcripts[threadId] ?? [], hasMore: false }), { headers: { "content-type": "application/json" } });
};

function App({ phone }: { phone: boolean }) {
  const first: AppState = {
    ...initialState, hydrated: true, connected: true, selectedId: "otto", rightSide: phone ? null : emptyRightSide,
    bots: work.bots.map((bot) => ({ ...bot, messages: transcripts[bot.threadId] ?? [] })),
    instances: [{ instanceId: "fake", driverKind: "codex", displayName: "Fake", snapshot: { state: "available" }, models: { options: [] } } as unknown as InstanceInfo],
    config: { features: {} } as AppState["config"],
  };
  const [state, dispatch] = useReducer(reducer, first);
  const value = useMemo(() => ({ state, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} }), [state]);
  const bot = state.bots.find((one) => one.id === state.selectedId)!;
  const [cache] = useState(() => createTranscriptCache(null));
  const { heldChats } = useSelectedTranscript(state, dispatch, 200, cache);
  useTranscriptCache(state, dispatch, cache);
  return createElement(HeldChatsContext, { value: heldChats }, createElement(BotEditorStore, { value, children: [
    createElement("main", { key: "chat" }, createElement(ChatView, { bot })),
    phone
      ? state.dm && createElement(DmScreen, { key: "dm", dm: state.dm, onBack: () => dispatch({ type: "closeDm" }), onMessage: () => dispatch({ type: "closeDm" }) })
      : createElement("aside", { key: "side" }, createElement(RightSide, { bot, chatId: bot.id })),
  ] }));
}

let root: Root;
let screen: HTMLElement;
beforeEach(() => {
  transcripts = { ...work.transcripts };
  asked = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => page(String(input)));
  screen = document.createElement("div");
  document.body.append(screen);
  root = createRoot(screen);
});
afterEach(() => {
  failing.clear();
  root.unmount();
  screen.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function until<Found>(find: () => Found | null | undefined | false): Promise<Found> {
  for (let tries = 0; tries < 200; tries++) {
    const found = find();
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("never showed");
}

async function openFromLine(phone: boolean): Promise<HTMLElement> {
  flushSync(() => root.render(createElement(App, { phone })));
  const line = await until(() => [...screen.querySelectorAll<HTMLButtonElement>("main button")].find((button) => button.textContent === "Juno replied"));
  flushSync(() => line.click());
  const dm = await until(() => screen.querySelector<HTMLElement>("[data-bot-dm]"));
  await until(() => dm.textContent?.includes("Summarize the meeting of this morning"));
  return dm;
}

describe.each([["beside the chat", false], ["on a phone", true]])("the conversation of two bots %s", (_where, phone) => {
  it("opens from the line of a request, at that request, with what both bots and the person said", async () => {
    const dm = await openFromLine(phone);
    const landedOn = await until(() => dm.querySelector("[data-dm-flash]"));
    expect(landedOn.textContent).toContain("Summarize the meeting of this morning");
    await until(() => dm.textContent?.includes("Which shops around here sell the blue paint?"));
    expect(dm.textContent).toContain("Only the start page and the prices.");
    const persons = [...dm.querySelectorAll("[data-dm-said='person']")].map((one) => one.textContent);
    expect(persons).toEqual([expect.stringMatching(/^YouOnly the one by the station, please\. The other one is closed on Mondays\.opening-hours/)]);
  });

  it("has no message box, and a button to each bot's own chat instead", async () => {
    const dm = await openFromLine(phone);
    const boxes = [...dm.querySelectorAll("textarea, [contenteditable='true'], [role='textbox']")].map((box) => box.getAttribute("aria-label") ?? box.getAttribute("placeholder"));
    expect(boxes.filter((label) => label?.startsWith("Message"))).toEqual([]);
    expect([...screen.querySelectorAll("main textarea")].map((box) => box.getAttribute("aria-label"))).toEqual(["Message Otto"]);
    expect([...dm.querySelectorAll("[data-dm-message] button")].map((button) => button.textContent)).toEqual(["Message Juno", "Message Otto"]);
  });
});

describe("in the conversation of two bots", () => {
  it("puts the asking bot's name over its open question, as over a message", async () => {
    const dm = await openFromLine(false);
    const question = await until(() => [...dm.querySelectorAll<HTMLElement>("[data-mid]")].find((row) => row.dataset.mid === "room-question"));
    expect(question.textContent?.startsWith("Juno")).toBe(true);
  });

  const fromOtto = (id: string, text: string, more: Partial<Message> = {}): Message =>
    ({ id, role: "user", kind: "text", at: transcripts["juno-dm"]!.at(-1)!.at + 1000, text, peerAsk: { botId: "otto", name: "Otto" }, ...more });
  const jobIn = (state: string, stoppedBy?: string) => transcripts["otto-chat"]!.flatMap((row) => row.botJob ?? []).find((job) => job.state === state && (!stoppedBy || job.stoppedBy?.kind === stoppedBy))!;
  const rowOf = (dm: HTMLElement, id: string) => until(() => [...dm.querySelectorAll<HTMLElement>("[data-mid]")].find((row) => row.dataset.mid === id));

  it("shows a file a bot hands over with its request as a file under the words, not as its path", async () => {
    transcripts["juno-dm"] = [...transcripts["juno-dm"]!, fromOtto("with-file", "Read this and tell me what it says.\n\n<attached-file path=\"/files/attachments/48a3.txt\" name=\"source.txt\" />")];
    const request = await rowOf(await openFromLine(false), "with-file");
    expect(request.textContent).toMatch(/^OttoRead this and tell me what it says\.source\.txt/);
    expect(request.textContent).not.toContain("attachments");
  });

  it("says under a request that its bot couldn't finish, with the reason behind the arrow", async () => {
    const failed = jobIn("failed"), withheld = jobIn("withheld");
    transcripts["juno-dm"] = [...transcripts["juno-dm"]!,
      fromOtto("to-convert", "Convert the video to MP4.", { jobPart: { id: failed.id, part: "request" } }),
      fromOtto("to-look-up", "Look up the contract.", { jobPart: { id: withheld.id, part: "request" } })];
    const dm = await openFromLine(false);
    const ended = (jobId: string) => until(() => [...dm.querySelectorAll<HTMLElement>("[data-job-ended]")].find((line) => line.dataset.jobEnded === jobId));
    const line = await ended(failed.id);
    expect((await rowOf(dm, "to-convert")).nextElementSibling).toBe(line);
    expect([line.textContent, line.dataset.lineTone]).toEqual(["Juno couldn't finish", "failed"]);
    flushSync(() => line.querySelector("button")!.click());
    expect(line.textContent).toBe("Juno couldn't finish" + failed.why);
    expect((await ended(withheld.id)).textContent).toBe("Juno couldn't share the answer");
  });

  it("says under a request who stopped it", async () => {
    const byPerson = jobIn("stopped", "person"), byBot = jobIn("stopped", "bot");
    transcripts["juno-dm"] = [...transcripts["juno-dm"]!,
      fromOtto("to-translate", "Translate the welcome page.", { jobPart: { id: byPerson.id, part: "request" } }),
      fromOtto("to-draw", "Draw the floor plan.", { jobPart: { id: byBot.id, part: "request" } })];
    const dm = await openFromLine(false);
    await rowOf(dm, "to-draw");
    expect([...dm.querySelectorAll<HTMLElement>("[data-job-ended]")].map((line) => [line.textContent, line.dataset.lineTone]))
      .toEqual([["You stopped this", "quiet"], ["Otto stopped this", "quiet"]]);
  });

  it("names the bot that asks for an OK once, above its card", async () => {
    transcripts["juno-dm"] = [...transcripts["juno-dm"]!, { ...transcripts["juno-drafts"]!.at(-1)!, id: "ok-to-delete", at: transcripts["juno-dm"]!.at(-1)!.at + 1000 }];
    const card = await rowOf(await openFromLine(false), "ok-to-delete");
    expect(card.textContent).toMatch(/^JunoCommandAllow Juno to run a command\?/);
  });

  it("says when some messages couldn't be loaded, and loads them on Try again", async () => {
    failing.add("juno-before");
    const dm = await openFromLine(false);
    const note = await until(() => dm.querySelector<HTMLElement>("[data-dm-load-failed]"));
    expect(note.textContent).toBe("Couldn't load all messages.Try again");
    expect(dm.textContent).not.toContain("blue paint");
    failing.clear();
    flushSync(() => note.querySelector("button")!.click());
    await until(() => dm.textContent?.includes("Which shops around here sell the blue paint?"));
    expect(dm.querySelector("[data-dm-load-failed]")).toBeNull();
  });
});

describe("the conversation of two bots, opened again", () => {
  const PAINT = "Which shops around here sell the blue paint?";
  const askedChats = () => asked.filter((url) => url.startsWith("/api/threads/"));
  const settled = () => new Promise((done) => setTimeout(done, 100));
  const close = () => flushSync(() => screen.querySelector<HTMLElement>("[data-side-column] [role=tab] + button, [data-dm-back], [aria-label='Back']")!.click());
  const opened = async () => {
    const dm = await openFromLine(true);
    await until(() => dm.textContent?.includes(PAINT));
    await settled();
    return dm;
  };
  const openAgain = () => {
    flushSync(() => [...screen.querySelectorAll<HTMLButtonElement>("main button")].find((button) => button.textContent === "Juno replied")!.click());
    return screen.querySelector<HTMLElement>("[data-bot-dm]")!;
  };
  const said = (id: string, text: string): Message => ({ id, role: "bot", kind: "text", at: transcripts["juno-dm"]!.at(-1)!.at + 1000, text, parentId: transcripts["juno-dm"]!.at(-1)!.id }) as Message;

  it("shows what it showed at once and asks nothing", async () => {
    await opened();
    close();
    expect(screen.querySelector("[data-bot-dm]")).toBeNull();
    const before = askedChats().length;
    expect(openAgain().textContent).toContain(PAINT);
    await settled();
    expect(askedChats().slice(before)).toEqual([]);
  });

  it("has what a bot said while it was closed, without asking", async () => {
    await opened();
    close();
    const before = askedChats().length;
    publishLiveFrame({ kind: "message", threadId: "juno-dm", message: said("meanwhile", "The station shop has it.") } as never);
    expect(openAgain().textContent).toContain("The station shop has it.");
    await settled();
    expect(askedChats().slice(before)).toEqual([]);
  });

  it("after missed events asks again with the old messages up, and keeps them when that fails", async () => {
    const dm = await opened();
    failing.add("juno-dm");
    publishMissedFrames();
    await until(() => dm.querySelector("[data-dm-load-failed]"));
    expect(dm.textContent).toContain(PAINT);
    failing.clear();
    transcripts["juno-dm"] = [...transcripts["juno-dm"]!, said("missed", "Two of them are open on Sunday.")];
    flushSync(() => dm.querySelector<HTMLElement>("[data-dm-load-failed] button")!.click());
    await until(() => dm.textContent?.includes("Two of them are open on Sunday."));
    expect(dm.querySelector("[data-dm-load-failed]")).toBeNull();
  });
});
