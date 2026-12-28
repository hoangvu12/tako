// @vitest-environment happy-dom
import { act, createElement, useReducer } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { emptyRightSide, frontTab } from "@/state/right-side";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { BotEditorStore, initialState, reducer, type Action, type AppState, type Bot } from "@/state/store";
import type { ApprovedFactView, HeldFactView, LibraryView } from "../../../../../packages/shared/memory-library";
import { ReviewLearningsTab } from "../right-side/ReviewLearningsTab";
import { ReviewLearningsRow } from "./ReviewLearningsRow";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const MINUTE = 60_000;
const bot = (id: string, name: string, extra: object = {}): Bot => ({ id, threadId: `${id}-main`, name, title: "", description: "", color: "blue", modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
  notifications: true, unread: false, messages: [], tasks: [], ...extra }) as unknown as Bot;
const held = (id: string, text: string, from: HeldFactView["from"], minutesAgo: number): HeldFactView =>
  ({ id, path: "/bot/organization/harrow-studio", type: "world", kind: "organization", name: "Harrow Studio", text, learnedAt: Date.now() - minutesAgo * MINUTE, writerName: "Scout", state: "quarantine", from });
const HARROW = held("f1", "Harrow Studio moved to 14 Quay Street.", "web", 40);
const DANA = held("f2", "Dana Reyes now leads the Northwind account.", "other-bot", 61);

let root: Root;
let state: AppState;
let libraries: Record<string, Pick<LibraryView, "review" | "approved">>;
let sent: string[];
let asked: number;

function App({ start }: { start: AppState }) {
  const [current, dispatch] = useReducer(reducer, start);
  state = current;
  const tab = frontTab(current.rightSide!, current.selectedId);
  const shown = current.bots.find((one) => one.id === current.selectedId)!;
  const value = { state: current, dispatch: (action: Action) => dispatch(action), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  return createElement(BotEditorStore, { value, children: tab?.kind === "review" ? createElement(ReviewLearningsTab, { tab }) : createElement(ReviewLearningsRow, { bot: shown }) });
}

beforeEach(() => {
  setLocale("en");
  forgetAnswers();
  sent = [];
  asked = 0;
  libraries = { scout: { review: [HARROW, DANA], approved: [] }, ledger: { review: [], approved: [] } };
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (path, init) => {
    const method = init?.method ?? "GET";
    const [, botId, factId, keep] = /^\/api\/bots\/(\w+)\/library(?:\/facts\/(\w+)(\/keep)?)?$/.exec(String(path)) ?? [];
    const library = libraries[botId ?? ""];
    if (String(path).endsWith("/library/seen")) {
      sent.push(`${method} ${String(path)}`);
      return new Response("{}");
    }
    if (!library) return new Response("{}");
    if (method !== "GET") {
      sent.push(`${method} ${String(path)}`);
      const fact = library.review.find((one) => one.id === factId)!;
      const { from: _, ...kept } = fact;
      const approved: ApprovedFactView[] = keep ? [{ ...kept, state: "live", approvedAt: Date.now() }, ...library.approved] : library.approved;
      libraries[botId!] = { review: library.review.filter((one) => one !== fact), approved };
      return new Response(JSON.stringify({ fact }));
    }
    asked++;
    return new Response(JSON.stringify({ facts: [], shared: [], ...library }));
  }));
});
afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); document.body.innerHTML = ""; });

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 80)); });
const said = (one: Element) => one.getAttribute("aria-label") ?? one.textContent?.trim() ?? "";
const named = (name: string) => {
  const one = [...document.querySelectorAll<HTMLElement>("button")].find((each) => said(each).startsWith(name));
  if (!one) throw new Error(`Nothing here is called "${name}": ${[...document.querySelectorAll("button")].map(said).join(" | ")}`);
  return one;
};
const press = async (name: string) => { await act(async () => named(name).click()); await settle(); };
const text = () => document.body.textContent ?? "";
const sectionSaying = (heading: string) => [...document.querySelectorAll("section")].find((one) => one.textContent!.startsWith(heading))?.textContent ?? "";

