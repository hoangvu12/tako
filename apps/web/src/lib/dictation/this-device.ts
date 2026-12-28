import { useMemo, useSyncExternalStore } from "react";

import { useStoreRef } from "@/state/store-ref";
import type { DictationServiceId } from "../../../../../packages/shared/voice-services";
import { activeLocale } from "../i18n";
import { phoneApp } from "../store-app";
import type { VoiceBridge } from "../voice-input/bridge";
import { currentVoiceDevice, onPhoneVoice, phoneVoice } from "../voice-input/device";
import { dictationLocale } from "../voice-input/locale";
import type { VoicePrefs } from "../voice-input/prefs";
import { voiceBridgeFor } from "../voice-input/select";
import { deviceKnownWord, mendTranscript, vocabularyHints, voiceVocabulary, type VocabTerm } from "../voice-input/vocabulary";
import type { DictationTrouble, OpenTake } from "./link";

function recogniserHere(): VoiceBridge | null {
  const device = currentVoiceDevice();
  return phoneApp() && device.system ? voiceBridgeFor({ kind: "system", engine: device.system }) : null;
}

function troubleOf(reason: string | undefined): DictationTrouble {
  if (reason === "unsupported-locale") return "language";
  if (reason === "microphone-blocked") return "mic-refused";
  if (reason === "microphone-missing") return "mic-missing";
  return "recogniser";
}

function unchangedWords(before: string, now: string): number {
  let same = 0;
  while (same < before.length && before[same] === now[same]) same += 1;
  return same === now.length || now[same] === " " ? same : now.lastIndexOf(" ", same) + 1;
}

function recogniserTake(recogniser: VoiceBridge, readTermsAndLocale: () => { terms: readonly VocabTerm[]; locale: string | undefined }): OpenTake {
  return (on) => {
    const { terms, locale } = readTermsAndLocale();
    let over = false;
    let heard = "";
    const close = () => {
      over = true;
      for (const off of listeners) off();
    };
    const listeners = [
      recogniser.onSpeechTranscript(({ text }) => {
        const now = typeof text === "string" ? mendTranscript(text.trim(), terms, deviceKnownWord()) : "";
        if (!now) return;
        const settled = unchangedWords(heard, now);
        heard = now;
        on.words(now.slice(0, settled), now.slice(settled));
      }),
      recogniser.onSpeechEnd(({ code, reason }) => {
        close();
        if (code === 0) on.done(heard);
        else on.failed(troubleOf(reason));
      }),
      recogniser.onSpeechLevel?.(on.level) ?? (() => {}),
    ];
    const lost = () => {
      if (over) return;
      close();
      on.failed("recogniser");
    };
    recogniser.speechStart({ ...(locale ? { locale } : {}), vocabulary: vocabularyHints(terms) }).then(() => { if (!over) on.microphoneLive(); }, lost);
    return {
      finish: () => {
        if (over) return;
        if (recogniser.speechFinish) return void recogniser.speechFinish().catch(lost);
        close();
        void recogniser.speechStop().catch(() => {});
        on.done(heard);
      },
      cancel: () => {
        if (over) return;
        close();
        void recogniser.speechStop().catch(() => {});
      },
    };
  };
}

export function useThisDeviceTake(): OpenTake | null {
  useSyncExternalStore(onPhoneVoice, phoneVoice, () => null);
  const store = useStoreRef();
  const recogniser = recogniserHere();
  return useMemo(() => recogniser && recogniserTake(recogniser, () => {
    const { bots, config } = store.state();
    const spoken = config?.voice?.language;
    const chosen = spoken && spoken !== "auto" ? spoken : "";
    return {
      terms: voiceVocabulary({ bots, person: config?.profile?.name }),
      locale: chosen || phoneVoice() ? dictationLocale(chosen || activeLocale(), navigator.languages ?? []) : undefined,
    };
  }), [recogniser, store]);
}

export function serviceForTakesHere(choice: VoicePrefs["dictateThrough"], service: DictationServiceId | null, listensHere: boolean): DictationServiceId | null {
  return listensHere && choice === "this-device" ? null : service;
}
