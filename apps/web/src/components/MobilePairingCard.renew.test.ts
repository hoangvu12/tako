// @vitest-environment happy-dom
import { act, createElement, Fragment, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";

const api = vi.hoisted(() => vi.fn());
vi.mock("@/state/store", () => ({ api, ApiError: class ApiError extends Error { status = 0; } }));
vi.mock("@/lib/user-presence", () => ({ requireUserPresence: vi.fn(async () => true) }));
vi.mock("@/lib/companion-bridge", () => ({ companionBridge: () => null }));
vi.mock("../lib/session", async (original) => ({ ...await original<typeof import("../lib/session")>(), readSessionState: async () => ({ kind: "loopback" }) }));
vi.mock("motion/react", async (original) => {
  const actual = await original<typeof import("motion/react")>();
  const strip = ({ initial: _i, animate: _a, exit: _e, transition: _t, ...rest }: Record<string, unknown>) => rest;
  const motion = new Proxy({}, { get: (_, tag: string) => (props: Record<string, unknown>) => createElement(tag, strip(props)) });
  return { ...actual, motion, AnimatePresence: ({ children }: { children: ReactNode }) => createElement(Fragment, null, children), useReducedMotion: () => true };
});

import { AUTO_RENEWALS, MINT_RETRY_MS, MobilePairingCard, RENEW_BEFORE_MS } from "./MobilePairingCard";
import { ServerPairingCard } from "./ServerPairingCard";
import { requireUserPresence } from "@/lib/user-presence";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root, minted: number;

beforeEach(() => {
  setLocale("en");
  const saved = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => saved.set(key, value), clear: () => saved.clear() });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  host = document.createElement("div"); document.body.append(host);
  minted = 0;
  api.mockReset().mockImplementation(async (path: string) => {
    if (path === "/api/mobile/devices") return { devices: [], current: null };
    if (path === "/api/auth/sessions") return { sessions: [], current: null };
    if (path === "/api/config") return { computerName: "Studio" };
    if (path === "/api/mobile/pairing") {
      minted += 1;
      return { payload: {}, link: `duskbot://pair?m=offer${minted}`, expiresAt: Date.now() + 10 * 60_000 };
    }
    throw new Error(`unexpected ${path}`);
  });
});
afterEach(async () => { await act(async () => root?.unmount()); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });

const click = (selector: string) => act(async () => { host.querySelector<HTMLElement>(selector)!.click(); });
const mount = async (props: Parameters<typeof MobilePairingCard>[0]) => {
  await act(async () => { root = createRoot(host); root.render(createElement(MobilePairingCard, props)); });
  await flush();
};
const qrs = () => host.querySelectorAll("[aria-label*=\"QR code\"]").length;

it("opens straight on the Android link: the app's download, then one qr to scan, and no iPhone choice", async () => {
  await mount({ remote: false });
  expect(host.textContent).toContain("Link your Android phone");
  expect(host.textContent).not.toMatch(/iphone|app store/i);
  expect(minted).toBe(1);
  expect(qrs()).toBe(1);
  expect(host.querySelector("[data-phone-qr]")?.getAttribute("data-phone-qr")).toBe("duskbot://pair?m=offer1");
  expect(host.textContent).toContain("Get the Takodachi app");
  expect(host.textContent).toContain("Open it and scan the QR code");
  const apk = host.querySelector("[data-phone-apk]")!;
  expect(apk.getAttribute("href")).toBe("https://github.com/hoangvu12/takodachi/releases");
  expect(apk.getAttribute("aria-label")).toBe("Download Takodachi for Android");
  expect(host.textContent).toContain("Waiting for your phone");
  expect(host.querySelector("[data-pairing-back]"), "nothing to go back to with no phone linked").toBeNull();
});

it("copies the link the qr holds, to paste in the app on a phone that can't scan", async () => {
  const writeText = vi.fn(async (_text: string) => {});
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  await mount({ remote: false });
  await click("[data-phone-copy]");
  await flush();
  expect(writeText).toHaveBeenCalledWith("duskbot://pair?m=offer1");
  expect(host.querySelector("[data-phone-copy]")?.textContent).toBe("Copied");
});

