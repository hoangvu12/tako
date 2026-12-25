import { Children, createElement, isValidElement, type EffectCallback, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import { EMPTY_ONBOARDING, LOCAL_VIEWER, MET_CHIEF_HINT, type WelcomeViewer } from "@/lib/onboarding";

const f = vi.hoisted(() => ({ values: [] as unknown[], index: 0, effects: [] as EffectCallback[], state: {} as any, dispatch: null as any,
  viewerEmail: undefined as string | null | undefined }));
vi.mock("react", async original => ({ ...await original<typeof import("react")>(),
  useState: (initial: unknown) => { const index = f.index++; if (!(index in f.values)) f.values[index] = typeof initial === "function" ? initial() : initial;
    return [f.values[index], (next: unknown) => { f.values[index] = typeof next === "function" ? (next as (value: unknown) => unknown)(f.values[index]) : next; }]; },
  useEffect: (effect: EffectCallback) => { f.effects.push(effect); },
  useSyncExternalStore: (_subscribe: unknown, snapshot: () => unknown) => snapshot(),
  useRef: (current: unknown) => ({ current }),
}));
vi.mock("@/state/store", () => ({ useStore: () => ({ state: f.state, dispatch: f.dispatch }), api: vi.fn().mockResolvedValue({}) }));
vi.mock("@/lib/email-gate", () => ({ emailGateDone: () => false }));
// Who Tako belongs to: unknown (as before the session answers) unless a test says otherwise.
vi.mock("@/lib/brand", () => ({ productName: () => "Tako" }));
vi.mock("./mascot-view", () => ({ TakoMark: () => null }));
vi.mock("./Avatar", async original => ({ ...await original<typeof import("./Avatar")>(), TakoAvatar: () => null }));
vi.mock("@/components/EngineLibrary", () => ({ engineReady: (instance: { snapshot: { state: string; authenticated?: boolean } }) =>
  instance.snapshot.state === "available" && instance.snapshot.authenticated !== false }));
import { AppNotices } from "./AppNotices";
import { api } from "@/state/store";

const NOW = new Date(2026, 9, 9, 12).getTime();

let storage: Map<string, string>;
let viewer: WelcomeViewer | null;

const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const render = () => { f.index = 0; f.effects = []; return renderToStaticMarkup(createElement(AppNotices, { viewer })); };
async function settle(rounds = 4) { for (let i = 0; i < rounds; i++) { render(); f.effects.forEach(effect => effect()); await flush(); } return render(); }
const launch = () => { f.values = []; return settle(); };
type Node = ReactElement<Record<string, any>>;
const nodes = (value: ReactNode): Node[] => {
  if (!isValidElement(value)) return [];
  const node = value as Node;
  if (typeof node.type === "function") return nodes((node.type as (props: unknown) => ReactNode)(node.props));
  return [node, ...Children.toArray(node.props.children).flatMap(nodes)];
};
const tree = () => { f.index = 0; f.effects = []; return nodes(AppNotices({ viewer })); };
const press = (label: string) => {
  const button = tree().find(node => node.type === "button" && (renderToStaticMarkup(node).includes(`>${label}<`) || node.props["aria-label"] === label));
  expect(button, label).toBeTruthy(); button!.props.onClick();
};
const FIRST_REPLY = [{ tasks: [{ threadId: "first", usage: { turns: 1 } }] }];
let session: Map<string, string>;
const returning = () => { f.state.bots = [{ tasks: [{ threadId: "t", createdAt: 1, usage: { turns: 50 } }] }]; };

beforeEach(() => {
  vi.clearAllMocks(); vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
  storage = new Map(); f.values = []; f.index = 0; f.effects = []; f.dispatch = vi.fn(); vi.setSystemTime(NOW);
  setLocale("en"); viewer = LOCAL_VIEWER;
  session = new Map(); f.viewerEmail = undefined;
  vi.stubGlobal("sessionStorage", { getItem: (key: string) => session.get(key) ?? null, setItem: (key: string, value: string) => session.set(key, value) });
  f.state = { connected: true, hydrated: true, bots: structuredClone(FIRST_REPLY), routines: [], instances: [{ instanceId: "claude", snapshot: { state: "available", authenticated: true } }],
    config: { onboarding: { ...EMPTY_ONBOARDING, completedAt: "2026-09-01", version: 1, hintsSeen: [] } } };
  vi.mocked(api).mockImplementation(async (_path, init) => {
    const patch = JSON.parse(String((init as RequestInit).body));
    f.state.config.onboarding.hintsSeen = patch.onboarding.hintsSeen;
    return f.state.config;
  });
  vi.stubGlobal("localStorage", { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) });
  vi.stubGlobal("window", { takoDesktop: { platform: "darwin", app: { ownPage: true } }, addEventListener: vi.fn(), removeEventListener: vi.fn() });
  vi.stubGlobal("document", { activeElement: null, body: null, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] });
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); setLocale("en"); });

describe("a routine on this computer while it sleeps", () => {
  it("gets keeping it awake while plugged in", async () => {
    returning(); f.state.routines = [{ id: "r", enabled: true, runOn: "here" }];
    const keepAwakePluggedIn = vi.fn(async () => {});
    (window.takoDesktop as Record<string, unknown>).routines = { wakeState: async () => ({ pluggedIn: false, sleptAt: NOW }), keepAwakePluggedIn };
    const html = await launch();
    expect(html).toContain("Your routines won&#x27;t run while this Mac sleeps");
    press("Keep Mac awake while plugged in");
    expect(keepAwakePluggedIn).toHaveBeenCalledWith(true);
  });

  it("stays quiet about routines another device runs", async () => {
    returning(); f.state.routines = [{ id: "r", botId: "away", enabled: true, runOn: "here" }];
    f.state.bots = [...f.state.bots, { id: "away", device: { id: "laptop-c", name: "laptop-c" }, deviceOffline: false }];
    (window.takoDesktop as Record<string, unknown>).routines = { wakeState: async () => ({ pluggedIn: false, sleptAt: NOW }), keepAwakePluggedIn: async () => {} };
    expect(await launch()).not.toContain("while this Mac sleeps");
  });

  it("waits for the first conversation after meeting the Chief to have a reply", async () => {
    f.state.routines = [{ id: "r", enabled: true, runOn: "here" }];
    (window.takoDesktop as Record<string, unknown>).routines = { wakeState: async () => ({ pluggedIn: false, sleptAt: NOW }), keepAwakePluggedIn: vi.fn(async () => {}) };
    f.state.config.onboarding.hintsSeen = [MET_CHIEF_HINT];
    f.state.bots = [{ tasks: [{ threadId: "first", usage: { turns: 0 } }] }];
    expect(await launch()).toBe("");
    f.state.bots = structuredClone(FIRST_REPLY);
    expect(await launch()).toContain("Your routines won&#x27;t run while this Mac sleeps");
  });
});
