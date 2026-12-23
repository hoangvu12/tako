import { describe, expect, it, vi } from "vite-plus/test";

import { ADVANCED_FEATURE_KEYS, advancedModePatch } from "../../../../packages/shared/advanced-features";
import { advancedFeature, advancedModeEnabled, composerStopEnabled, builtInBrowserEnabled, llmThreadTitlesEnabled, phoneAppEnabled, phoneAppPrompted, shareLearnedSkillsMode, showToolCallsEnabled, skillAuthoringEnabled } from "./feature-flags";

describe("experimental feature flags", () => {
  it("keeps skill authoring on by default, before and after the config arrives", () => {
    expect(skillAuthoringEnabled(null)).toBe(true);
    expect(skillAuthoringEnabled({})).toBe(true);
    expect(skillAuthoringEnabled({ features: {} })).toBe(true);
    expect(skillAuthoringEnabled({ features: { skillAuthoring: true } })).toBe(true);
  });

  it("switches skill authoring off only on an explicit opt-out", () => {
    expect(skillAuthoringEnabled({ features: { skillAuthoring: false } })).toBe(false);
  });

  it("shows and prompts the phone app in a plain build, since both phone apps are out, and hides it only when a build asks", () => {
    vi.stubEnv("VITE_DUSK_PHONE_APP", "");
    expect(phoneAppEnabled()).toBe(true);
    expect(phoneAppPrompted()).toBe(true);
    vi.stubEnv("VITE_DUSK_PHONE_APP", "1");
    expect(phoneAppEnabled()).toBe(true);
    vi.stubEnv("VITE_DUSK_PHONE_APP", "0");
    expect(phoneAppEnabled()).toBe(false);
    expect(phoneAppPrompted()).toBe(false);
    vi.unstubAllEnvs();
  });

  it("keeps the experimental browser off until explicitly enabled", () => {
    expect(builtInBrowserEnabled(null)).toBe(false);
    expect(builtInBrowserEnabled({})).toBe(false);
    expect(builtInBrowserEnabled({ features: { browser: false } })).toBe(false);
    expect(builtInBrowserEnabled({ features: { browser: true } })).toBe(true);
  });

  it("hides tool-call chips by default", () => {
    expect(showToolCallsEnabled(null)).toBe(false);
    expect(showToolCallsEnabled({})).toBe(false);
    expect(showToolCallsEnabled({ features: { showToolCalls: false } })).toBe(false);
  });

  it("shows tool-call chips only after explicit opt-in", () => {
    expect(showToolCallsEnabled({ features: { showToolCalls: true } })).toBe(true);
  });

  it("keeps advanced mode off until switched on, and shows tool steps with it", () => {
    expect(advancedModeEnabled(null)).toBe(false);
    expect(advancedModeEnabled({ features: { advancedMode: false } })).toBe(false);
    expect(advancedModeEnabled({ features: { advancedMode: true } })).toBe(true);
    expect(showToolCallsEnabled({ features: { advancedMode: true } })).toBe(true);
  });

  it("starts every Advanced piece off in normal mode and lets each one differ from the top switch", () => {
    for (const key of ["advancedSteps", "advancedStopStep", "advancedStopInComposer", "advancedTrace", "acpPlanLines",
      "advancedModelName", "advancedTurnUsage", "advancedTurnTiming"] as const) {
      expect(advancedFeature(null, key)).toBe(false);
    }
    expect(composerStopEnabled({ features: { advancedMode: true } })).toBe(true);
    expect(advancedFeature({ features: { advancedMode: true } }, "acpPlanLines")).toBe(false);
    expect(advancedFeature({ features: { advancedMode: true, advancedTrace: false } }, "advancedTrace")).toBe(false);
    expect(advancedFeature({ features: { advancedStopStep: true } }, "advancedStopStep")).toBe(false);
    expect(advancedFeature({ features: { advancedStopStep: true, advancedSteps: true } }, "advancedStopStep")).toBe(true);
  });

  it("saves the top switch with its whole set, back to normal mode when off", () => {
    const on = advancedModePatch(true), off = advancedModePatch(false);
    expect(on).toMatchObject({ advancedMode: true, advancedSteps: true, advancedTrace: true, advancedStopInComposer: true, advancedModelName: true, advancedTurnUsage: true, advancedTurnTiming: true });
    expect(off).toMatchObject({ advancedMode: false, advancedSteps: false, advancedTrace: false, advancedStopInComposer: false });
    expect("acpPlanLines" in on).toBe(false);
    expect(ADVANCED_FEATURE_KEYS.every((key) => key in on)).toBe(true);
  });

  it("offers Regenerate title only while the server has generated titles on", () => {
    expect(llmThreadTitlesEnabled(null)).toBe(true);
    expect(llmThreadTitlesEnabled({ features: {} })).toBe(true);
    expect(llmThreadTitlesEnabled({ features: { llmThreadTitles: false } })).toBe(false);
    expect(llmThreadTitlesEnabled({ features: { llmThreadTitles: true } })).toBe(true);
  });

  it("offers sharing learned skills only with the skills library, asking by default", () => {
    expect(shareLearnedSkillsMode(null)).toBe("off");
    expect(shareLearnedSkillsMode({ features: { shareLearnedSkills: "auto" } })).toBe("off");
    expect(shareLearnedSkillsMode({ features: { skillsLibrary: true } })).toBe("ask");
    expect(shareLearnedSkillsMode({ features: { skillsLibrary: true, shareLearnedSkills: "auto" } })).toBe("auto");
    expect(shareLearnedSkillsMode({ features: { skillsLibrary: true, shareLearnedSkills: "off" } })).toBe("off");
  });
});