it("says when the phone links, then folds into the linked phones with a way to link another", async () => {
  let phones: { id: string; name: string; platform: string; lastSeenAt: number }[] = [];
  const base = api.getMockImplementation()!;
  api.mockImplementation(async (path: string, init?: unknown) => path === "/api/mobile/devices" ? { devices: phones, current: null } : base(path, init));
  await mount({ remote: false });
  await flush();
  phones = [{ id: "p1", name: "Ada's iPhone", platform: "ios", lastSeenAt: Date.now() }];
  await act(async () => { await vi.advanceTimersByTimeAsync(2_100); });
  expect(host.querySelector("[data-phone-linked]")?.textContent).toContain("Ada's iPhone linked");
  await click("[data-phone-linked] [data-primary]");
  expect(host.querySelector("[data-phone-flow]")).toBeNull();
  expect(host.textContent).toContain("Linked phones");
  expect(host.textContent).toContain("Ada's iPhone");
  await click("[data-phone-link-another]");
  await flush();
  expect(host.querySelector("[data-phone-flow=link]")).not.toBeNull();
  expect(minted, "linking another makes a fresh code").toBe(2);
  await click("[data-pairing-back]");
  expect(host.querySelector("[data-phone-flow]"), "back returns to the linked phones").toBeNull();
});