async function show(selectedId: string, scout: object = {}) {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  const start: AppState = { ...initialState, hydrated: true, connected: true, bots: [bot("scout", "Scout", { learningsWaiting: 2, ...scout }), bot("ledger", "Ledger")], selectedId, rightSide: emptyRightSide };
  await act(async () => root.render(createElement(App, { start })));
  await settle();
}

describe("the Review learnings row on a bot's first tab", () => {
  it("says how many things wait and opens them beside the chat", async () => {
    await show("scout");
    expect(said(named("Review learnings"))).toBe("Review learnings, 2 waiting");
    await press("Review learnings");
    expect(frontTab(state.rightSide!, "scout")).toEqual({ kind: "review", botId: "scout" });
    expect(text()).toContain("Scout picked these up from things it read, not from you. It doesn't use them until you approve them.");
  });

  it("is there with its number before the memories are in, and the page opens with what they brought", async () => {
    let release = () => {};
    const answers = globalThis.fetch, held = new Promise<void>((done) => { release = done; });
    vi.stubGlobal("fetch", async (...sent: Parameters<typeof fetch>) => { await held; return answers(...sent); });
    await show("scout");
    expect(said(named("Review learnings"))).toBe("Review learnings, 2 waiting");
    release();
    await settle();
    await press("Review learnings");
    expect(sectionSaying("To review")).toContain("To review2");
    expect(asked, "the row and the page share one answer").toBe(1);
  });

  it("asks a bot's other computer for the memories only when the page opens", async () => {
    await show("scout", { device: { id: "studio", name: "Studio" }, deviceOffline: false });
    expect(asked).toBe(0);
    await press("Review learnings");
    expect(asked).toBe(1);
  });

  it("is not there for a bot with nothing waiting", async () => {
    await show("ledger");
    expect(text()).not.toContain("Review learnings");
  });

  it("is not there for a bot on a device whose server does not list what waits", async () => {
    delete libraries.ledger;
    await show("ledger");
    expect(text()).toBe("");
  });
});

describe("the Review learnings tab", () => {
  it("tells the server the person has looked when it opens on something new, and not when nothing is new", async () => {
    await show("scout");
    await press("Review learnings");
    expect(sent).toEqual([]);
    act(() => root.unmount());
    await show("scout", { learningsUnseen: true });
    await press("Review learnings");
    expect(sent).toEqual(["POST /api/bots/scout/library/seen"]);
    expect(sectionSaying("To review")).toContain("To review2");
  });

  it("lists each thing with where it came from and its age", async () => {
    await show("scout");
    await press("Review learnings");
    expect(sectionSaying("To review")).toBe("To review2Harrow Studio moved to 14 Quay Street.From a web page · 40m agoRejectApproveDana Reyes now leads the Northwind account.From another bot · 1h agoRejectApprove");
    expect(text()).not.toContain("Recently learned");
  });

  it("moves an approved thing under Recently learned and removes a rejected one, then says nothing waits", async () => {
    await show("scout");
    await press("Review learnings");
    await press("Approve “Dana Reyes");
    expect(sent).toEqual(["POST /api/bots/scout/library/facts/f2/keep"]);
    expect(sectionSaying("To review")).toContain("To review1Harrow Studio");
    expect(sectionSaying("Recently learned")).toBe("Recently learnedDana Reyes now leads the Northwind account.Approved just now");
    await press("Reject “Harrow Studio");
    expect(sent.at(-1)).toBe("DELETE /api/bots/scout/library/facts/f1");
    expect(sectionSaying("To review")).toBe("To reviewNothing is waiting for your yes.");
    expect(sectionSaying("Recently learned")).not.toContain("Harrow Studio");
    expect(named("What it remembers")).toBeTruthy();
  });

  it("opens what the bot remembers in Settings, with the review still in front beside the chat", async () => {
    await show("scout");
    await press("Review learnings");
    await press("What it remembers");
    expect(state).toMatchObject({ appSettingsOpen: true, appSettingsSection: "bots" });
    expect(frontTab(state.rightSide!, "scout")).toEqual({ kind: "review", botId: "scout" });
  });
});
