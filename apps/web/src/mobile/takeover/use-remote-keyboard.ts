import { useEffect, type RefObject } from "react";
import { SPECIAL_KEYS } from "../screen-trackpad";
import type { RemoteInput } from "../ScreenTrackpad";

export function useRemoteKeyboard(keyboard: RefObject<HTMLInputElement | null>, remote: RefObject<RemoteInput>) {
  useEffect(() => {
    const field = keyboard.current;
    if (!field) return;
    const keydown = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      const special = SPECIAL_KEYS[event.key];
      if (!special) return;
      event.preventDefault();
      remote.current.key(special.keysym, special.code);
    };
    const beforeinput = (event: InputEvent) => {
      if (event.inputType === "insertText" || event.inputType === "insertReplacementText") {
        event.preventDefault();
        if (event.data) remote.current.text(event.data);
      } else if (event.inputType === "insertLineBreak" || event.inputType === "insertParagraph") {
        event.preventDefault();
        remote.current.key(SPECIAL_KEYS.Enter!.keysym, "Enter");
      } else if (event.inputType === "deleteContentBackward") {
        event.preventDefault();
        remote.current.key(SPECIAL_KEYS.Backspace!.keysym, "Backspace");
      }
    };
    // A composition (kana, pinyin) cannot be cancelled in beforeinput.
    const compositionend = (event: CompositionEvent) => {
      if (event.data) remote.current.text(event.data);
      field.value = "";
    };
    const fallbackInput = (event: Event) => {
      if (event instanceof InputEvent && event.isComposing) return;
      if (!field.value) return;
      const text = field.value;
      field.value = "";
      remote.current.text(text);
    };
    field.addEventListener("keydown", keydown);
    field.addEventListener("beforeinput", beforeinput);
    field.addEventListener("compositionend", compositionend);
    field.addEventListener("input", fallbackInput);
    return () => {
      field.removeEventListener("keydown", keydown);
      field.removeEventListener("beforeinput", beforeinput);
      field.removeEventListener("compositionend", compositionend);
      field.removeEventListener("input", fallbackInput);
    };
  }, [keyboard, remote]);
}
