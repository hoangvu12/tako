import { useEffect, useRef, useState } from "react";

import { BareTextArea } from "@/components/atoms/BareField";
import { Pressable } from "@/components/atoms/Pressable";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { sendsMessage, useSendKey } from "@/lib/send-key";
import type { userBubbleStyle } from "@/lib/user-bubble-tone";
import { SIMPLE_BUBBLE_MAX, SIMPLE_USER_BUBBLE } from "./chat-bubble";

const EDITOR_BUTTON = "relative h-7 rounded-full px-3 text-label touch:before:absolute touch:before:-inset-x-1 touch:before:-inset-y-2 touch:before:content-['']";

export function BubbleEditor({
  initial,
  onCancel,
  onSubmit,
  bubbleStyle,
}: {
  initial: string;
  onCancel: () => void;
  onSubmit: (text: string) => void;
  bubbleStyle?: ReturnType<typeof userBubbleStyle>;
}) {
  const [draft, setDraft] = useState(initial);
  const sendKey = useSendKey();
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  const submit = () => {
    if (draft.trim()) onSubmit(draft.trim());
  };
  return (
    <div
      data-chat-bubble="simple"
      className={cn(
        "w-full",
        SIMPLE_BUBBLE_MAX, SIMPLE_USER_BUBBLE, "py-2",
        bubbleStyle && "user-bubble-colored",
      )}
      style={bubbleStyle}
    >
      <BareTextArea
        grows={false}
        ref={ref}
        dir="auto"
        value={draft}
        onValueChange={setDraft}
        onKeyDown={(e) => {
          if (sendsMessage(e.nativeEvent, sendKey)) {
            e.preventDefault();
            submit();
          }
          if (e.key === "Escape") onCancel();
        }}
        rows={Math.min(10, Math.max(2, draft.split("\n").length))}
        className="leading-[22px]"
      />
      <div className="mt-[13px] flex items-center justify-end gap-2">
        <Pressable onClick={onCancel} className={cn(EDITOR_BUTTON, "text-ink-secondary hover:bg-raised hover:text-ink")}>{t("common.cancel")}</Pressable>
        <Pressable onClick={submit} disabled={!draft.trim()} className={cn(EDITOR_BUTTON, "bg-ink font-medium disabled:opacity-40", bubbleStyle ? "text-(--grok-bubble,var(--color-bubble-user))" : "text-app")}>{t("chat.send")}</Pressable>
      </div>
    </div>
  );
}
