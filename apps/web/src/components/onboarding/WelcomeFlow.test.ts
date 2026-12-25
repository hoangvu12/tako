// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { introStaged, stageIntro } from "@/lib/default-bot";
import { setLocale } from "@/lib/i18n";
import { EMPTY_ONBOARDING, MET_CHIEF_HINT, WELCOME_VERSION } from "@/lib/onboarding";
import type { InstanceInfo } from "@/state/store";
import { stopWaiting } from "@/lib/assistant-notes";
import type { ImportableSkill } from "../../../../../packages/shared/app-skills";

const f = vi.hoisted(() => ({ state: {} as Record<string, unknown>, dispatch: vi.fn(), api: vi.fn(), onDone: vi.fn(), skills: [] as unknown[] }));
vi.mock("@/state/store", () => ({ useStore: () => ({ state: f.state, dispatch: f.dispatch, refreshInstances: vi.fn(async () => {}), refreshModels: vi.fn() }), api: f.api }));
vi.mock("@/state/api", () => ({ api: f.api }));
// the directory has its own tests; here only that More providers opens it
vi.mock("@/components/models/ModelDirectory", () => ({ ModelDirectory: () => null }));
vi.mock("@/lib/email-gate", () => ({ setEmailGateDone: vi.fn() }));
vi.mock("@/components/Avatar", () => ({ BotAvatar: () => null, TakoAvatar: () => null }));
vi.mock("@/components/mascot-clock", () => ({ usePrefersReducedMotion: () => true }));
vi.mock("@/components/EngineSetup", async (original) => {
  const { createElement: h } = await import("react");
  return { ...(await original<typeof import("@/components/EngineSetup")>()),
    EngineSetup: ({ instance }: { instance: InstanceInfo }) => h("div", { "data-engine-setup": instance.instanceId }) };
});
const { WelcomeFlow } = await import("./WelcomeFlow");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const claude = (ready: boolean, aiTest?: InstanceInfo["aiTest"]): InstanceInfo => ({
  instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude", access: "subscription", install: { docsUrl: "https://example.test" },
  snapshot: { state: ready ? "available" : "unavailable", authenticated: ready }, models: { default: "m", options: [] }, ...(aiTest ? { aiTest } : {}),
} as InstanceInfo);
const signedOut = (instanceId: string, driverKind: string, displayName: string, method = "paste-code"): InstanceInfo => ({
  instanceId, driverKind, displayName, access: "subscription", install: { docsUrl: "https://example.test" },
  snapshot: { state: "available", authenticated: false }, authentication: { method }, models: { default: "m", options: [] },
} as InstanceInfo);
const cursor = (ready: boolean): InstanceInfo => ({ ...claude(ready), instanceId: "cursor", driverKind: "cursorAgent", displayName: "Cursor", aiTest: "passed" } as InstanceInfo);
const freeOpenCode = {
  instanceId: "opencodeGo", driverKind: "opencodeGo", displayName: "OpenCode", install: { docsUrl: "https://example.test" },
  snapshot: { state: "available", authenticated: true, freeFallback: true }, models: { default: "opencode/big-pickle", options: [] }, aiTest: "passed",
} as InstanceInfo;
const nothingSignedIn = () => [signedOut("chatgpt", "codex", "ChatGPT plan", "browser-pkce"), signedOut("claude", "claudeAgent", "Claude"),
  signedOut("cursor", "cursorAgent", "Cursor", "device-code"), signedOut("githubCopilot", "copilotAgent", "GitHub Copilot", "device-code")];
const milo = { id: "milo", threadId: "t", name: "Tako", title: "", description: "", notifications: true, color: "chrome", unread: false,
  modelSelection: { instanceId: "claude", model: "m" }, messages: [], defaultBot: {}, chiefOfStaff: true };

