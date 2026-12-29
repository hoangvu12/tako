import { useEffect, useState } from "react";
import type { ComposerField } from "./use-composer-field";

export function useHasFocus({ inputRef }: ComposerField): boolean {
  const [hasFocus, setHasFocus] = useState(false);
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    const look = () => setHasFocus(input.ownerDocument.activeElement === input);
    look();
    input.addEventListener("focus", look);
    input.addEventListener("blur", look);
    return () => { input.removeEventListener("focus", look); input.removeEventListener("blur", look); };
  }, [inputRef]);
  return hasFocus;
}
