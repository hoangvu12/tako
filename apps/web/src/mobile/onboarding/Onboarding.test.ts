// @vitest-environment happy-dom
import { act, createElement, Fragment, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import { PlatformContext, webPlatform, type MobilePlatform } from "../platform";
import { Onboarding } from "./Onboarding";
import { redeemPairing } from "../connection/pair";

vi.mock("@/components/Avatar", () => ({ TakoAvatar: () => createElement("span"), BotAvatar: () => createElement("span") }));
// steps swap without waiting on exit animations, so each choice lands on its screen at once
vi.mock("motion/react", async (original) => {
  const actual = await original<typeof import("motion/react")>();
  const strip = ({ initial: _i, animate: _a, exit: _e, transition: _t, whileTap: _w, variants: _v, layout: _l, ...rest }: Record<string, unknown>) => rest;
  const motion = new Proxy({}, { get: (_, tag: string) => (props: Record<string, unknown>) => createElement(tag, strip(props)) });
  return { ...actual, motion, AnimatePresence: ({ children }: { children: ReactNode }) => createElement(Fragment, null, children), useReducedMotion: () => true };
});
vi.mock("../connection/pair", async (original) => ({
  ...await original<typeof import("../connection/pair")>(),
  redeemPairing: vi.fn(async (payload: { name?: string }) => ({ record: { id: "linked", label: payload.name ?? "" }, token: "session" })),
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const response = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
let host: HTMLDivElement, root: Root, platform: MobilePlatform, prefs: Map<string, string>, secrets: Map<string, string>;
let fetcher: ReturnType<typeof vi.fn<typeof fetch>>;

beforeEach(() => {
  setLocale("en"); window.history.replaceState({}, "", "/");
  host = document.createElement("div"); document.body.append(host);
  prefs = new Map(); secrets = new Map();
  platform = { ...webPlatform(), native: true, kind: "android",
    prefs: { get: async (key) => prefs.get(key) ?? null, set: async (key, value) => { prefs.set(key, value); }, remove: async (key) => { prefs.delete(key); } },
    secrets: { get: async (key) => secrets.get(key) ?? null, set: async (key, value) => { secrets.set(key, value); }, remove: async (key) => { secrets.delete(key); } },
    onAppUrl: () => () => {}, onResume: () => () => {}, openExternal: vi.fn(async () => {}), camera: undefined };
  fetcher = vi.fn<typeof fetch>(async () => response({})); vi.stubGlobal("fetch", fetcher);
});
// a test that queued a once-implementation it never reached must not hand it to the next one
afterEach(async () => { await act(async () => root?.unmount()); host.remove(); vi.mocked(redeemPairing).mockReset(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const mount = (child: ReactNode) => act(async () => {
  root = createRoot(host);
  root.render(createElement(PlatformContext, { value: platform }, child));
});
const onboarding = (props: Partial<Parameters<typeof Onboarding>[0]> = {}) => createElement(Onboarding, { onLinked: vi.fn(), ...props });
const entries = () => [...host.querySelectorAll<HTMLButtonElement>("[data-entry]")];
const press = (selector: string) => act(async () => { host.querySelector<HTMLButtonElement>(selector)!.click(); });
const heading = () => host.querySelector("h1")?.textContent;

it("paste a link opens the link field straight away, with no intro in between", async () => {
  await mount(onboarding());
  await press("[data-entry=paste]");
  expect(heading()).toBe("Paste the link");
  expect(host.querySelector("input[inputmode=url]")).not.toBeNull();
});

it("android back steps back through onboarding and leaves the app from the first screen", async () => {
  let back: (() => boolean) | undefined;
  platform = { ...platform, onBack: (listener) => { back = listener; return () => { back = undefined; }; } };
  await mount(onboarding());
  expect(back?.(), "the first screen hands back to android, which minimizes").toBe(false);
  await press("[data-entry=paste]");
  expect(heading()).toBe("Paste the link");
  let handled: boolean | undefined;
  await act(async () => { handled = back?.(); });
  expect(handled).toBe(true);
  expect(entries().map((button) => button.dataset.entry)).toEqual(["scan", "paste"]);
});

it("scan without a camera falls back to the link field", async () => {
  await mount(onboarding());
  await press("[data-entry=scan]");
  expect(heading()).toBe("Paste the link");
});

it("leads with scanning your own computer and offers pasting its link", async () => {
  await mount(onboarding());
  expect(entries().map((button) => button.textContent)).toEqual(["Scan a QR code", "Paste a link"]);
  expect(host.textContent).not.toContain("demo");
});

it("a scan of the desktop's App Store qr says so, and the screen after a failed scan offers scanning again", async () => {
  platform = { ...platform, camera: {
    permission: async () => "granted", request: async () => "granted",
    start: async ({ onCode }: { onCode: (text: string) => void }) => { setTimeout(() => onCode("https://apps.apple.com/app/id6834725640"), 0); return { stop: async () => {} }; },
  } as unknown as MobilePlatform["camera"] };
  await mount(onboarding());
  await press("[data-entry=scan]");
  for (let i = 0; i < 100 && !host.querySelector("[role=alert]"); i++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
  expect(host.querySelector("[data-step]")?.getAttribute("data-step")).toBe("paste");
  expect(host.querySelector("[role=alert]")?.textContent).toContain("That's the App Store code");
  const again = host.querySelector<HTMLButtonElement>("[data-scan-again]");
  expect(again?.disabled, "never a disabled Try again over an empty field").toBe(false);
  expect(host.querySelector("button[type=submit]")).toBeNull();
});

describe("linking can always be left", () => {
  const payload = { v: 1, transport: "https", origin: "https://mac.example.org", credential: `tako_pair_${"a".repeat(43)}`, name: "Studio Mac" } as const;
  it("Cancel works while it links, stops the attempt, and a late answer is dropped", async () => {
    let finish: (value: unknown) => void = () => {};
    let seen: AbortSignal | undefined;
    vi.mocked(redeemPairing).mockImplementationOnce((_payload, _platform, signal) => { seen = signal; return new Promise((resolve) => { finish = resolve as (value: unknown) => void; }) as never; });
    const onLinked = vi.fn();
    const onCancel = vi.fn();
    await mount(onboarding({ initial: payload, onLinked, onCancel, startAtLink: true }));
    const link = [...host.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "Link")!;
    await act(async () => { link.click(); });
    const cancel = host.querySelector<HTMLButtonElement>("[data-link-cancel]")!;
    expect(cancel.disabled).toBe(false);
    await act(async () => { cancel.click(); });
    expect(seen?.aborted).toBe(true);
    expect(onCancel).toHaveBeenCalledOnce();
    await act(async () => { finish({ record: { id: "late", label: "x" }, token: "t" }); });
    expect(onLinked).not.toHaveBeenCalled();
  });

  it("Android back while it links stops it and steps back", async () => {
    let back: (() => boolean) | undefined;
    platform = { ...platform, onBack: (listener) => { back = listener; return () => { back = undefined; }; } };
    let seen: AbortSignal | undefined;
    vi.mocked(redeemPairing).mockImplementationOnce((_payload, _platform, signal) => { seen = signal; return new Promise(() => {}) as never; });
    await mount(onboarding({ initial: payload }));
    const link = [...host.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "Link")!;
    await act(async () => { link.click(); });
    let handled: boolean | undefined;
    await act(async () => { handled = back?.(); });
    expect(handled).toBe(true);
    expect(seen?.aborted).toBe(true);
    expect(entries().map((button) => button.dataset.entry)).toEqual(["scan", "paste"]);
  });
});

describe("the camera question comes up in place", () => {
  it("asks the system right away and opens the scanner on yes", async () => {
    const start = vi.fn(async () => ({ stop: async () => {} }));
    platform = { ...platform, camera: { permission: async () => "prompt", request: async () => "granted", start } as unknown as MobilePlatform["camera"] };
    await mount(onboarding());
    await press("[data-entry=scan]");
    for (let i = 0; i < 300 && !start.mock.calls.length; i++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
    expect(start).toHaveBeenCalledOnce();
    expect(host.textContent).not.toContain("Turn the camera on in settings");
  });

  it("stays with one line and Open settings on no", async () => {
    const request = vi.fn(async () => "denied" as const);
    const openSettings = vi.fn(async () => {});
    platform = { ...platform, camera: { permission: async () => "prompt", request, openSettings, start: async () => ({ stop: async () => {} }) } as unknown as MobilePlatform["camera"] };
    await mount(onboarding());
    await press("[data-entry=scan]");
    expect(request).toHaveBeenCalledOnce();
    expect(heading()).toBe("Your bots, on your phone");
    expect(host.textContent).toContain("Turn the camera on in settings");
    await press("[data-camera-settings]");
    expect(openSettings).toHaveBeenCalledOnce();
  });
});

describe("linking always ends within its deadline", () => {
  const payload = { v: 1, transport: "https", origin: "https://mac.example.org", credential: `tako_pair_${"a".repeat(43)}`, name: "Studio Mac" } as const;
  const linkButton = () => [...host.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "Link" || button.textContent === "Try again");

  it("a computer that never answers ends at 15 s with can't reach and Try again", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let seen: AbortSignal | undefined;
    vi.mocked(redeemPairing).mockImplementationOnce((_payload, _platform, signal) => { seen = signal; return new Promise(() => {}) as never; });
    const onLinked = vi.fn();
    await mount(onboarding({ initial: payload, onLinked }));
    await act(async () => { linkButton()!.click(); });
    expect(host.querySelector("main")?.getAttribute("aria-busy")).toBe("true");
    await act(async () => { await vi.advanceTimersByTimeAsync(14_000); });
    expect(host.querySelector("[role=alert]")).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(1_100); });
    expect(host.querySelector("main")?.getAttribute("aria-busy")).toBe("false");
    expect(host.querySelector("[role=alert]")?.textContent).toContain("Can't reach your computer");
    expect(linkButton()?.disabled, "its button links again").toBe(false);
    expect(seen?.aborted ?? true).toBe(true);
    expect(onLinked).not.toHaveBeenCalled();
  });
});