let host: HTMLDivElement, root: Root;
const text = () => document.body.textContent ?? "";
const step = () => document.body.querySelector<HTMLElement>("[data-welcome]")?.dataset.welcome;
const title = () => document.body.querySelector("#welcome-title")?.textContent;
const button = (label: string) => [...document.body.querySelectorAll("button")].find((node) => node.textContent === label || node.getAttribute("aria-label") === label);
const press = async (label: string) => {
  const target = button(label);
  if (!target) throw new Error(`no "${label}" button on ${step()}: ${text()}`);
  await act(async () => { target.click(); });
  await settle();
};
const settle = async () => { for (let i = 0; i < 5; i++) await act(async () => { await vi.advanceTimersByTimeAsync(10); }); };
const show = async (extra: Record<string, unknown> = {}) => {
  await act(async () => { root.render(createElement(WelcomeFlow, { onDone: f.onDone, ...extra })); });
  await settle();
};
/** Nothing of the person's own here: the AI step's Continue goes on with the free model. */
const goesOn = async () => {
  expect(step()).toBe("ai");
  await press("Continue");
};
const saved = () => f.api.mock.calls.filter(([path, init]) => path === "/api/config" && init?.method === "PUT").map(([, init]) => JSON.parse(init.body));
const memoryStorage = () => {
  const values = new Map<string, string>();
  return { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => void values.set(k, String(v)), removeItem: (k: string) => void values.delete(k), clear: () => values.clear() };
};

