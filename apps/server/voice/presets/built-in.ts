import { PARTS_SERVICE_IDS, type BuiltInPresetId, type PartsServiceId, type PresetParts, type WirePreset } from "../../../../packages/shared/voice-presets.ts";
import type { VoiceServiceId } from "../../../../packages/shared/voice-services.ts";
import type { Picks } from "../contract.ts";
import { ELEVENLABS_VOICE } from "../elevenlabs-models.ts";
import { datedShelf, type DatedShelf } from "../models.ts";

export const BUILT_IN_PARTS: Readonly<Record<BuiltInPresetId, PresetParts>> = {
  gemini: { live: "gemini" },
  xai: { live: "xai" },
  openai: { live: "openai" },
  elevenlabs: { hears: { from: "elevenlabs" }, thinks: { by: "service", service: "elevenlabs" }, speaks: { from: "elevenlabs" } },
  deepgram: { hears: { from: "deepgram" }, thinks: { by: "service", service: "deepgram" }, speaks: { from: "deepgram" } },
  computer: { hears: { from: "local" }, thinks: { by: "tako" }, speaks: { from: "local" } },
};

export const IN_ITS_OWN_CALL: Readonly<Record<PartsServiceId, { hears: { id?: string; name: string }; speaks: DatedShelf }>> = {
  /** Tako's agent names no hearing model, and this is the default (elevenlabs.io/docs/api-reference/agents/create, read 2026-12-27). */
  elevenlabs: { hears: { id: "scribe_v3_live", name: "Scribe v3 Live" }, speaks: ELEVENLABS_VOICE },
  deepgram: { hears: { name: "Flux" }, speaks: datedShelf({ id: "flux", name: "Flux" }) },
};

export function serviceHolding(parts: PresetParts): VoiceServiceId | null {
  if ("live" in parts) return parts.live;
  const { hears, thinks, speaks } = parts;
  if (thinks.by !== "service" || hears.from !== thinks.service || speaks.from !== thinks.service) return null;
  const inCall = IN_ITS_OWN_CALL[thinks.service];
  const hearsSo = !hears.model || hears.model === inCall.hears.id, speaksSo = !speaks.model || inCall.speaks.lastReadOrAsIs(speaks.model, "") !== undefined;
  return hearsSo && speaksSo ? thinks.service : null;
}

export function serviceThinkingIn(parts: PresetParts): Pick<WirePreset, "thinksFrom" | "thinksStaysWith"> {
  if ("live" in parts) return {};
  const thinksFrom = PARTS_SERVICE_IDS.find((service) => serviceHolding({ ...parts, thinks: { by: "service", service } }) !== null);
  if (!thinksFrom || parts.thinks.by !== "service") return thinksFrom ? { thinksFrom } : {};
  const { hears, speaks } = IN_ITS_OWN_CALL[thinksFrom];
  return { thinksFrom, thinksStaysWith: { hears: hears.id ? [hears.id] : [], speaks: speaks.models.map(({ id }) => id) } };
}

export function callPicksOf(parts: PresetParts): Picks {
  const answering = "live" in parts ? parts.model : parts.thinks.by === "service" ? parts.thinks.model : undefined, voice = "live" in parts ? undefined : parts.speaks.model;
  return { ...(answering ? { answering } : {}), ...(voice ? { voice } : {}) };
}
