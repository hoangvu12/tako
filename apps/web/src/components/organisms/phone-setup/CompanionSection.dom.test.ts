// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { CompanionSection } from "./CompanionSection";
import { SubPageContext } from "@/components/molecules/sub-page";
import { PHONE_ADVANCED_PAGE } from "@/components/organisms/settings/settings-page-ids";
import type { CompanionState } from "./companion-types";

const linked = (id: string, name: string) => ({ id, name, platform: "android", createdAt: 1, lastSeenAt: Date.now(), expiresAt: Date.now() + 86_400_000, push: null });
const pairedHere = (id: string, name: string, more: object = {}) => ({ id, name, createdAt: 1, lastSeenAt: Date.now(), cloudDesktopAccess: true, browserControlAccess: false, ...more });
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });

const LOOKS_FOR_A_PHONE_EVERY_MS = 1_000;
let root: Root;
let container: HTMLDivElement;
let phones: ReturnType<typeof linked>[];
let computer: CompanionState;

beforeEach(() => {
  setLocale("en");
  container = document.body.appendChild(document.createElement("div"));
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    if (path === "/api/mobile/devices") return json({ devices: phones, current: null });
    if (path.startsWith("/api/mobile/devices/") && init?.method === "DELETE") {
      phones = phones.filter((phone) => !path.endsWith(phone.id));
      return json({ ok: true });
    }
    if (path === "/api/mobile/pairing") return json({ payload: {}, link: "tako://pair?m=offer", expiresAt: Date.now() + 600_000 });
    throw new Error(`Unexpected fixture request: ${path}`);
  }));
  const change = (id: string, over: object) => { computer = { ...computer, devices: computer.devices.map((phone) => (phone.id === id ? { ...phone, ...over } : phone)) }; return computer; };
  vi.stubGlobal("takoDesktop", { requireUserPresence: async () => true, companion: {
    state: async () => computer,
    start: async () => computer,
    cloudDesktop: async (id: string, allowed: boolean) => change(id, { cloudDesktopAccess: allowed }),
    browserControl: async (id: string, allowed: boolean) => change(id, { browserControlAccess: allowed }),
    revoke: async (id: string) => (computer = { ...computer, devices: computer.devices.filter((phone) => phone.id !== id) }),
  } });
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function show(signedIn: typeof phones, paired: ReturnType<typeof pairedHere>[]) {
  phones = signedIn;
  computer = { enabled: true, keepAwake: false, port: 8810, devices: paired, pairing: null };
  root = createRoot(container);
  await act(async () => { root.render(createElement(CompanionSection)); });
}
const named = (label: string) => [...container.querySelectorAll<HTMLButtonElement>("button")].filter((button) => button.getAttribute("aria-label") === label);
const on = (label: string) => named(label).map((button) => button.getAttribute("aria-checked"));
const press = (label: string) => act(async () => { named(label)[0]!.click(); });
const waitFor = (check: () => void) => vi.waitFor(async () => { await act(async () => {}); check(); });

it("shows a phone that is linked and paired once, with its two switches, and removes both sign-ins with one press", async () => {
  await show([linked("m1", "Pixel"), linked("m2", "Tablet")], [pairedHere("c1", "Pixel")]);
  await waitFor(() => expect(named("Remove Tablet")).toHaveLength(1));
  expect(named("Remove Pixel")).toHaveLength(1);
  expect(on("Computer view access for Pixel")).toEqual(["true"]);
  expect(named("Computer view access for Tablet")).toEqual([]);
  await press("Remove Pixel");
  await waitFor(() => expect(named("Remove Pixel")).toEqual([]));
  expect(named("Remove Tablet")).toHaveLength(1);
  expect(phones.map((phone) => phone.id)).toEqual(["m2"]);
  expect(computer.devices).toEqual([]);
});