it("swaps the code for a new one a minute before it ends, so the screen never shows a dead code", async () => {
  await mount({ remote: false });
  await flush();
  expect(host.querySelector("[data-phone-qr]")?.getAttribute("data-phone-qr")).toBe("duskbot://pair?m=offer1");
  expect(host.textContent).toContain("A new code appears in 9 min");
  await act(async () => { await vi.advanceTimersByTimeAsync(10 * 60_000 - RENEW_BEFORE_MS - 1_000); });
  expect(minted).toBe(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
  expect(minted).toBe(2);
  expect(host.querySelector("[data-phone-qr]")?.getAttribute("data-phone-qr")).toBe("duskbot://pair?m=offer2");
  expect(host.textContent).not.toContain("This code expired");
});

it("stops renewing after an hour or so and then says the code ended, with a new code one press away", async () => {
  await mount({ remote: false });
  await flush();
  for (let i = 0; i < AUTO_RENEWALS + 1; i++) await act(async () => { await vi.advanceTimersByTimeAsync(10 * 60_000); });
  expect(minted).toBe(1 + AUTO_RENEWALS);
  expect(host.querySelector("[data-phone-expired]")?.textContent).toContain("This code expired");
  expect(host.querySelector("[data-phone-qr]"), "the ended code fills the card in place of the qr").toBeNull();
  await click("[data-phone-new-code]");
  await flush();
  expect(minted).toBe(2 + AUTO_RENEWALS);
  expect(host.querySelector("[data-phone-qr]")).not.toBeNull();
});

const retries = () => act(async () => { await vi.advanceTimersByTimeAsync(MINT_RETRY_MS.reduce((sum, ms) => sum + ms, 0) + 100); });

it("when no code can be made, says why with one way to try again, and shows no empty code to copy", async () => {
  const base = api.getMockImplementation()!;
  let refuse = true;
  api.mockImplementation(async (path: string, init?: unknown) => {
    if (path === "/api/mobile/pairing" && refuse) throw new Error("A phone cannot reach this workspace yet");
    return base(path, init);
  });
  await mount({ remote: false });
  await flush();
  expect(host.querySelector("[data-pairing-failed]"), "it asks again before it says anything").toBeNull();
  await retries();
  expect(host.querySelector("[data-pairing-failed] [role=alert]")?.textContent).toContain("cannot reach");
  expect(host.querySelector("[data-phone-qr]")).toBeNull();
  expect(host.querySelector("[data-phone-copy]")).toBeNull();
  expect(host.textContent).not.toContain("Scan with your phone's camera");
  refuse = false;
  await click("[data-pairing-failed] [data-phone-new-code]");
  await flush();
  expect(host.querySelector("[data-phone-qr]")?.getAttribute("data-phone-qr")).toBe("duskbot://pair?m=offer1");
});

it("keeps the browser code folded when Connect your phone opens the page", async () => {
  const phone = { top: createElement("div", { "data-phone-top": "" }), stepping: false, phones: null };
  await act(async () => { root = createRoot(host); root.render(createElement(ServerPairingCard, { initialSession: { kind: "loopback" }, simple: true, phone, focusRequest: 3 })); });
  await flush();
  expect(host.querySelector("[data-pair-computer]")).not.toBeNull();
  expect(host.querySelector<HTMLElement>("#server-pairing-code")?.hidden).toBe(true);
});

describe("no way for a phone to reach this workspace", () => {
  const refuseUnreachable = async () => {
    const { ApiError } = await import("@/state/store");
    const base = api.getMockImplementation()!;
    api.mockImplementation(async (path: string, init?: unknown) => {
      if (path === "/api/mobile/pairing") throw Object.assign(new (ApiError as unknown as new (message: string) => Error)("A phone cannot reach this workspace yet: turn on phone access or give it a public address first."), { status: 409, body: { code: "unreachable" } });
      return base(path, init);
    });
  };

  it("says this computer's phone access did not start, with Try again", async () => {
    vi.stubGlobal("duskDesktop", {});
    await refuseUnreachable();
    await mount({ remote: false });
    await flush();
    const notice = host.querySelector("[data-pairing-failed]")!;
    expect(notice.textContent).toContain("Phone access could not start on this computer.");
    expect(notice.querySelector("button")?.textContent).toBe("Try again");
    expect(host.querySelector("[data-pairing-unreachable]")).toBeNull();
  });

  it("gives a server of the person's own the setup command, from the desktop app too", async () => {
    vi.stubGlobal("duskDesktop", {});
    await refuseUnreachable();
    await mount({ remote: true });
    await flush();
    expect(host.querySelector("[data-pairing-unreachable]")?.textContent).toContain("tako setup");
    expect(host.querySelector("[data-pairing-unreachable]")?.textContent).not.toContain("npx");
    expect(host.querySelector("[data-phone-access-copy]")).not.toBeNull();
  });
});

describe("the presence check before a plain QR", () => {
  // Windows Hello (or Touch ID) cancelled, failed or timed out: the card says so and offers another try, never a QR
  // placeholder that waits for a phone forever
  it("a check that did not pass leaves a way to try again, and the next pass shows the QR", async () => {
    vi.mocked(requireUserPresence).mockResolvedValueOnce(false);
    await mount({ remote: false });
    await flush();
    expect(minted).toBe(0);
    const notice = host.querySelector("[data-pairing-failed]");
    expect(notice?.textContent).toContain("Confirm it's you to show the code.");
    expect(notice?.querySelector("button")?.textContent).toBe("Try again");
    await click("[data-pairing-failed] button");
    await flush();
    expect(host.querySelector("[data-pairing-failed]")).toBeNull();
    expect(host.querySelector("[data-phone-qr]")?.getAttribute("data-phone-qr")).toBe("duskbot://pair?m=offer1");
  });
});

describe("the Connect your phone dialog", () => {
  it("one QR at once, and Done closes it", async () => {
    const onDone = vi.fn();
    await mount({ remote: false, direct: { onDone } });
    await flush();
    expect(host.querySelector("[data-phone-flow]"), "no linked phones list").toBeNull();
    expect(minted).toBe(1);
    expect(host.querySelector("[data-phone-qr]")?.getAttribute("data-phone-qr")).toBe("duskbot://pair?m=offer1");
    expect(host.querySelector("[data-phone-apk]")?.getAttribute("aria-label")).toBe("Download Takodachi for Android");
    expect(host.textContent).not.toMatch(/iphone|app store/i);
    api.mockImplementation(async (path: string) => path === "/api/mobile/devices"
      ? { devices: [{ id: "p1", name: "Sam's iPhone", platform: "ios", createdAt: 1, lastSeenAt: 1 }], current: null } : { sessions: [], current: null });
    await act(async () => { await vi.advanceTimersByTimeAsync(2_500); });
    await click("[data-phone-linked] [data-primary]");
    expect(onDone).toHaveBeenCalledOnce();
  });
});
