import { describe, expect, it } from "vite-plus/test";
import en from "@/locales/en.json";
import {
  persistedComputerSelectionMatches,
  shouldPollCloudPreview,
} from "./local-computer";

describe("the picture of the cloud desktop", () => {
  it("refuses cloud preview polling when a stale ready phase belongs to Auto or another destination", () => {
    const ready = {
      computer: "cloud" as const,
      cloudBackend: "vps" as const,
      phase: "ready",
      botId: "bot-a",
      resolvedBotId: "bot-a",
      resolvedComputer: "cloud" as const,
      resolvedCloudBackend: "vps" as const,
    };
    expect(shouldPollCloudPreview(ready)).toBe(true);
    expect(shouldPollCloudPreview({ ...ready, computer: undefined })).toBe(false);
    expect(shouldPollCloudPreview({ ...ready, computer: "local" })).toBe(false);
    expect(shouldPollCloudPreview({ ...ready, phase: "starting" })).toBe(false);
    expect(shouldPollCloudPreview({ ...ready, botId: "bot-b" })).toBe(false);
    expect(shouldPollCloudPreview({ ...ready, resolvedBotId: null })).toBe(false);
    expect(shouldPollCloudPreview({ ...ready, resolvedComputer: undefined })).toBe(false);
    expect(shouldPollCloudPreview({ ...ready, cloudBackend: "box" })).toBe(false);
    expect(shouldPollCloudPreview({ ...ready, resolvedCloudBackend: "box" })).toBe(false);
  });

  it("normalizes saved legacy backends to VPS and rejects a changed destination", () => {
    const expected = { computer: "0a1b2c3d4e5f", cloudBackend: "vps" as const };
    expect(persistedComputerSelectionMatches({ ...expected, persistedBot: expected })).toBe(true);
    expect(persistedComputerSelectionMatches({ ...expected, persistedBot: { computer: expected.computer } })).toBe(true);
    expect(persistedComputerSelectionMatches({ ...expected, persistedBot: { computer: expected.computer, cloudBackend: "box" } })).toBe(true);
    expect(persistedComputerSelectionMatches({ ...expected, persistedBot: { computer: undefined } })).toBe(false);
    expect(persistedComputerSelectionMatches({ ...expected, persistedBot: { computer: "3f1f4c2e-8f6b-4a52-9d3e-1c2b3a4d5e6f" } })).toBe(false);
  });
});

describe("what the person reads about where a bot works", () => {
  it("keeps the same plain words in the questions and the place lines the app shows", () => {
    const shown = Object.entries(en as Record<string, string>).filter(([key]) =>
      key.startsWith("place.view.") || key.startsWith("place.action."));
    expect(shown.length).toBeGreaterThan(40);
    for (const [key, text] of shown) expect(text, key).not.toMatch(/DevTools|profile[- ]access|grant\b|bind to|\x42oat key/i);
    expect((en as Record<string, string>)["place.view.ccNeedsKey.line"]).toContain("your own machine");
    for (const [key, text] of shown) expect(text, key).not.toMatch(/\x42oat|credit|hours left/i);
  });
});
