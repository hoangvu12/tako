// @vitest-environment happy-dom
// The real controller and view run against a fake preload bridge.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
import { PhoneSetupFlowView, usePhoneSetupController, type CompanionState } from "./PhoneSetupFlow";

vi.mock("@/state/store", async (actual) => ({ ...(await actual<object>()), useStore: () => ({ dispatch: vi.fn() }) }));

/** Settings' pairing panel: the flow with its own controller, as CompanionSection mounts it. */
function PhoneSetupFlow() {
  return createElement(PhoneSetupFlowView, { controller: usePhoneSetupController() });
}

function desktop() {
  let companion: CompanionState = { enabled: false, keepAwake: false, port: 8810, devices: [], pairing: null };
  const bridge = {
    requireUserPresence: vi.fn(async () => true),
    companion: {
      state: vi.fn(async () => companion),
      start: vi.fn(async () => {
        companion = { ...companion, enabled: true, endpoints: [], lan: "192.168.1.34" };
        return companion;
      }),
      stop: vi.fn(async () => companion),
      keepAwake: vi.fn(async () => companion),
      refreshTailscale: vi.fn(async () => companion),
      pairing: vi.fn(async (open: boolean) => {
        companion = {
          ...companion,
          pairing: open
            ? { code: "123456", token: `omb_pair_${"a".repeat(43)}`, expiresAt: Date.now() + 120_000 }
            : null,
        };
        return companion;
      }),
      cloudDesktop: vi.fn(async () => companion),
      browserControl: vi.fn(async () => companion),
      revoke: vi.fn(async () => companion),
    },
  };
  return { bridge };
}

let host: HTMLDivElement;
let root: Root;
const text = () => host.textContent ?? "";
const button = (label: string) =>
  [...host.querySelectorAll("button")].find((candidate) => candidate.textContent?.trim() === label) ?? null;

beforeEach(() => {
  setLocale("en");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  delete (globalThis as { duskDesktop?: unknown }).duskDesktop;
});

async function startPairing(fake: ReturnType<typeof desktop>) {
  (globalThis as { duskDesktop?: unknown }).duskDesktop = fake.bridge;
  flushSync(() => root.render(createElement(PhoneSetupFlow)));
  await vi.waitFor(() => expect(button("Pair")?.disabled).toBe(false));
  button("Pair")!.click();
}

describe("the person at the computer confirms it is them first", () => {
  it("shows no code and starts nothing when the check fails, and asks again on the next try", async () => {
    const fake = desktop();
    fake.bridge.requireUserPresence.mockResolvedValueOnce(false);
    await startPairing(fake);

    await vi.waitFor(() => expect(fake.bridge.requireUserPresence).toHaveBeenCalledOnce());
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(fake.bridge.companion.pairing).not.toHaveBeenCalled();
    expect(host.querySelector('[aria-label="Device pairing QR code"]')).toBeNull();
    expect(button("Pair")).not.toBeNull();

    button("Pair")!.click();
    await vi.waitFor(() => expect(host.querySelector('[aria-label="Device pairing QR code"]')).not.toBeNull());
    expect(fake.bridge.requireUserPresence).toHaveBeenCalledTimes(2);
    expect(fake.bridge.requireUserPresence).toHaveBeenCalledWith("show a code that links a phone");
  });
});

describe("choosing how a phone reaches this computer", () => {
  it("opens the Wi-Fi code at once when this build has no relay", async () => {
    const fake = desktop();
    await startPairing(fake);

    await vi.waitFor(() => expect(host.querySelector('[aria-label="Device pairing QR code"]')).not.toBeNull());
    expect(fake.bridge.companion.pairing).toHaveBeenCalledWith(true);
    expect(text()).not.toMatch(/Secure access|isn’t offered|Tailscale/);
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });

  it("asks for a sign-in to pair from anywhere in one line, with Wi-Fi beside it", async () => {
    const fake = desktop();
    const relay = { state: vi.fn(async () => ({ status: "signed-out" as const })), ready: vi.fn(async () => ({ status: "signed-out" as const })) };
    await startPairing({ ...fake, bridge: { ...fake.bridge, phoneRelay: relay } as typeof fake.bridge });

    await vi.waitFor(() => expect(text()).toContain("Pair from anywhere"));
    expect(text()).toContain("Sign in to your dusk bot account to pair from anywhere");
    expect(button("Sign in")).not.toBeNull();
    expect(button("Use Wi-Fi")).not.toBeNull();
    expect(text()).not.toMatch(/Secure access|isn’t offered|Tailscale/);
    expect(host.querySelectorAll('[role="alert"]')).toHaveLength(0);
    expect(fake.bridge.companion.pairing).not.toHaveBeenCalled();
  });

  it("tries the relay again when it could not start", async () => {
    const fake = desktop();
    const relay = {
      state: vi.fn(async () => ({ status: "error" as const, code: "unreachable", message: "dusk bot could not reach its relay." })),
      ready: vi.fn(async () => ({ status: "error" as const, code: "unreachable", message: "dusk bot could not reach its relay." })),
    };
    await startPairing({ ...fake, bridge: { ...fake.bridge, phoneRelay: relay } as typeof fake.bridge });

    await vi.waitFor(() => expect(text()).toContain("Pairing from anywhere could not start"));
    flushSync(() => button("Try again")!.click());
    await vi.waitFor(() => expect(relay.ready).toHaveBeenCalledOnce());
    expect(button("Use Wi-Fi")).not.toBeNull();
  });
});
