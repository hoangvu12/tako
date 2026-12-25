import { describe, expect, it } from "vite-plus/test";

import {
  companionStateRefreshIsCurrent,
  mutateCompanionBridgeState,
  phonePairingManualCodeMode,
} from "../lib/companion-state";
import type { CompanionState } from "./PhoneSetupFlow";
import {
  deriveTailscalePairingStatus,
} from "./CompanionSection";

describe("companion status refresh", () => {
  it("does not let a pre-mutation poll overwrite a newly opened pairing", async () => {
    const pairingToken = `tako_pair_${"a".repeat(43)}`;
    const staleState: CompanionState = {
      enabled: true,
      keepAwake: false,
      port: 8811,
      devices: [],
      pairing: null,
    };
    const pairedState: CompanionState = {
      ...staleState,
      pairing: { code: "004209", token: pairingToken, expiresAt: Date.now() + 60_000 },
    };
    let releaseRead = () => {};
    const staleRead = new Promise<void>((resolve) => {
      releaseRead = resolve;
    });
    const epoch = { current: 0 };
    const refreshEpoch = epoch.current;
    let visibleState: CompanionState | null = null;
    const refresh = staleRead.then(() => {
      if (companionStateRefreshIsCurrent(epoch, refreshEpoch)) visibleState = staleState;
    });

    visibleState = await mutateCompanionBridgeState(epoch, () => Promise.resolve(pairedState));
    releaseRead();
    await refresh;

    expect(visibleState).toBe(pairedState);
    expect(epoch.current).toBe(2);
  });
});

describe("manual pairing code placement", () => {
  it("shows the code directly when no QR link can be built", () => {
    expect(phonePairingManualCodeMode(true, null)).toBe("direct");
  });

  it("keeps the code in troubleshooting details when a QR is available", () => {
    expect(phonePairingManualCodeMode(true, "tako://pair?token=example")).toBe("details");
    expect(phonePairingManualCodeMode(false, null)).toBe("hidden");
  });
});

describe("Tailscale pairing onboarding", () => {
  it("explains every step between unchecked and ready", () => {
    expect(deriveTailscalePairingStatus({ enabled: false }, false).title).toBe("Already use Tailscale?");
    expect(deriveTailscalePairingStatus({ enabled: true }, false).title).toBe("Tailscale is not connected yet");
    expect(deriveTailscalePairingStatus({
      enabled: true,
      tailscale: "100.99.1.2",
    }, false).title).toBe("Turn on device names (MagicDNS) in Tailscale");
    expect(deriveTailscalePairingStatus({
      enabled: true,
      tailscale: "100.99.1.2",
      tailnetName: "mac.tail1234.ts.net",
    }, true)).toMatchObject({
      ready: true,
      title: "Ready on mac.tail1234.ts.net",
    });
  });

  it("surfaces sidecar failures instead of pretending Tailscale is merely absent", () => {
    expect(deriveTailscalePairingStatus({
      enabled: true,
      error: "the companion is not responding",
    }, false)).toEqual({
      ready: false,
      title: "Remote access needs attention",
    });
  });
});
