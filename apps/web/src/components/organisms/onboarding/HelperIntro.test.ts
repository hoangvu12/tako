// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { stageIntro } from "@/lib/default-bot";
import { setLocale, t } from "@/lib/i18n";
import { publishMissedFrames } from "@/lib/live-events";
import type { Bot, InstanceInfo, Message } from "@/state/store";
import type { HelperFollowupFacts } from "../../../../../../packages/shared/helper-followup";
import { forgetAnswers } from "@/state/server-data/kept-answers";

const f = vi.hoisted(() => ({
  state: {} as Record<string, unknown>, dispatch: vi.fn(), local: false, reduced: false,
  found: null as unknown, accounts: [] as unknown[], detect: vi.fn(),
}));
vi.mock("@/state/store", () => ({
  useStore: () => ({ state: f.state, dispatch: f.dispatch }),
  api: async (path: string) => {
    if (path === "/api/connectors/accounts") return { accounts: f.accounts };
    if (path !== "/api/setup-import") return {};
    await f.detect();
    return f.found ?? {};
  },
}));
vi.mock("@/state/api", async (original) => ({ ...await original<typeof import("@/state/api")>(), api: async () => ({}) }));
vi.mock("@/components/atoms/Avatar", () => ({ BotAvatar: () => null }));
vi.mock("@/components/atoms/tako/mascot-clock", () => ({ usePrefersReducedMotion: () => f.reduced }));
vi.mock("./ConnectAi", async () => {
  const { createElement: h } = await import("react");
  return { ConnectAiDialog: ({ onClose }: { onClose: () => void }) => h("div", { "data-connect-ai": "", onClick: onClose }) };
});
vi.mock("./welcome-ai", () => ({ useWelcomeAi: () => null }));
vi.mock("@/lib/setup-import", () => ({
  localSetupImport: () => f.local,
}));
const { followupLine, INTRO_TIMING, introLine, introLines, SimpleHelperIntro } = await import("./SimpleHelperIntro");
const { chipAction, withVoiceChipShown } = await import("./HelperSetup");
const { SIMPLE_BOT_BUBBLE } = await import("@/components/organisms/chat/chat-bubble");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const claude = (ready: boolean): InstanceInfo => ({ instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude",
  snapshot: { state: ready ? "available" : "unavailable", authenticated: ready }, models: { default: "m", options: [] } });
const milo = (extra: Partial<Bot> = {}): Bot => ({ id: "milo", threadId: "t", name: "Tako", title: "", description: "", notifications: true,
  color: "chrome", unread: false, modelSelection: { instanceId: "claude", model: "m" }, messages: [], defaultBot: {}, chiefOfStaff: true, ...extra });
const intro: Message = { id: "intro", role: "bot", kind: "options", at: 1, helperIntro: true, text: "Hey! I'm Tako. I'm new here.",
  card: { title: "Hey! I'm Tako. I'm new here.", subtitle: "", options: ["What are my bots up to?"] } };
const saved = (facts: HelperFollowupFacts): Message => ({ id: "f", role: "bot", kind: "text", at: 2, text: "English", helperFollowup: facts });

let host: HTMLDivElement, root: Root;
const lines = () => [...host.querySelectorAll("[data-helper-line]")].map((node) => node.textContent);
const asks = () => [...host.querySelectorAll<HTMLElement>("[data-helper-ask]")].map((node) => node.textContent);
const chips = () => [...host.querySelectorAll<HTMLElement>("[data-helper-step]")].map((node) => node.dataset.helperStep);
const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => {}); };
const show = async (answered = false, followup?: Message) => {
  await act(async () => { root.render(createElement(SimpleHelperIntro, { botId: "milo", threadId: "t", message: intro, answered, followup })); });
  await settle();
};
const tick = async (ms: number) => {
  await act(async () => { vi.advanceTimersByTime(ms); });
  await settle();
};

