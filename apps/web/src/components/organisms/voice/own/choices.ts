import { useState } from "react";

import type { CopyingModelId, DictationThatKnowsIt, ModelForWork, OwnVoiceWork, WorkState } from "../../../../../../../packages/shared/own-voices";
import type { Hears } from "../../../../../../../packages/shared/voice-presets";
import { useModelsOnThisComputer, useVoiceSettings } from "../choose/services";
import { useVoicePresets } from "../presets/presets";
import { dictationFor, offersThatKnow, serviceToSetUp } from "./DictationForRecording";

type AsksDictation = Extract<WorkState, { phase: "asks-dictation" }>;
type Failed = Extract<WorkState, { phase: "failed" }>;

const pickOf = ({ from, model }: DictationThatKnowsIt): Hears => ({ from, ...(model ? { model } : {}) });

export function useChoices() {
  const presets = useVoicePresets(), { save } = useVoiceSettings(), hearing = useModelsOnThisComputer();
  const [pickedModel, setPickedModel] = useState<CopyingModelId | null>(null), [pickedDictation, setPickedDictation] = useState<Hears | null>(null);
  const offers = presets?.dictation.offers ?? [], usualDictation = presets?.dictation.now?.hears ?? null;

  function toMake({ models, model }: OwnVoiceWork) {
    const usable = models.filter(({ cannotCopyTheLanguage }) => cannotCopyTheLanguage === undefined), usual = models.find(({ id }) => id === model), unknown = usual?.cannotCopyTheLanguage;
    const ofPicked: ModelForWork | undefined = usable.find(({ id }) => id === (pickedModel ?? model)) ?? usable.find(({ missing }) => missing.bytes === 0) ?? usable[0];
    const needs = ofPicked?.dictation ?? { state: "not-needed" as const }, picked = pickedDictation ?? dictationFor(needs, usualDictation, offers);
    const asksForDictation = needs.state !== "not-needed" && (pickedDictation !== null || needs.state !== "here" || needs.bytesLeft > 0);
    return {
      usable, usual, unknown, ofPicked, mustPickAModel: usual?.insteadOf !== undefined || unknown !== undefined,
      dictation: asksForDictation ? { picked, offers, bytesLeft: pickedDictation === null && needs.state === "here" ? needs.bytesLeft : undefined } : null,
      cannotWriteDown: asksForDictation && (picked === null || serviceToSetUp(picked, offers) !== null),
      pickDictation: async (pick: Hears) => {
        setPickedDictation(pick);
        if (needs.state === "none-picked") await save({ dictationHears: pick });
      },
      yes: (name: string, keepRecording: boolean) => ({ name: name.trim(), model: ofPicked!.id, keepRecording, ...(asksForDictation && pickedDictation ? { dictation: pickedDictation } : {}) }),
    };
  }

  function toGoOn(state: AsksDictation) {
    const knownBy = hearing.filter(({ name }) => name === state.now), [usual] = state.offers;
    const isOffered = pickedDictation && state.offers.some(({ from, model }) => from === pickedDictation.from && (model === undefined || model === pickedDictation.model));
    return { picked: isOffered ? pickedDictation : usual ? pickOf(usual) : null, offers: offersThatKnow(offers, state.offers), onlyLanguage: knownBy.length === 1 && knownBy[0]!.languages.length === 1 ? knownBy[0]!.languages[0]! : null };
  }

  function toTryAgain({ models, model }: OwnVoiceWork, state: Failed) {
    if (state.why !== "dictation") return { dictation: null, cannotWriteDown: false, goesOnWith: null };
    const picked = pickedDictation ?? dictationFor(models.find(({ id }) => id === model)?.dictation, usualDictation, offers);
    return { dictation: { picked, offers: offersThatKnow(offers, [...state.offers, ...offers.filter(({ hasKey }) => !hasKey)]) }, cannotWriteDown: serviceToSetUp(picked, offers) !== null, goesOnWith: pickedDictation };
  }

  return { toMake, toGoOn, toTryAgain, pickModel: setPickedModel, pickDictation: setPickedDictation, forget: () => { setPickedModel(null); setPickedDictation(null); } };
}