beforeEach(() => {
  vi.useFakeTimers();
  HTMLElement.prototype.animate = vi.fn(() => ({ onfinish: null, oncancel: null, cancel() {} }) as unknown as Animation);
  setLocale("en");
  vi.stubGlobal("localStorage", memoryStorage());
  vi.stubGlobal("sessionStorage", memoryStorage());
  f.dispatch.mockReset();
  f.onDone.mockReset();
  f.api.mockReset();
  stopWaiting();
  f.skills = [];
  f.api.mockImplementation(async (path: string, init?: { body?: string; method?: string }) => {
    if (path.endsWith("/check")) return { ok: true };
    if (path === "/api/mobile/devices") return { devices: [] };
    if (path === "/api/app-skills/import") return init?.method === "POST" ? { skills: [], failed: [], filesLeftOut: 0 } : { skills: f.skills };
    if (path === "/api/setup-import/bots") return { apps: [] };
    if (path === "/api/setup-import/grok") return { files: [], bots: [] };
    return path === "/api/instances" ? { instances: f.state.instances } : JSON.parse(init?.body ?? "{}");
  });
  // a fresh computer: nothing of the person's own signed in, the free model ready
  f.state = { hydrated: true, instances: [freeOpenCode, ...nothingSignedIn()], config: { onboarding: EMPTY_ONBOARDING, profile: { name: "" } }, bots: [milo] };
  stageIntro(null);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("the welcome", () => {
  it("opens on the welcome with nothing else to decide", async () => {
    await show();
    expect(step()).toBe("welcome");
    expect(title()).toBe("Wah! Meet Tako");
    await press("Get started");
    expect(step()).toBe("ai");
    expect(f.onDone).not.toHaveBeenCalled();
    expect(document.body.querySelector("textarea"), "nothing asks for a job").toBeNull();
  });

  it("with Claude already signed in here, goes from Get started straight to Tako's chat on Claude, connected in the background", async () => {
    f.state = { ...f.state, instances: [freeOpenCode, { ...claude(true, "passed"), found: true }], bots: [{ ...milo, modelSelection: { instanceId: "opencodeGo", model: "opencode/big-pickle" } }] };
    await show();
    await press("Get started");
    expect(step(), "no AI step: the chat opens from here").not.toBe("ai");
    const chose = f.api.mock.calls.filter(([path, init]) => path === "/api/instances/claude" && init?.method === "PATCH");
    expect(chose.map(([, init]) => JSON.parse(init.body)), "marked as theirs with no tap").toEqual([{ chosen: true }]);
    expect(f.onDone).toHaveBeenCalledExactlyOnceWith("milo");
    expect(introStaged("milo")).toBe(true);
    expect(f.dispatch, "Tako's first chat runs on Claude, not the free model").toHaveBeenCalledWith({ type: "updateBot", botId: "milo", patch: { modelSelection: { instanceId: "claude", model: "m" } } });
    await act(async () => {});
    expect(saved()).toEqual([{ onboarding: expect.objectContaining({ version: WELCOME_VERSION, hintsSeen: [MET_CHIEF_HINT] }) }]);
  });

  it("a found AI whose test went unanswered isn't skipped to: the AI step shows why", async () => {
    f.state = { ...f.state, instances: [freeOpenCode, { ...claude(true, "failed"), found: true }] };
    await show();
    await press("Get started");
    expect(step()).toBe("ai");
    expect(document.body.querySelector("[role=alert]")?.textContent).toContain("Claude");
  });
});

describe("connecting an AI", () => {
  it("shows every AI as a button with its name, and opens the picked one's own sign-in under the grid", async () => {
    f.state = { ...f.state, instances: nothingSignedIn() };
    await show();
    await press("Get started");
    expect(step()).toBe("ai");
    expect(title()).toBe("Connect your AI");
    expect([...document.body.querySelectorAll<HTMLElement>("[data-funnel-ai]")].map((tile) => tile.dataset.funnelAi), "all eight, whatever the server lists")
      .toEqual(["chatgpt", "claude", "grok", "antigravity", "cursor", "copilot", "openrouter", "local"]);
    expect(f.api.mock.calls.some(([, init]) => init?.method === "PATCH"), "nothing found here: nothing marked").toBe(false);
    f.api.mockImplementation(async (path: string) => {
      if (path === "/api/instances?fresh=1") return { instances: f.state.instances };
      if (path === "/api/instances/claude/auth/start") return { auth: { phase: "waiting", flowId: "c1", authorizationUrl: "https://claude.ai/oauth/authorize?x=1" } };
      return {};
    });
    await press("Claude");
    expect(document.body.querySelector("[data-funnel-ai-connect=claude]")).not.toBeNull();
    expect(document.body.querySelector("[data-sign-in=paste]"), "the sign-in opened in the browser, the code goes here").not.toBeNull();
    expect(f.api).toHaveBeenCalledWith("/api/instances/claude/auth/start", expect.objectContaining({ method: "POST" }));
    await press("ChatGPT");
    expect(f.api, "picking another cancels the one under way").toHaveBeenCalledWith("/api/instances/claude/auth/cancel", expect.objectContaining({ method: "POST" }));
    expect(document.body.querySelector("[data-funnel-ai-connect=claude]")).toBeNull();
    await press("More providers or use an API key");
    expect(document.body.querySelector("[data-connect-ai]")).not.toBeNull();
    expect(document.body.querySelector("[data-connect-ai] h2")?.textContent, "it opens on every other provider").toBe("More providers or use an API key");
  });

  it("a card the server doesn't list still works: one switched off comes back, anything else opens every other provider", async () => {
    const base = f.api.getMockImplementation()!;
    f.api.mockImplementation(async (path: string, init?: { body?: string; method?: string }) =>
      path === "/api/instances/hidden" ? { instances: [{ instanceId: "grok", driverKind: "grokAgent", displayName: "Grok" }] } : base(path, init));
    await show({ initialBeat: "ai" });
    expect(document.body.querySelector("[data-funnel-ai=grok][data-missing]")).not.toBeNull();
    await press("Grok");
    expect(f.api).toHaveBeenCalledWith("/api/instances/grok", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ hidden: false }) }));
    await press("Antigravity");
    expect(document.body.querySelector("[data-connect-ai]"), "not here at all: every other provider").not.toBeNull();
  });

  it("shows connected AIs first, as connected and not to be pressed again, with Continue ready and more still to add", async () => {
    const focus = vi.fn(async () => true);
    vi.stubGlobal("takoDesktop", { focusWindow: focus });
    f.state = { ...f.state, instances: [cursor(true), { ...claude(true), instanceId: "chatgpt", driverKind: "codex", displayName: "ChatGPT plan" } as InstanceInfo, signedOut("claude", "claudeAgent", "Claude")] };
    await show({ initialBeat: "ai" });
    expect(title()).toBe("Connect your AI");
    expect([...document.body.querySelectorAll<HTMLElement>("[data-funnel-ai]")].map((tile) => tile.dataset.funnelAi), "the connected ones lead")
      .toEqual(["chatgpt", "cursor", "claude", "grok", "antigravity", "copilot", "openrouter", "local"]);
    const connected = [...document.body.querySelectorAll<HTMLElement>("[data-funnel-ai][data-connected]")].map((tile) => tile.dataset.funnelAi);
    expect(connected).toEqual(["chatgpt", "cursor"]);
    expect(document.body.querySelector("[data-funnel-ai=cursor]")?.tagName, "a connected AI is not a button").toBe("DIV");
    expect(button("Continue")?.className).toContain("ui-button-primary");
    expect(button("Continue")?.disabled).toBe(false);
    expect(document.body.querySelector("button[data-funnel-ai=claude]"), "another can still be added").not.toBeNull();
    await press("Continue");
    expect(f.onDone).toHaveBeenCalledExactlyOnceWith("milo");
  });

  it("with nothing connected, Continue goes on with the free model and says so; a found sign-in that didn't answer isn't connected and says why", async () => {
    f.state = { ...f.state, instances: [freeOpenCode, ...nothingSignedIn()] };
    await show();
    await press("Get started");
    expect(document.body.querySelector("[data-funnel-free-line]")?.textContent).toBe("Your bots use the free model until you connect one.");
    expect(button("Continue")?.disabled).toBe(false);
    await press("Continue");
    expect(f.onDone).toHaveBeenCalledOnce();
    expect(f.dispatch, "the free model is a stand-in, never pinned").not.toHaveBeenCalledWith(expect.objectContaining({ patch: expect.objectContaining({ modelSelection: expect.anything() }) }));
    await act(async () => root.unmount());
    root = createRoot(host);
    f.onDone.mockReset();
    f.api.mockClear();
    f.state = { ...f.state, instances: [freeOpenCode, { ...claude(true, "failed"), found: true }] };
    await show({ initialBeat: "ai" });
    expect(document.body.querySelector("[role=alert]")?.textContent).toContain("Claude");
    expect(f.api.mock.calls.some(([path, init]) => path === "/api/instances/claude" && init?.method === "PATCH"), "not connected by itself").toBe(false);
  });

  it("waits on free models while they download, and offers Set up later when none is coming", async () => {
    f.state = { ...f.state, instances: nothingSignedIn(), config: { ...(f.state.config as object), freeBackupDownloading: true } };
    await show();
    await press("Get started");
    expect(button("Continue")?.disabled, "nothing to answer yet").toBe(true);
    expect(document.body.querySelector("[data-funnel-free-line]")?.textContent).toContain("getting ready");
    f.state = { ...f.state, instances: [freeOpenCode, ...nothingSignedIn()], config: { ...(f.state.config as object), freeBackupDownloading: undefined } };
    await show();
    expect(button("Continue")?.disabled).toBe(false);

    f.state = { ...f.state, instances: nothingSignedIn() };
    await show();
    expect(button("Continue")?.disabled).toBe(true);
    expect(f.onDone).not.toHaveBeenCalled();
    await press("Set up later");
    expect(f.onDone).toHaveBeenCalledOnce();
  });

  it("an AI still being checked holds nothing up: it's connected and Continue is ready", async () => {
    const base = f.api.getMockImplementation()!;
    f.api.mockImplementation(async (path: string, init?: object) => (path.endsWith("/check") ? new Promise(() => {}) : base(path, init)));
    f.state = { ...f.state, instances: [claude(true, "testing")] };
    await show({ initialBeat: "ai" });
    expect(document.body.querySelector("[data-funnel-ai=claude][data-connected]")).not.toBeNull();
    expect(button("Continue")?.disabled).toBe(false);
  });
});