it("keeps two phones of the same name apart, so removing one leaves the other", async () => {
  await show([linked("m1", "iPhone"), linked("m2", "iPhone")], [pairedHere("c1", "iPhone")]);
  await waitFor(() => expect(named("Remove iPhone")).toHaveLength(3));
  await press("Remove iPhone");
  await waitFor(() => expect(named("Remove iPhone")).toHaveLength(1));
  expect(phones.map((phone) => phone.id)).toEqual(["m2"]);
  expect(computer.devices.map((phone) => phone.id)).toEqual(["c1"]);
});

it("still lists a phone paired only with this computer, to change or remove", async () => {
  await show([], [pairedHere("c1", "Old phone")]);
  expect(container.textContent).toContain("Linked phones");
  expect(on("Browser control access for Old phone")).toEqual(["false"]);
  await press("Browser control access for Old phone");
  expect(on("Browser control access for Old phone")).toEqual(["true"]);
  await press("Remove Old phone");
  expect(named("Remove Old phone")).toEqual([]);
});

describe("pairing from the connection's own page", () => {
  const pairButtons = () => [...container.querySelectorAll<HTMLButtonElement>("button")].filter((button) => button.textContent === "Pair");
  const steps = () => container.querySelector<HTMLElement>("[data-phone-pairing=computer]");
  async function showAdvanced() {
    phones = [];
    computer = { enabled: true, keepAwake: false, port: 8810, devices: [], pairing: null, lan: "192.168.1.34", endpoints: [] } as CompanionState;
    const { takoDesktop } = globalThis as unknown as { takoDesktop: { companion: Record<string, unknown> } };
    let codes = 0;
    takoDesktop.companion.pairing = async (open: boolean) => (computer = { ...computer, pairing: open ? { code: "123456", token: `tako_pair_${String(++codes).padStart(43, "a")}`, expiresAt: Date.now() + 120_000 } : null });
    root = createRoot(container);
    await act(async () => { root.render(createElement(SubPageContext, { value: { at: PHONE_ADVANCED_PAGE, open: () => {}, back: () => {} } as never }, createElement(CompanionSection))); });
  }

  it("Pair over Wi-Fi brings the steps into view and moves the focus there", async () => {
    const seen = vi.spyOn(HTMLElement.prototype, "scrollIntoView");
    await showAdvanced();
    await act(async () => { pairButtons().at(-1)!.click(); });
    await waitFor(() => expect(steps()).not.toBeNull());
    expect(document.activeElement).toBe(steps());
    expect(seen.mock.contexts).toContain(steps());
    seen.mockRestore();
  });

  it("Pair pressed again brings the steps back into view", async () => {
    await showAdvanced();
    await act(async () => { pairButtons().at(-1)!.click(); });
    await waitFor(() => expect(document.activeElement).toBe(steps()));
    await waitFor(() => expect(pairButtons().at(-1)!.disabled).toBe(false));
    const seen = vi.spyOn(HTMLElement.prototype, "scrollIntoView");
    pairButtons().at(-1)!.focus();
    await act(async () => { pairButtons().at(-1)!.click(); });
    await waitFor(() => expect(document.activeElement).toBe(steps()));
    expect(seen.mock.contexts).toContain(steps());
    seen.mockRestore();
  });

  it("Pair after a phone was linked shows a code for the next phone", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    const code = () => container.querySelector('[aria-label="Device pairing QR code"]');
    await showAdvanced();
    await act(async () => { pairButtons().at(-1)!.click(); });
    await waitFor(() => expect(code()).not.toBeNull());
    computer = { ...computer, pairing: null, devices: [pairedHere("c1", "Pixel")] };
    await act(async () => { await vi.advanceTimersByTimeAsync(LOOKS_FOR_A_PHONE_EVERY_MS); });
    await waitFor(() => expect(container.textContent).toContain("Your device is ready"));
    await act(async () => { pairButtons().at(-1)!.click(); });
    await waitFor(() => expect(code()).not.toBeNull());
    expect(container.textContent).not.toContain("Your device is ready");
  });
});
