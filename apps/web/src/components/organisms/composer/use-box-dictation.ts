import { useEffect, useRef } from "react";
import { useDictation } from "@/lib/dictation/use-dictation";
import { serviceForTakesHere, useThisDeviceTake } from "@/lib/dictation/this-device";
import { phoneApp } from "@/lib/store-app";
import { useVoicePrefs } from "@/lib/voice-input/prefs";
import { closesOnBack } from "@/mobile/back-layers";
import { useStore } from "@/state/store";
import { opensKeyboardOnFocus, type ComposerField } from "./use-composer-field";

export function useBoxDictation({ field, onCall }: { field: ComposerField; onCall: boolean }) {
  const { state } = useStore();
  const thisDevice = useThisDeviceTake(), { dictateThrough } = useVoicePrefs();
  const take = useDictation({
    draftId: field.draftId,
    service: serviceForTakesHere(dictateThrough, state.config?.voice?.dictationThrough ?? null, thisDevice !== null),
    thisDevice,
    blocked: onCall,
    selection: () => {
      const input = field.inputRef.current, end = field.read().length;
      return input ? { start: input.selectionStart, end: input.selectionEnd } : { start: end, end };
    },
    onText: (words, at) => { field.write(words); field.showCaret(at); },
  });
  const running = take.phase !== "idle", hearing = take.phase === "starting" || take.phase === "listening";
  const { cancel } = take;
  useEffect(() => (phoneApp() && hearing ? closesOnBack(cancel, { coversChat: false }) : undefined), [hearing, cancel]);

  const micRef = useRef<HTMLButtonElement>(null);
  const wasRunning = useRef(false);
  useEffect(() => {
    const ended = wasRunning.current && !running;
    wasRunning.current = running;
    if (!ended || document.activeElement !== micRef.current || opensKeyboardOnFocus()) return;
    requestAnimationFrame(() => {
      const input = field.inputRef.current;
      if (input && !input.disabled && document.activeElement === micRef.current) input.focus({ preventScroll: true });
    });
  }, [running]);

  return { ...take, running, hearing, micRef, startOnThisDevice: thisDevice ? take.startOnThisDevice : undefined };
}
