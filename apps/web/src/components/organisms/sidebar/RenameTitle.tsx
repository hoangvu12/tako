import { useEffect, useRef, useState } from "react";
import { t } from "@/lib/i18n";

import { BareField } from "@/components/atoms/BareField";
import { nextRename, selectName } from "@/lib/rename";
import { cn } from "@/lib/cn";
import { BOT_PROFILE_LIMITS } from "../../../../../../packages/shared/bot-profile";

export function RenameField({ value, onEnd, className }: {
  value: string;
  onEnd: (renamedTo: string | null) => void;
  className?: string;
}) {
  const [draft, setDraft] = useState(value);
  return (
    <BareField
      autoFocus
      value={draft}
      maxLength={BOT_PROFILE_LIMITS.name}
      aria-label={t("rename.aria")}
      onFocus={(event) => selectName(event.currentTarget)}
      onValueChange={setDraft}
      onBlur={() => onEnd(nextRename(value, draft))}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing) {
          event.preventDefault();
          event.stopPropagation();
          onEnd(nextRename(value, draft));
        }
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onEnd(null);
        }
      }}
      className={className}
    />
  );
}

export function RenameTitle({
  value,
  onCommit,
  onEditingChange,
  editRequest = 0,
  className,
  inputClassName,
}: {
  value: string;
  onCommit: (next: string) => void;
  onEditingChange?: (editing: boolean) => void;
  editRequest?: number;
  className?: string;
  inputClassName?: string;
}) {
  const [editing, setEditing] = useState(false);
  const handledRequest = useRef(editRequest);

  const setMode = (next: boolean) => {
    setEditing(next);
    onEditingChange?.(next);
  };

  useEffect(() => {
    if (editRequest === handledRequest.current) return;
    handledRequest.current = editRequest;
    if (editRequest === 0) return;
    setMode(true);
  }, [editRequest]);

  if (editing) {
    return <RenameField value={value} className={inputClassName} onEnd={(renamedTo) => {
      setMode(false);
      if (renamedTo) onCommit(renamedTo);
    }} />;
  }

  const startRename = (event: { preventDefault(): void; stopPropagation(): void }) => {
    event.preventDefault();
    event.stopPropagation();
    setMode(true);
  };

  return (
    <span
      className={cn("cursor-text", className)}
      data-tip-clipped={value}
      tabIndex={0}
      role="button"
      aria-label={t("rename.named", { name: value })}
      onDoubleClick={startRename}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          startRename(event);
        }
      }}
    >
      {value}
    </span>
  );
}
