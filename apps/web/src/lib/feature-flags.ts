import { t } from "./i18n";
import { phoneApp } from "./store-app";
import { ADVANCED_FEATURES, advancedFeatureOn, type AdvancedFeatureKey } from "../../../../packages/shared/advanced-features";

export interface FeatureFlagConfig {
  features?: { skillAuthoring?: boolean; showToolCalls?: boolean; advancedMode?: boolean; browser?: boolean; acpPlanLines?: boolean; threadSteps?: boolean; advancedSteps?: boolean; replySources?: boolean; advancedStopStep?: boolean; advancedStopInComposer?: boolean; advancedTrace?: boolean; advancedModelName?: boolean; advancedTurnUsage?: boolean; advancedTurnTiming?: boolean; llmThreadTitles?: boolean; quickUpdates?: boolean; compactIdleChats?: boolean; };
  browserEngine?: { kind: "engine" | "unavailable"; reason?: string; installable?: boolean; offered?: boolean; installing?: boolean; installError?: string };
}

export function phoneAppHiddenByBuild(): boolean {
  return import.meta.env?.VITE_TAKO_PHONE_APP === "0";
}

export function phoneAppEnabled(): boolean {
  return !phoneAppHiddenByBuild();
}

export function phoneAppPrompted(): boolean {
  return !phoneAppHiddenByBuild();
}

export function liveCallEnabled(): boolean {
  return import.meta.env?.VITE_TAKO_LIVE_CALL === "1" && !phoneApp();
}

export function voiceCallsEnabled(): boolean {
  return import.meta.env?.VITE_TAKO_VOICE_CALL !== "0";
}

export function browserAvailable(config: FeatureFlagConfig | null | undefined): boolean {
  return config?.browserEngine?.kind === "engine";
}

export function browserUnavailableReason(config: FeatureFlagConfig | null | undefined): string {
  const engine = config?.browserEngine;
  if (engine?.kind === "unavailable" && engine.installable) return t("browser.notInstalled");
  if (engine?.kind === "unavailable" && engine.reason) return engine.reason;
  return t("browser.noEngine");
}

export function skillAuthoringEnabled(config: FeatureFlagConfig | null | undefined): boolean {
  return config?.features?.skillAuthoring !== false;
}

export function builtInBrowserOffered(config: FeatureFlagConfig | null | undefined): boolean {
  return config?.browserEngine?.offered === true;
}

export function builtInBrowserEnabled(config: FeatureFlagConfig | null | undefined): boolean {
  return config?.features?.browser === true;
}

export function showToolCallsEnabled(config: FeatureFlagConfig | null | undefined): boolean {
  return config?.features?.showToolCalls === true || advancedFeatureOn(config?.features, "advancedSteps");
}

export function advancedModeEnabled(config: FeatureFlagConfig | null | undefined): boolean {
  return config?.features?.advancedMode === true;
}

export function advancedFeature(config: FeatureFlagConfig | null | undefined, key: AdvancedFeatureKey): boolean {
  const needs = ADVANCED_FEATURES.find((entry) => entry.key === key)?.needs;
  return advancedFeatureOn(config?.features, key) && (!needs || advancedFeatureOn(config?.features, needs));
}

export function composerStopEnabled(config: FeatureFlagConfig | null | undefined): boolean {
  return advancedFeature(config, "advancedStopInComposer");
}

export function llmThreadTitlesEnabled(config: FeatureFlagConfig | null | undefined): boolean {
  return config?.features?.llmThreadTitles !== false;
}

export function quickUpdatesEnabled(config: FeatureFlagConfig | null | undefined): boolean {
  return config?.features?.quickUpdates === true;
}

export function compactIdleChatsEnabled(config: FeatureFlagConfig | null | undefined): boolean {
  return config?.features?.compactIdleChats !== false;
}