describe("choosing a voice", () => {
  const noVoiceYet = () => {
    f.state = { ...f.state, config: { onboarding: EMPTY_ONBOARDING, profile: { name: "" }, voice: { callService: null, dictationService: null, language: "auto" } } };
    const base = f.api.getMockImplementation()!;
    f.api.mockImplementation((path: string, init?: object) => (
      path === "/api/voice/services" ? Promise.resolve({ services: [{ id: "deepgram", calls: true, dictation: true, configured: false }] })
        : path === "/api/voice/local" ? Promise.resolve({ available: true, model: { phase: "missing" }, downloadBytes: 185 * 1024 * 1024, speeds: { kind: "stops", stops: [1] }, voices: [], defaultVoice: "" })
          : base(path, init)));
  };
  const voiceSaves = () => f.api.mock.calls.filter(([path]) => path === "/api/voice/settings");

  it("comes after the AI on a computer with no voice, and skipping it saves nothing", async () => {
    noVoiceYet();
    await show();
    await press("Get started");
    await goesOn();
    expect(step()).toBe("voice");
    expect(button("Continue"), "nothing is ready to go on with").toBeUndefined();
    await press("Skip for now");
    await act(async () => {});
    expect(f.onDone, "the chat comes after it").toHaveBeenCalledOnce();
    expect(voiceSaves()).toEqual([]);
  });

  it("uses the voice on this computer for calls and dictation once its download is under way", async () => {
    noVoiceYet();
    const base = f.api.getMockImplementation()!;
    f.api.mockImplementation((path: string, init?: object) => (
      path === "/api/voice/local" ? Promise.resolve({ available: true, model: { phase: "downloading", received: 1, total: 2 }, downloadBytes: 2, speeds: { kind: "stops", stops: [1] }, voices: [], defaultVoice: "" }) : base(path, init)));
    await show();
    await press("Get started");
    await goesOn();
    await press("On this computer");
    await press("Continue");
    expect(voiceSaves().map(([, init]) => JSON.parse(init.body))).toEqual([{ callService: "local", dictationService: "local" }]);
  });
});

