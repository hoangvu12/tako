// @vitest-environment happy-dom
// Pages get the bridge the real preload builds for them and the capabilities the real builder reports.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { createElement, useReducer, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { AppState, Bot } from "@/state/store";

type Desktop = { capabilities: DesktopCapabilities; ready: boolean };
const fixture = vi.hoisted(() => ({ desktop: null as Desktop | null }));
vi.mock("./DesktopCapabilities", async (importOriginal) => {
  const real = await importOriginal<typeof import("./DesktopCapabilities")>();
  return {
    ...real,
    useDesktopCapabilities: () => {
      const detected = real.useDesktopCapabilities();
      return fixture.desktop ?? detected;
    },
  };
});

const stored = new Map<string, string>();
const storage = {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => void stored.set(key, value),
  removeItem: (key: string) => void stored.delete(key),
};
vi.stubGlobal("localStorage", storage);

const { CallButton, CallOverlay } = await import("./CallView");
const { registerPhoneVoice } = await import("@/lib/voice-input/device");
const { BotEditorStore, initialState, reducer } = await import("@/state/store");
const { currentCall, endCall } = await import("@/lib/call");
const { cacheDesktopCapabilities, initialDesktopCapabilities } = await import("@/lib/desktop");

const { desktopCapabilities } = createRequire(import.meta.url)("../../../desktop/capabilities.cjs") as {
  desktopCapabilities(options: { platform: string; remote?: boolean; placeSpeech?: boolean; env?: Record<string, string>; homeDir?: string }): DesktopCapabilities;
};
const PRELOAD = readFileSync(join(process.cwd(), "apps", "desktop", "preload.cjs"), "utf8");
const LOCAL_ORIGIN = "http://127.0.0.1:8799";
const CLOUD_ORIGIN = "https://tako-t-0123456789ab.fly.dev";

type Bridge = NonNullable<Window["takoDesktop"]>;
type Platform = "darwin" | "win32" | "linux";
let invoked: Array<{ channel: string; args: unknown[] }>;

function desktopApp(platform: Platform, page: "this-computer" | "a-server"): { bridge: Bridge; desktop: Desktop } {
  let bridge: Bridge | undefined;
  runInNewContext(PRELOAD, {
    process: { platform, argv: [`--tako-local-origin=${LOCAL_ORIGIN}`] },
    location: { origin: page === "this-computer" ? LOCAL_ORIGIN : CLOUD_ORIGIN },
    TextEncoder,
    localStorage: { getItem: () => null },
    require: () => ({
      webUtils: {},
      contextBridge: { exposeInMainWorld: (_name: string, value: Bridge) => { bridge = value; } },
      ipcRenderer: { on() {}, removeListener() {}, send() {}, invoke: async (channel: string, ...args: unknown[]) => answer(channel, args) },
    }),
  });
  const capabilities = desktopCapabilities({ platform, remote: page === "a-server", env: {}, homeDir: "/Users/ada" });
  return { bridge: bridge!, desktop: { capabilities, ready: true } };
}
/** Another server the person chose, open as the window's server: main answers place:page for it. */
function chosenServer(platform: Platform) {
  let bridge: Bridge | undefined;
  const heard = new Set<(event: unknown, line: unknown) => void>();
  runInNewContext(PRELOAD, {
    process: { platform, argv: [`--tako-local-origin=${LOCAL_ORIGIN}`] },
    location: { origin: "https://bots.example.test" },
    TextEncoder,
    localStorage: { getItem: () => null },
    require: () => ({
      webUtils: {},
      contextBridge: { exposeInMainWorld: (_name: string, value: Bridge) => { bridge = value; } },
      ipcRenderer: {
        on: (channel: string, handler: (event: unknown, line: unknown) => void) => { if (channel === "speech:transcript") heard.add(handler); },
        removeListener: (_channel: string, handler: (event: unknown, line: unknown) => void) => { heard.delete(handler); },
        send() {},
        sendSync: (channel: string) => channel === "place:page",
        invoke: async (channel: string, ...args: unknown[]) => answer(channel, args),
      },
    }),
  });
  const capabilities = desktopCapabilities({ platform, remote: true, placeSpeech: true, env: {}, homeDir: "/Users/ada" });
  return { bridge: bridge!, desktop: { capabilities, ready: true }, say: (line: unknown) => { for (const handler of heard) handler({}, line); } };
}
async function answer(channel: string, args: unknown[]): Promise<unknown> {
  invoked.push({ channel, args });
  if (channel === "desktop:capabilities") return fixture.desktop?.capabilities;
  return undefined;
}
function open(app: { bridge: Bridge; desktop: Desktop }) {
  (window as { takoDesktop?: Bridge }).takoDesktop = app.bridge;
  fixture.desktop = app.desktop;
  cacheDesktopCapabilities(app.desktop.capabilities);
}

