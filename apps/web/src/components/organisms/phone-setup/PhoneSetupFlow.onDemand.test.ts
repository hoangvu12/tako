// @vitest-environment happy-dom
import { createElement, Fragment } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import type { CompanionState } from "./companion-types";
import { PhoneSetupFlowView } from "./PhoneSetupFlow";
import { usePhoneSetupController } from "./use-phone-setup";

vi.mock("@/state/store", async (actual) => ({ ...(await actual<object>()), useStore: () => ({ dispatch: vi.fn() }) }));

function PhoneSetupFlow() {
  const controller = usePhoneSetupController();
  return controller.phase === "intro"
    ? createElement(Fragment, null,
      createElement("button", { disabled: !controller.state, onClick: controller.useLocal }, "Pair"),
      createElement("button", { onClick: controller.useTailscale }, "Pair over Tailscale"))
    : createElement(PhoneSetupFlowView, { controller });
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
            ? { code: "123456", token: `tako_pair_${"a".repeat(43)}`, expiresAt: Date.now() + 120_000 }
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
  delete (globalThis as { takoDesktop?: unknown }).takoDesktop;
});

async function startPairing(fake: ReturnType<typeof desktop>) {
  (globalThis as { takoDesktop?: unknown }).takoDesktop = fake.bridge;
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

  it("asks again for the next code, by either way, once the person has cancelled", async () => {
    const fake = desktop();
    await startPairing(fake);
    await vi.waitFor(() => expect(host.querySelector('[aria-label="Device pairing QR code"]')).not.toBeNull());
    button("Cancel")!.click();
    await vi.waitFor(() => expect(button("Pair")).not.toBeNull());
    await vi.waitFor(() => expect(fake.bridge.companion.pairing).toHaveBeenLastCalledWith(false, expect.stringMatching(/^tako_pair_/)));
    fake.bridge.companion.pairing.mockClear();

    fake.bridge.requireUserPresence.mockResolvedValue(false);
    for (const [asked, way] of [[2, "Pair"], [3, "Pair over Tailscale"]] as const) {
      button(way)!.click();
      await vi.waitFor(() => expect(fake.bridge.requireUserPresence).toHaveBeenCalledTimes(asked));
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(fake.bridge.companion.pairing).not.toHaveBeenCalled();
      expect(host.querySelector('[aria-label="Device pairing QR code"]')).toBeNull();
    }
  });
});

describe("choosing how a phone reaches this computer", () => {
  it("opens the Wi-Fi code at once", async () => {
    const fake = desktop();
    await startPairing(fake);

    await vi.waitFor(() => expect(host.querySelector('[aria-label="Device pairing QR code"]')).not.toBeNull());
    expect(fake.bridge.companion.pairing).toHaveBeenCalledWith(true);
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });
});
