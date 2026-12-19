// @vitest-environment happy-dom
import { act, createElement, Fragment, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { PlatformContext, webPlatform, type MobilePlatform } from "../platform";
import { Onboarding } from "./Onboarding";
import { redeemPairing } from "../connection/pair";
import { MOBILE_LINK_VERSION, type MobileLinkPayload } from "../../../shared/mobile-link";
import { sealLookup } from "../../../server/mobile/lookup";

vi.mock("@/components/Avatar", () => ({ MausAvatar: () => createElement("span"), BotAvatar: () => createElement("span") }));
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

it("enter a code opens the code field straight away, with no intro in between", async () => {
  await mount(onboarding());
  await press("[data-entry=code]");
  expect(heading()).toBe("Enter the code");
  expect(host.querySelector("input[autocomplete=one-time-code]")).not.toBeNull();
});

it("android back steps back through onboarding and leaves the app from the first screen", async () => {
  let back: (() => boolean) | undefined;
  platform = { ...platform, onBack: (listener) => { back = listener; return () => { back = undefined; }; } };
  await mount(onboarding());
  expect(back?.(), "the first screen hands back to android, which minimizes").toBe(false);
  await press("[data-entry=code]");
  expect(heading()).toBe("Enter the code");
  let handled: boolean | undefined;
  await act(async () => { handled = back?.(); });
  expect(handled).toBe(true);
  expect(entries().map((button) => button.dataset.entry)).toEqual(["scan", "code"]);
});

it("scan without a camera falls back to the code field", async () => {
  await mount(onboarding());
  await press("[data-entry=scan]");
  expect(heading()).toBe("Enter the code");
});

it("leads with scanning your own computer and offers typing a code", async () => {
  await mount(onboarding());
  expect(entries().map((button) => button.textContent)).toEqual(["Scan a QR code", "Enter a code"]);
  expect(host.textContent).not.toContain("demo");
});

it("a typed code the relay never had says so, not expired", async () => {
  fetcher.mockImplementation(async (input) => String(input).includes("/v1/lookups/") ? response({ error: "not found", code: "not_found" }, 404) : response({}));
  await mount(onboarding());
  await press("[data-entry=code]");
  const field = host.querySelector<HTMLInputElement>("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, "ABCD-EFGH-2345");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => { host.querySelector<HTMLFormElement>("form")!.requestSubmit(); });
  for (let i = 0; i < 100 && !host.querySelector("[role=alert]"); i++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
  const alert = host.querySelector("[role=alert]")?.textContent ?? "";
  expect(alert).toContain("We couldn't find that code");
  expect(alert).not.toMatch(/expired/i);
});

it("a scan of the desktop's App Store qr says so, and the screen after a failed scan offers scanning again", async () => {
  platform = { ...platform, camera: {
    permission: async () => "granted", request: async () => "granted",
    start: async ({ onCode }: { onCode: (text: string) => void }) => { setTimeout(() => onCode("https://apps.apple.com/app/id6834725640"), 0); return { stop: async () => {} }; },
  } as unknown as MobilePlatform["camera"] };
  await mount(onboarding());
  await press("[data-entry=scan]");
  for (let i = 0; i < 100 && !host.querySelector("[role=alert]"); i++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
  expect(host.querySelector("[data-step]")?.getAttribute("data-step")).toBe("code");
  expect(host.querySelector("[role=alert]")?.textContent).toContain("That's the App Store code");
  const again = host.querySelector<HTMLButtonElement>("[data-scan-again]");
  expect(again?.disabled, "never a disabled Try again over an empty field").toBe(false);
  expect(host.querySelector("button[type=submit]")).toBeNull();
});

describe("linking can always be left", () => {
  const payload = { v: 1, transport: "https", origin: "https://mac.example.org", credential: `omb_pair_${"a".repeat(43)}`, name: "Studio Mac" } as const;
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
    expect(entries().map((button) => button.dataset.entry)).toEqual(["scan", "code"]);
  });
});

describe("the camera question comes up in place", () => {
  it("asks the system right away, opens the scanner on yes, and on no stays with one line and Open settings", async () => {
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
  const payload = { v: 1, transport: "https", origin: "https://mac.example.org", credential: `omb_pair_${"a".repeat(43)}`, name: "Studio Mac" } as const;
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

  it("a typed code's lookup and its pairing share the 15 s, never 15 s each", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const linkPayload = {
      v: MOBILE_LINK_VERSION, workspace: { name: "Studio Mac", environmentId: "env-mac", kind: "mac" },
      grant: { id: "grant-1", secret: "s3cret", expiresAt: Date.now() + 5 * 60_000 }, via: [{ kind: "https", url: "https://mac.example.org" }],
    } as MobileLinkPayload;
    const { sealed } = sealLookup("ABCDEFGHJKLM", linkPayload);
    fetcher.mockImplementation(async (input) => {
      if (!String(input).includes("/v1/lookups/")) return response({});
      await new Promise((resolve) => setTimeout(resolve, 10_000));
      return response({ sealed });
    });
    vi.mocked(redeemPairing).mockImplementationOnce(() => new Promise(() => {}) as never);
    await mount(onboarding());
    await press("[data-entry=code]");
    const field = host.querySelector<HTMLInputElement>("input[autocomplete=one-time-code]")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, "ABCD-EFGH-JKLM");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { host.querySelector<HTMLFormElement>("form")!.requestSubmit(); });
    // the code's lookup id and the sealed answer use real crypto, which the fake clock does not wait for
    await act(async () => { await vi.waitFor(() => expect(fetcher.mock.calls.some(([input]) => String(input).includes("/v1/lookups/"))).toBe(true)); });
    await act(async () => { await vi.advanceTimersByTimeAsync(10_500); });
    await act(async () => { await vi.waitFor(() => expect(vi.mocked(redeemPairing)).toHaveBeenCalled()); });
    expect(host.querySelector("main")?.getAttribute("aria-busy")).toBe("true");
    await act(async () => { await vi.advanceTimersByTimeAsync(4_600); });
    expect(host.querySelector("main")?.getAttribute("aria-busy")).toBe("false");
    expect(host.querySelector("[role=alert]")?.textContent).toContain("Can't reach your computer");
  });
});

describe("typing a computer's code", () => {
  const field = () => host.querySelector<HTMLInputElement>("input[autocomplete=one-time-code]")!;
  const key = (text: string) => act(async () => {
    const input = field();
    const next = input.value + text;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, next);
    input.setSelectionRange(next.length, next.length);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const lookups = () => fetcher.mock.calls.filter(([input]) => String(input).includes("/v1/lookups/"));
  const settle = async () => { for (let i = 0; i < 5; i++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); }); };

  it("adds the dashes as it goes, links by itself on the last character, once, and keeps the keyboard up", async () => {
    fetcher.mockImplementation(async (input) => String(input).includes("/v1/lookups/") ? new Promise<Response>(() => {}) : response({}));
    await mount(onboarding());
    await press("[data-entry=code]");
    for (const letter of "abcdefghjkl") await key(letter);
    expect(field().value).toBe("ABCD-EFGH-JKL");
    expect(field().selectionStart).toBe(13);
    await settle();
    expect(lookups()).toHaveLength(0);
    await key("m");
    await settle();
    expect(field().value).toBe("ABCD-EFGH-JKLM");
    expect(lookups()).toHaveLength(1);
    expect(field().disabled, "a disabled field drops the keyboard").toBe(false);
    expect(field().readOnly).toBe(true);
    await act(async () => { host.querySelector<HTMLFormElement>("form")!.requestSubmit(); });
    await key("n");
    await settle();
    expect(lookups(), "never sent twice").toHaveLength(1);
  });

  it("a pasted code in any form links at once", async () => {
    fetcher.mockImplementation(async (input) => String(input).includes("/v1/lookups/") ? new Promise<Response>(() => {}) : response({}));
    await mount(onboarding());
    await press("[data-entry=code]");
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field(), "abcd efgh jklm");
      field().dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(field().value).toBe("ABCD-EFGH-JKLM");
    await settle();
    expect(lookups()).toHaveLength(1);
  });
});
