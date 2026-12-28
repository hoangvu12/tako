import { useEffect, useRef, useState } from "react";

import { BareTextArea } from "@/components/atoms/BareField";
import { Button } from "@/components/atoms/Button";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { sendsMessage, useSendKey } from "@/lib/send-key";
import type { userBubbleStyle } from "@/lib/user-bubble-tone";
import { SIMPLE_BUBBLE_MAX, SIMPLE_USER_BUBBLE } from "./chat-bubble";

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
        <Button look="quiet" size="row" onClick={onCancel}>{t("common.cancel")}</Button>
        <Button look="primary" size="row" onClick={submit} disabled={!draft.trim()}>{t("chat.send")}</Button>
      </div>
    </div>
  );
}