describe("bringing skills", () => {
  const skill = (name: string, more: Partial<ImportableSkill> = {}): ImportableSkill => ({ id: `id-${name}`, name, description: `Does ${name}`, app: "claudeCode", ...more });
  const lots = () => [...Array.from({ length: 14 }, (_, at) => skill(`claude-${at + 1}`, at < 6 ? { uses: at + 1 } : {})), skill("sql-check", { app: "codex" }), skill("release-notes", { app: "codex" })];
  const rows = () => [...document.body.querySelectorAll<HTMLElement>("[role=checkbox]")];
  const ticked = () => rows().filter((row) => row.getAttribute("aria-checked") === "true").map((row) => row.textContent);
  const brought = () => f.api.mock.calls.filter(([path, init]) => path === "/api/app-skills/import" && init?.method === "POST").map(([, init]) => JSON.parse(init.body));
  const toSkills = async () => {
    await show();
    await press("Get started");
    await goesOn();
    expect(step()).toBe("skills");
  };

  it("with many, ticks the ones used most and brings what is ticked to the first bot, then opens its chat", async () => {
    f.skills = lots();
    await toSkills();
    expect(title()).toBe("Bring your skills");
    expect(f.onDone).not.toHaveBeenCalled();
    expect(ticked()).toEqual([6, 5, 4, 3].map((at) => `claude-${at}Does claude-${at}`));
    expect(text()).toContain("You use these most");
    expect(text(), "the rest of Claude Code's, and all of Codex's").toMatch(/Claude Code10 more.*Codex2sql-check/);
    await act(async () => { rows().find((row) => row.textContent?.startsWith("claude-4"))!.click(); });
    await act(async () => { rows().find((row) => row.textContent?.startsWith("sql-check"))!.click(); });
    await press("Import 4 skills");
    expect(brought()).toEqual([{ ids: ["id-claude-6", "id-claude-5", "id-claude-3", "id-sql-check"], botId: "milo" }]);
    expect(f.onDone).toHaveBeenCalledExactlyOnceWith("milo");
  });

  it("with a few, is one list without a search, and Not now brings nothing", async () => {
    f.skills = [skill("travel"), skill("pdf", { app: "codex" }), skill("email", { uses: 3 })];
    await toSkills();
    expect(document.body.querySelector("input[type=search]")).toBeNull();
    expect(rows().map((row) => row.textContent)).toEqual(["emailDoes email", "travelDoes travel", "pdfDoes pdf"]);
    expect(ticked()).toEqual(["emailDoes email"]);
    await press("Not now");
    expect(brought()).toEqual([]);
    expect(f.onDone).toHaveBeenCalledExactlyOnceWith("milo");
  });

  it("stays when one can't come in and says which, so it can be tried again or left", async () => {
    f.skills = [skill("travel", { uses: 2 })];
    const base = f.api.getMockImplementation()!;
    let failed = ["travel"];
    f.api.mockImplementation(async (path: string, init?: { method?: string }) => (path === "/api/app-skills/import" && init?.method === "POST" ? { skills: [], failed, filesLeftOut: 0 } : base(path, init)));
    await toSkills();
    await press("Import 1 skill");
    expect(document.body.querySelector("[role=alert]")?.textContent).toBe("Couldn't import travel.");
    expect(f.onDone).not.toHaveBeenCalled();
    failed = [];
    await press("Import 1 skill");
    expect(f.onDone).toHaveBeenCalledOnce();
  });

  it("comes up even when the person is quicker than the look for skills", async () => {
    let found: (answer: unknown) => void = () => {};
    const base = f.api.getMockImplementation()!;
    f.api.mockImplementation((path: string, init?: object) => (path === "/api/app-skills/import" ? new Promise((resolve) => { found = resolve; }) : base(path, init)));
    f.state = { ...f.state, instances: [{ ...claude(true, "passed"), found: true }] };
    await show();
    await press("Get started");
    expect(f.onDone).not.toHaveBeenCalled();
    await act(async () => found({ skills: [skill("travel")] }));
    await settle();
    expect(step()).toBe("skills");
    expect(document.body.querySelector("[data-funnel-progress]")?.getAttribute("data-funnel-progress")).toBe("2/2");
  });
});

