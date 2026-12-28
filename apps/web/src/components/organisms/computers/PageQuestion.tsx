// Adapted from pingdotgg/t3code@00cdceb1 apps/web/src/browser/ServerBrowserSurface.tsx, MIT License, Copyright (c)
// 2026 T3 Tools Inc. (full text in third_party/t3-code/LICENSE); modified.
import { useState } from "react";
import { Button } from "@/components/atoms/Button";
import { TextField } from "@/components/atoms/TextField";
import type { PreviewStreamControl, PreviewStreamInput } from "@/lib/browser-stream-client";
import { t } from "@/lib/i18n";

export function PageQuestion({ question, isYours, answer }: {
  question: NonNullable<PreviewStreamControl["dialog"]>;
  isYours: boolean;
  answer: (message: PreviewStreamInput) => void;
}) {
  const [promptText, setPromptText] = useState(question.defaultValue ?? "");
  return (
    <div className="absolute inset-x-3 top-3 z-20 mx-auto flex max-w-sm flex-col gap-2 rounded-xl border border-transparent bg-card p-3 text-ink shadow-xl" role="dialog" aria-label={t("browser.stream.dialog")}>
      <p className="break-words text-label">{question.message}</p>
      {isYours ? (
        <>
          {question.type === "prompt" ? <TextField aria-label={t("browser.stream.dialogResponse")} value={promptText} onValueChange={setPromptText} /> : null}
          <div className="flex justify-end gap-2">
            <Button onClick={() => answer({ type: "dialog", accept: false })}>{t("chat.error.dismiss")}</Button>
            <Button look="primary" onClick={() => answer({ type: "dialog", accept: true, ...(question.type === "prompt" ? { promptText } : {}) })}>{t("browser.stream.accept")}</Button>
          </div>
        </>
      ) : <p className="text-small text-ink-secondary">{t("browser.stream.takeToRespond")}</p>}
    </div>
  );
}