const ada: Bot = {
  id: "ada", threadId: "thread-ada", name: "Ada", title: "", description: "", color: "green",
  notifications: true, unread: false, messages: [], voice: "voice-1",
  modelSelection: { instanceId: "claude", model: "m" },
};
const SERVER = { tts: { configured: true, ready: true, voice: "preset" } } as AppState["config"];
const THIS_COMPUTER = { tts: { configured: true, ready: true, voice: "voice-1" } } as AppState["config"];
let actions: Array<{ type: string }> = [];
function Page({ config, children }: { config: AppState["config"]; children: ReactNode }) {
  const [state, reduce] = useReducer(reducer, { ...initialState, config, bots: [ada] });
  const dispatch: typeof reduce = (action) => { actions.push(action); reduce(action); };
  const value = { state, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  return createElement(BotEditorStore, { value, children });
}

let root: Root;
let container: HTMLElement;
let requests: Array<{ path: string; method: string; body: unknown }>;
function chat(config: AppState["config"], bot = ada) {
  flushSync(() => root.render(createElement(Page, {
    config,
    children: [
      createElement(CallButton, { key: "call", bot }),
      createElement(CallOverlay, { key: "overlay", bot }),
    ],
  })));
}
const callButton = () => container.querySelector<HTMLButtonElement>("[data-call-button]");
const press = (element: Element | null) => {
  if (!element) throw new Error("nothing to press");
  flushSync(() => (element as HTMLElement).click());
};
const text = () => container.textContent ?? "";

beforeEach(() => {
  vi.stubGlobal("localStorage", storage);
  stored.clear();
  fixture.desktop = null;
  delete (window as { takoDesktop?: Bridge }).takoDesktop;
  cacheDesktopCapabilities(initialDesktopCapabilities());
  requests = [];
  invoked = [];
  actions = [];
  vi.stubGlobal("fetch", async (path: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    const body = typeof init.body === "string" ? JSON.parse(init.body) : undefined;
    requests.push({ path, method, body });
    return new Response(JSON.stringify({ error: "not here" }), { status: 404 });
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  flushSync(() => root.unmount());
  container.remove();
  endCall();
  fixture.desktop = null;
  delete (window as { takoDesktop?: Bridge }).takoDesktop;
  registerPhoneVoice(null);
  vi.unstubAllGlobals();
});

describe("a computer the built-in calls can or cannot listen on", () => {
  it.each([
    ["a server's page in the Mac app", "darwin", "a-server", SERVER, "They listen with your Mac's own speech recognition, which only bots on this Mac can use."],
    ["a server's page in the Windows app", "win32", "a-server", SERVER, "They listen from this computer's own window, so only bots on this computer can use them."],
    ["a server's page in the Linux app", "linux", "a-server", SERVER, "They listen from this computer's own window, so only bots on this computer can use them."],
    ["the Linux app with no Fish Audio key", "linux", "this-computer", THIS_COMPUTER, "Add a Fish Audio key in settings → API keys."],
  ] as const)("on %s, the button says why there is no call and starts none", (_where, platform, page, config, reason) => {
    open(desktopApp(platform, page));
    chat(config);
    press(callButton());
    expect(text()).toContain("Call unavailable");
    expect(text()).toContain(reason);
    expect(currentCall()).toBeNull();
  });

  // Windows listens on its own speech engine since 92025211a; Fish Audio is how Linux listens
  it.each([
    ["the Mac app", "darwin", THIS_COMPUTER],
    ["the Windows app", "win32", THIS_COMPUTER],
    ["the Linux app with a Fish Audio key", "linux", { ...THIS_COMPUTER, savedKeys: { fishAudioKey: { configured: true } } } as AppState["config"]],
  ] as const)("on this computer in %s, the button calls", (_where, platform, config) => {
    open(desktopApp(platform, "this-computer"));
    chat(config);
    expect(callButton()?.getAttribute("aria-label")).toBe("Call Ada");
    press(callButton());
    expect(currentCall()).toBe("ada");
  });
});

describe("calling a bot wherever it runs", () => {
  const sent = () => actions.filter((action) => action.type === "send");

  it.each(["darwin", "win32"] as const)("on another server the person chose, in the %s app, the call listens here and each turn goes out as a message", async (platform) => {
    const server = chosenServer(platform);
    open(server);
    chat(SERVER);
    expect(callButton()?.getAttribute("aria-label")).toBe("Call Ada");
    press(callButton());
    expect(text()).not.toContain("Call unavailable");
    expect(currentCall()).toBe("ada");
    await vi.waitFor(() => expect(invoked).toContainEqual({ channel: "speech:start", args: [{ endpointMs: 1_200 }] }));
    flushSync(() => server.say({ text: "what is on today", partial: false }));
    expect(sent()).toEqual([expect.objectContaining({ botId: "ada", threadId: "thread-ada", text: "what is on today" })]);
    expect(requests.filter((request) => request.method !== "GET")).toEqual([]);
  });

  it("in the phone app, the phone's own recognizer listens and each turn goes out as a message", async () => {
    let heard: ((line: { partial?: boolean; text?: string }) => void) | undefined;
    const speechStart = vi.fn(async (_options?: { endpointMs?: number }) => {});
    registerPhoneVoice({
      os: "ios",
      secrets: { get: async () => null, set: async () => {}, remove: async () => {} },
      speech: {
        speechStart, speechStop: async () => {}, speechFinish: async () => {},
        onSpeechTranscript: (cb) => { heard = cb; return () => { heard = undefined; }; },
        onSpeechEnd: () => () => {},
      },
    });
    chat(SERVER);
    expect(callButton()?.getAttribute("aria-label")).toBe("Call Ada");
    press(callButton());
    expect(text()).not.toContain("Call unavailable");
    expect(currentCall()).toBe("ada");
    await vi.waitFor(() => expect(speechStart).toHaveBeenCalledWith({ endpointMs: 1_200, locale: expect.stringMatching(/^en/) }));
    flushSync(() => heard?.({ text: "remind me at five", partial: false }));
    expect(sent()).toEqual([expect.objectContaining({ botId: "ada", threadId: "thread-ada", text: "remind me at five" })]);
  });

  it("listens in the bot's own call language, as dictation would, when the panel names one", async () => {
    const server = chosenServer("darwin");
    open(server);
    chat(SERVER, { ...ada, voiceLanguage: "pt-BR" });
    press(callButton());
    await vi.waitFor(() => expect(invoked).toContainEqual({ channel: "speech:start", args: [{ endpointMs: 1_200, locale: "pt-BR" }] }));
  });

  it("on a page no one chose, there is no call and nothing listens", () => {
    open(desktopApp("darwin", "a-server"));
    chat(SERVER);
    press(callButton());
    expect(invoked.map(({ channel }) => channel)).not.toContain("speech:start");
    expect(sent()).toEqual([]);
  });
});