beforeEach(() => {
  vi.stubEnv("VITE_TAKO_PHONE_APP", "1");
  setLocale("en");
  forgetAnswers();
  f.accounts = [];
  f.dispatch.mockReset();
  f.detect.mockReset();
  f.local = false;
  f.reduced = false;
  f.found = null;
  f.state = { connected: true, bots: [milo()], instances: [claude(true)], config: { profile: { name: "" } } };
  stageIntro(null);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("what Tako says first", () => {
  it("as the Chief: one message, who it is and that it wants one real job, never by the person's name", () => {
    expect(introLine({ name: "Tako", chief: true })).toBe("Hi! I'm Tako. Hand me one real job and I'll get it done.");
    expect(introLine({ name: "Tako", chief: true, person: "Ada" })).toBe("Hi! I'm Tako. Hand me one real job and I'll get it done.");
  });

  it("keeps a helper's hello and what it does for a Tako that is not the Chief", () => {
    expect(introLine({ name: "Tako", chief: false })).toBe(`${introLines({ name: "Tako", chief: false })[0]} ${introLines({ name: "Tako", chief: false })[1]}`);
  });

  it("a follow-up an older intro wrote never names the AI it thinks with", () => {
    const none = { apps: [], bots: 0, routines: 0 };
    expect(followupLine({ ai: "own", apps: ["Gmail", "GitHub"], bots: 0, routines: 0 })).toContain("I can already use Gmail and GitHub.");
    expect(followupLine({ ai: "none", ...none })).toBe(t("helperIntro.followup.noAi"));
    expect(followupLine({ ai: "backup", ...none })).toContain("free backup model");
  });
});

describe("in the chat (Simple mode)", () => {
  it("says one message as the chat's own bubble, then the starter card, then chips for only what is missing", async () => {
    await show();
    expect(lines()).toEqual(["Hi! I'm Tako. Hand me one real job and I'll get it done."]);
    const first = host.querySelector<HTMLElement>('[data-helper-line="0"]')!;
    expect(first.dataset.chatBubble, "the chat's own Simple bubble").toBe("simple");
    expect(first.className).toContain(SIMPLE_BOT_BUBBLE);
    expect(host.querySelector("[data-helper-start]")?.textContent).toContain("What should we start with?");
    expect(asks()).toEqual(["Help me plan my week", "Watch a price for me", "Research something for me"]);
    expect(host.querySelector("[data-helper-start] textarea")?.getAttribute("aria-label"), "and the person's own words").toBe("Something else");
    expect(chips()).toEqual(["apps", "phone"]);
  });

  it("keeps the follow-up an older intro already wrote, under its message", async () => {
    await show(true, saved({ ai: "own", apps: [], bots: 0, routines: 0 }));
    expect(lines()).toHaveLength(2);
    expect(host.querySelector("[data-helper-followup]")?.textContent).toContain("nothing's waiting on you yet");
  });

  it("shows no card or chips while the app connects or reconnects, or the transcript is still loading", async () => {
    f.state = { ...f.state, connected: false };
    await show();
    expect(chips()).toEqual([]);
    expect(host.querySelector("[data-helper-start]")).toBeNull();
    f.state = { ...f.state, connected: true, bots: [milo({ transcriptLoaded: false })] };
    await show();
    expect(host.querySelector("[data-helper-start]")).toBeNull();
    f.state = { ...f.state, bots: [milo()] };
    await show();
    expect(host.querySelector("[data-helper-start]"), "back under the message once the chat is shown").not.toBeNull();
  });

  it("offers no phone while the phone app is hidden", async () => {
    vi.stubEnv("VITE_TAKO_PHONE_APP", "0");
    await show();
    expect(chips()).toEqual(["apps"]);
  });

  it("with no AI says what is missing, with no card yet", async () => {
    f.state = { ...f.state, instances: [claude(false)] };
    await show();
    expect(lines()[1]).toBe(t("helperIntro.followup.noAi"));
    expect(host.querySelector("[data-helper-start]")).toBeNull();
    expect(chips()).toEqual(["ai", "apps", "phone"]);
  });

  it("a tapped chip stays to be tapped again", async () => {
    f.state = { ...f.state, instances: [claude(false)] };
    await show();
    await act(async () => { host.querySelector<HTMLElement>('[data-helper-step="phone"]')!.click(); });
    expect(f.dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "toggleAppSettings", section: "companion" }));
    expect(chips()).toEqual(["ai", "apps", "phone"]);
  });

  it("opens the Connect an AI dialog in place from its chip, not Settings", async () => {
    f.state = { ...f.state, instances: [claude(false)] };
    await show();
    await act(async () => { host.querySelector<HTMLElement>('[data-helper-step="ai"]')!.click(); });
    expect(host.querySelector("[data-connect-ai]")).not.toBeNull();
    expect(f.dispatch).not.toHaveBeenCalled();
  });

  it("offers the starter card on OpenCode's free model, which it never counts as the person's own AI", async () => {
    f.state = { ...f.state, instances: [{ instanceId: "opencodeGo", driverKind: "opencodeGo", displayName: "OpenCode",
      snapshot: { state: "available", authenticated: true, freeFallback: true }, models: { default: "m", options: [] } }] };
    await show();
    expect(asks()).toHaveLength(3);
    expect(chips()[0]).toBe("ai");
  });

  it("offers to bring in what this computer has, looking only from its own window", async () => {
    f.local = true;
    f.found = { memory: [{ source: "claudeCode", files: 1, notes: 2 }] };
    await show();
    expect(chips()).toEqual(["apps", "import", "phone"]);
    expect(chipAction("import")).toEqual({ type: "toggleAppSettings", open: true, section: "import" });
  });

  it("keeps the chips where they are when what this computer has is found late or looked for again", async () => {
    vi.useFakeTimers();
    f.local = true;
    let arrive = () => {};
    f.detect.mockImplementation(() => new Promise<void>((done) => { arrive = done; }));
    f.found = { memory: [{ source: "claudeCode", files: 1, notes: 2 }] };
    await show();
    await tick(3_000);
    expect(chips()).toEqual(["apps", "phone"]);
    arrive();
    await tick(50);
    expect(chips()).toEqual(["apps", "phone"]);
  });

  it("keeps the card and the chips on screen while a failed look is tried again", async () => {
    f.local = true;
    f.detect.mockRejectedValueOnce(new Error("offline"));
    await show();
    expect(chips()).toEqual(["apps", "phone"]);
    f.detect.mockImplementation(() => new Promise(() => {}));
    publishMissedFrames();
    await act(async () => { await new Promise((done) => setTimeout(done, 80)); });
    expect(f.detect).toHaveBeenCalledTimes(2);
    expect(asks()).toHaveLength(3);
    expect(chips()).toEqual(["apps", "phone"]);
  });

  it("sends a first job or the person's own words as their first message, and the message box takes the focus", async () => {
    const box = document.createElement("div");
    box.dataset.tour = "composer";
    const field = document.createElement("textarea");
    box.append(field);
    document.body.append(box);
    await show();
    await act(async () => { host.querySelector<HTMLElement>("[data-helper-ask]")!.click(); });
    await act(async () => { await new Promise((done) => requestAnimationFrame(() => done(null))); });
    expect(f.dispatch).toHaveBeenCalledWith({ type: "answerCard", botId: "milo", threadId: "t", messageId: "intro", answer: "Help me plan my week" });
    expect(document.activeElement).toBe(field);
    box.remove();
  });

  it("fits the first jobs to a connected inbox and calendar", async () => {
    f.accounts = ["gmail", "googlecalendar"].map((app) => ({ id: app, app, label: "Work", way: "sign-in", connectedAt: 1 }));
    await show();
    expect(asks()).toEqual(["Summarize my inbox", "What's on my calendar today?", "Help me plan my week"]);
  });

  it("drops the card and chips once the person has written, and no longer looks for what to bring in", async () => {
    f.local = true;
    await show(true);
    expect(lines()).toHaveLength(1);
    expect(host.querySelector("[data-helper-start]")).toBeNull();
    expect(chips()).toEqual([]);
    expect(f.detect).not.toHaveBeenCalled();
  });

  it("opens the app's own flow for each chip", () => {
    expect(chipAction("apps")).toEqual({ type: "togglePlugins", open: true, surface: "apps" });
    expect(chipAction("phone")).toMatchObject({ type: "toggleAppSettings", section: "companion" });
    expect(chipAction("voice")).toEqual({ type: "toggleAppSettings", open: true, section: "voice" });
  });

  it("offers a voice as the last chip that shows while none is set up, and not once one is", () => {
    expect(withVoiceChipShown(["apps", "phone"], true)).toEqual(["apps", "phone", "voice"]);
    expect(withVoiceChipShown(["ai", "apps", "import", "phone"], true).slice(0, 3)).toEqual(["ai", "apps", "voice"]);
    expect(withVoiceChipShown([], true)).toEqual(["voice"]);
    expect(withVoiceChipShown(["ai", "apps"], false)).toEqual(["ai", "apps"]);
  });
});

describe("as a first run lands in the chat", () => {
  it("arrives part by part: the message, then the starter card and the chips", async () => {
    vi.useFakeTimers();
    stageIntro("milo");
    await show();
    expect(lines()).toEqual([]);
    await tick(INTRO_TIMING.first);
    expect(lines()).toHaveLength(1);
    expect(host.querySelector("[data-helper-start]")).toBeNull();
    await tick(INTRO_TIMING.card);
    expect(asks()).toHaveLength(3);
    expect(chips()).toEqual(["apps", "phone"]);
  });

  it("shows everything at once with reduced motion", async () => {
    f.reduced = true;
    stageIntro("milo");
    await show();
    expect(lines()).toHaveLength(1);
    expect(asks()).toHaveLength(3);
  });
});
