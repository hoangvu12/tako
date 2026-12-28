import { t } from "@/lib/i18n";
import { usePhoneLayout } from "@/lib/use-media-query";
import { PasswordField } from "@/components/atoms/PasswordField";
import { looksLikeOtherKey } from "./key-catalog";
import { cleanKey, looksLikeKey } from "./key-save";
import type { KeyEditing } from "./use-key-editing";

export function KeyInput({ editing, inWindowAs }: { editing: KeyEditing; inWindowAs?: string }) {
  const { row, target, label, draft, changeDraft, replacing, cancelReplace, inputRef, busy, save } = editing;
  const isTight = usePhoneLayout();
  const isReplacingInPlace = replacing && !inWindowAs;
  return (
    <PasswordField
      data-key-input
      ref={inputRef}
      value={draft}
      onValueChange={changeDraft}
      onPaste={(event) => {
        const pasted = cleanKey(event.clipboardData.getData("text"));
        if (!pasted) return;
        event.preventDefault();
        changeDraft(pasted);
        if (looksLikeKey(pasted) && !looksLikeOtherKey(row, pasted)) void save(pasted);
      }}
      onEnter={() => void save(draft)}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !isReplacingInPlace) return;
        event.preventDefault();
        event.stopPropagation();
        cancelReplace();
      }}
      showLabel={t("keys.row.show")}
      autoComplete="off"
      className={inWindowAs ? undefined : "min-w-[min(100%,10rem)] flex-1"}
      disabled={busy === "saving"}
      placeholder={replacing ? t("keys.row.newKey") : target.placeholderKey ? t(isTight ? "settings.voice.keyPlaceholder" : target.placeholderKey) : target.placeholder}
      aria-label={label}
      autoFocus={isReplacingInPlace}
      data-autofocus={inWindowAs ? "" : undefined}
      id={inWindowAs}
    />
  );
}