describe("on the desktop app", () => {
  const desktop = (extra: Record<string, unknown> = {}) => vi.stubGlobal("takoDesktop", { app: { ownPage: true }, requireUserPresence: async () => true, ...extra });

  it("with nothing of the person's own here, is two screens: the hello, then connecting an AI, then the chat; never where bots live, bringing in or the phone", async () => {
    vi.stubEnv("VITE_TAKO_PHONE_APP", "1");
    desktop({ platform: "darwin" });
    await show();
    expect(step()).toBe("welcome");
    expect(title()).toBe("Wah! Meet Tako");
    await press("Get started");
    expect(step()).toBe("ai");
    expect(document.body.querySelector("[data-funnel-progress]")?.getAttribute("data-funnel-progress")).toBe("2/2");
    await press("Back");
    expect(step()).toBe("welcome");
    await press("Get started");
    await goesOn();
    expect(f.onDone).toHaveBeenCalledExactlyOnceWith("milo");
    expect(introStaged("milo"), "Tako speaks first in its chat").toBe(true);
  });

  it("warms the free model up while the hello shows", async () => {
    f.state = { ...f.state, instances: [freeOpenCode, ...nothingSignedIn()] };
    desktop();
    await show();
    expect(step()).toBe("welcome");
    expect(f.api).toHaveBeenCalledWith("/api/instances/opencodeGo/check", expect.objectContaining({ method: "POST" }));
  });

  it("a run saved on a screen it no longer shows resumes on the AI choice", async () => {
    desktop();
    for (const beat of ["account", "checkout", "place", "bring", "making", "phone", "permissions"]) {
      localStorage.setItem("tako.onboarding.welcomeDraft", JSON.stringify({ version: WELCOME_VERSION, beat }));
      await show();
      expect(step(), beat).toBe("ai");
      await act(async () => root.unmount());
      root = createRoot(host);
    }
  });
});

describe("Tako as the Chief", () => {
  it("makes Tako the Chief only where there is none", async () => {
    f.state = { ...f.state, bots: [{ ...milo, chiefOfStaff: false }] };
    await show();
    await press("Get started");
    await goesOn();
    expect(f.dispatch).toHaveBeenCalledWith({ type: "updateBot", botId: "milo", patch: { welcomed: true, chiefOfStaff: true } });
  });

  it("lands on no bot where another bot is already the Chief", async () => {
    f.state = { ...f.state, bots: [{ ...milo, chiefOfStaff: false }, { ...milo, id: "research", threadId: "r", name: "Research", defaultBot: undefined, chiefOfStaff: true }] };
    await show();
    await press("Get started");
    await goesOn();
    expect(f.dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "updateBot" }));
    expect(f.onDone).toHaveBeenCalledExactlyOnceWith(null);
  });
});

describe("other first runs", () => {
  it("a replay from Settings records nothing about a first chat", async () => {
    f.state = { ...f.state, config: { onboarding: { ...EMPTY_ONBOARDING, completedAt: "2026-09-01T00:00:00.000Z", version: WELCOME_VERSION } } };
    await show({ replay: true });
    await press("Get started");
    await goesOn();
    await act(async () => {});
    expect(f.onDone).toHaveBeenCalledOnce();
    expect(saved()[0].onboarding).not.toHaveProperty("hintsSeen");
    expect(introStaged("milo"), "a replay lands in a chat that may be long under way").toBe(false);
  });
});

describe("the funnel's back button", () => {
  it("starts clear of macOS's traffic lights, and in the corner elsewhere", async () => {
    const { FunnelBar } = await import("./FunnelSteps");
    const { DesktopCapabilitiesProvider } = await import("../DesktopCapabilities");
    const { cacheDesktopCapabilities, initialDesktopCapabilities } = await import("@/lib/desktop");
    const backAt = async (platform: string | null) => {
      vi.stubGlobal("takoDesktop", platform ? { platform, getCapabilities: async () => initialDesktopCapabilities() } : undefined);
      cacheDesktopCapabilities(initialDesktopCapabilities());
      await act(async () => { root.render(createElement(DesktopCapabilitiesProvider, null, createElement(FunnelBar, { at: 1, count: 3, onBack: () => {} }))); });
      await settle();
      return document.body.querySelector<HTMLElement>("[data-funnel-back]")!.getAttribute("data-funnel-back");
    };
    expect(await backAt("darwin")).toBe("clear-of-traffic-lights");
    await act(async () => root.unmount());
    root = createRoot(host);
    expect(await backAt("win32"), "Windows keeps its caption buttons on the right").toBe("");
  });
});
