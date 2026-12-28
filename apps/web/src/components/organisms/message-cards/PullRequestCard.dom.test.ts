// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import type { PullRequest } from "../../../../../../packages/shared/pull-request";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import type { AppState, Bot, InstanceInfo } from "@/state/store";

const { ChatView } = await import("@/components/organisms/chat/ChatView");
const { BotEditorStore, initialState } = await import("@/state/store");

const PULL: PullRequest = { state: "open", title: "Show low tide times", description: "", author: { login: "mara-k" }, head: "feat/low-tide", base: "main", additions: 212, deletions: 18 };
const MINUTES = 60_000;

let root: Root;
let github: "answers" | "refuses" | "is out of reach";
let asked: number;
let inFront: boolean;
let pull: PullRequest;
let number = 100;

const link = () => `https://github.com/birch/tide-times/pull/${number}`;
const alone = () => `Here it is.\n\n${link()}\n\nIt went in on Friday.`;

const show = (text = alone()) => act(async () => {
  const bot: Bot = {
    id: "otto", name: "Otto", threadId: "otto-chat", mainThreadId: "otto-chat", title: "", description: "", notifications: true, color: "orange", unread: false,
    modelSelection: { instanceId: "fake", model: "fake" }, tasks: [{ threadId: "otto-chat", title: "Otto", createdAt: 1 }], transcriptLoaded: true,
    messages: [{ id: `reply-${number}`, role: "bot", kind: "text", at: Date.UTC(2026, 11, 23, 12), text, turnTerminal: true }],
  };
  const state: AppState = {
    ...initialState, hydrated: true, connected: true, selectedId: "otto", bots: [bot],
    instances: [{ instanceId: "fake", driverKind: "codex", displayName: "Fake", snapshot: { state: "available" }, models: { options: [] } } as unknown as InstanceInfo],
    config: { features: {} } as AppState["config"],
  };
  const value = { state, dispatch: () => {}, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  root.render(createElement(BotEditorStore, { value, children: createElement(ChatView, { bot }) }));
});
const pullLink = () => document.querySelector<HTMLAnchorElement>(`a[href="${link()}"]`);
const seen = () => pullLink()?.textContent?.includes(PULL.title) ? "card" : pullLink() ? "link" : "nothing yet";
const later = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const happens = (event: "focus" | "online") => act(async () => { window.dispatchEvent(new Event(event)); await vi.advanceTimersByTimeAsync(0); });

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  setLocale("en");
  number += 1;
  forgetAnswers();
  pull = PULL;
  github = "answers";
  asked = 0;
  inFront = true;
  vi.spyOn(document, "hasFocus").mockImplementation(() => inFront);
  vi.stubGlobal("IntersectionObserver", class {
    constructor(private readonly report: (changes: Array<{ isIntersecting: boolean; target: Element }>) => void) {}
    observe(target: Element) { this.report([{ isIntersecting: true, target }]); }
    unobserve() {}
    disconnect() {}
  });
  vi.stubGlobal("fetch", async (url: unknown) => {
    if (!String(url).includes("/pull-request?")) return Response.json({});
    asked += 1;
    return github === "is out of reach" ? Response.json({ error: "GitHub did not answer in time" }, { status: 504 }) : Response.json({ pullRequest: github === "answers" ? pull : null });
  });
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  localStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("a pull request's card in an open window", () => {
  it("stays while GitHub is out of reach, and is the link again once GitHub refuses", async () => {
    await show();
    await later(0);
    expect(seen()).toBe("card");
    github = "is out of reach";
    await later(4 * MINUTES);
    expect(seen()).toBe("card");
    github = "refuses";
    await later(2 * MINUTES);
    expect(seen()).toBe("link");
  });

  it.each(["focus", "online"] as const)("is asked for again after a failed first try, on %s", async (event) => {
    github = "is out of reach";
    await show();
    await later(0);
    expect(seen()).toBe("link");
    github = "answers";
    await happens(event);
    expect(seen()).toBe("card");
  });

  it("asks nothing while another window is in front", async () => {
    inFront = false;
    await show();
    await later(4 * MINUTES);
    await happens("online");
    expect(asked).toBe(0);
    inFront = true;
    await happens("focus");
    expect(seen()).toBe("card");
  });
});

describe("a pull request's card in a chat that is opened again", () => {
  const leave = async () => { await act(async () => root.render(null)); await later(1_000); };

  it("shows at once and asks nothing within two minutes, and asks once it is older", async () => {
    await show();
    await later(0);
    await leave();
    await show();
    expect(seen()).toBe("card");
    expect(asked).toBe(1);
    await leave();
    await later(3 * MINUTES);
    expect(asked).toBe(1);
    await show();
    expect(seen()).toBe("card");
    await later(0);
    expect(asked).toBe(2);
  });

  it("is never asked for again once the pull request is merged", async () => {
    pull = { ...PULL, state: "merged" };
    await show();
    await later(10 * MINUTES);
    await leave();
    await show();
    await later(10 * MINUTES);
    expect(seen()).toBe("card");
    expect(asked).toBe(1);
  });
});

describe("a pull request in a reply that says more", () => {
  it("is a card between the words above and below it", async () => {
    await show();
    await later(0);
    expect(document.body.textContent).toMatch(/Here it is\..*Show low tide times.*It went in on Friday\./s);
  });

  it("holds its place while GitHub is asked, where GitHub has answered before", async () => {
    await show();
    await later(0);
    number += 1;
    inFront = false;
    await show();
    expect(seen()).toBe("nothing yet");
    inFront = true;
    await happens("focus");
    expect(seen()).toBe("card");
  });

  it("keeps its own words inside a sentence, with the card on hover", async () => {
    await show(`The fix is in [the tide change](${link()}), since Friday.`);
    await later(0);
    expect(document.body.textContent).toContain("The fix is in the tide change, since Friday.");
    await act(async () => { for (const type of ["pointerover", "pointerenter"]) pullLink()!.dispatchEvent(new PointerEvent(type, { bubbles: type === "pointerover", pointerType: "mouse" })); await vi.advanceTimersByTimeAsync(400); });
    expect(document.querySelector("[role=tooltip]")?.textContent).toContain(PULL.title);
  });
});
