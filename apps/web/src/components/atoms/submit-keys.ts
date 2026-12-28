import type { KeyboardEvent } from "react";
import { imeComposing } from "@/lib/ime-composing";

export interface SubmitKeys {
  onSubmit?: (value: string) => void;
  submitsWith?: "enter" | "mod+enter";
  onKeyDown?: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
}

export const submitting = ({ onSubmit, submitsWith, onKeyDown }: SubmitKeys) => (event: KeyboardEvent<HTMLTextAreaElement>) => {
  onKeyDown?.(event);
  if (!onSubmit || !submitsWith || event.key !== "Enter" || event.defaultPrevented || imeComposing(event.nativeEvent)) return;
  if (submitsWith === "enter" ? event.shiftKey : !event.ctrlKey && !event.metaKey) return;
  event.preventDefault();
  onSubmit(event.currentTarget.value);
};
