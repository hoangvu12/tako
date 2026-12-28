import type { VoiceParts, VoicePresets } from "../../../../../../../packages/shared/voice-presets";
import { removePreset, renamePreset, settingsAsSavedNow, takeCallsWithPreset, useOfferedParts, useSavedPresets } from "@/state/server-data/voice";
import { useStore } from "@/state/store";

export interface PresetsRead { presets: VoicePresets | null; offers: VoiceParts | null; readAgain(): void }

export function usePresetsAsSavedNow(): PresetsRead {
  const presets = useSavedPresets(), offers = useOfferedParts();
  return { presets: presets.value, offers: offers.value, readAgain: () => { void presets.askAgain(); void offers.askAgain(); } };
}

export interface PresetChanges { use(id: string): Promise<void>; stopUsing(): Promise<void>; rename(id: string, name: string): Promise<void>; remove(id: string): Promise<void> }

export function usePresetChanges(): PresetChanges {
  const { dispatch } = useStore();
  const thenReadWhatCallsUse = async (changed: Promise<unknown>): Promise<void> => {
    await changed;
    await settingsAsSavedNow().then((config) => dispatch({ type: "configStatus", config })).catch(() => undefined);
  };
  return {
    use: (id) => thenReadWhatCallsUse(takeCallsWithPreset(id)),
    stopUsing: () => thenReadWhatCallsUse(takeCallsWithPreset(null)),
    rename: async (id, name) => { await renamePreset(id, name); },
    remove: (id) => thenReadWhatCallsUse(removePreset(id)),
  };
}
