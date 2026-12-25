import { describe, expect, it } from "vite-plus/test";
import en from "@/locales/en.json";
import type { Bot, InstanceInfo } from "@/state/store";
import {
  instanceSupportsLocalComputer,
  localComputerDisabledReason,
  persistedComputerSelectionMatches,
} from "./local-computer";

describe("local computer UI eligibility", () => {
  it("needs an AI that can use a computer", () => {
    const bot = {
      modelSelection: { instanceId: "claude", model: "test" },
    } satisfies Pick<Bot, "modelSelection">;
    const instances = [
      {
        instanceId: "claude",
        capabilities: { localComputerMcp: true },
      },
    ] satisfies Array<Pick<InstanceInfo, "instanceId" | "capabilities">>;
    expect(instanceSupportsLocalComputer(instances as InstanceInfo[], bot)).toBe(true);
    expect(
      instanceSupportsLocalComputer(
        [{ ...instances[0], capabilities: {} }] as InstanceInfo[],
        bot,
      ),
    ).toBe(false);
    expect(
      instanceSupportsLocalComputer(
        [{ ...instances[0], capabilities: { computerMcp: true } }] as InstanceInfo[],
        bot,
      ),
    ).toBe(true);
  });

  it("rejects a changed destination", () => {
    const expected = { computer: "cloud" as const, cloudBackend: "vps" as const };
    expect(persistedComputerSelectionMatches({ ...expected, persistedBot: expected })).toBe(true);
    expect(persistedComputerSelectionMatches({ ...expected, persistedBot: { computer: "cloud" } })).toBe(true);
    expect(persistedComputerSelectionMatches({ ...expected, persistedBot: { computer: undefined } })).toBe(false);
    expect(persistedComputerSelectionMatches({ ...expected, persistedBot: { computer: "vm" } })).toBe(false);
  });
});

describe("what the person reads about using this computer", () => {
  const app = { remote: false, host: { platform: "win32", label: "Windows" } } as DesktopCapabilities;
  const browser = { host: { platform: "other", label: "browser" } } as DesktopCapabilities;

  it.each([
    ["an AI that can't use a computer", { capabilities: app, providerSupportsLocal: false }, "This bot's AI can't use this computer. Pick another AI for it in the bot's settings."],
    ["a page of another server", { capabilities: { ...app, remote: true }, providerSupportsLocal: true }, "Bots on your own server can't use this computer. Switch back to this computer to use it."],
    ["a browser", { capabilities: browser, providerSupportsLocal: true }, "Only the Tako app on this computer can let a bot use it. Open the app here to use it."],
  ])("says what to do in plain words, never the parts underneath: %s", (_, asked, said) => {
    expect(localComputerDisabledReason(asked)).toBe(said);
  });

  it("has nothing against this computer in the app on it, nor against another device wherever it is shown", () => {
    expect(localComputerDisabledReason({ capabilities: app, providerSupportsLocal: true })).toBeNull();
    expect(localComputerDisabledReason({ capabilities: browser, providerSupportsLocal: true, device: { name: "desktop-d" } })).toBeNull();
  });
});
