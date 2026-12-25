import { useState } from "react";

import { t } from "@/lib/i18n";
import { Toast } from "./Toast";

/** Grok's undo toast: what just happened, and Undo to put it back. */
export function UndoToast({ text, onUndo, onDone, failedText, timeoutMs }: {
  text: string; onUndo: () => Promise<unknown>; onDone: () => void;
  failedText: string;
  timeoutMs: number;
}) {
  const [failed, setFailed] = useState(false);
  const [undoing, setUndoing] = useState(false);
  return <Toast text={failed ? failedText : text} tone={failed ? "error" : "done"} onDone={onDone} timeoutMs={timeoutMs}
    action={failed ? undefined : { label: t("common.undo"), disabled: undoing, onClick: () => {
      setUndoing(true);
      void onUndo().then(onDone, () => setFailed(true)).finally(() => setUndoing(false));
    } }} />;
}
