import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { PHONE_CHAT_MOTION } from "@/lib/phone-chat-motion";
import { phoneApp } from "@/lib/store-app";
import { Pressable } from "@/components/atoms/Pressable";
import { Icon } from "@/components/atoms/icons/Icon";

function useLeaving(shown: boolean): boolean {
  const [leaving, setLeaving] = useState(false);
  const [was, setWas] = useState(shown);
  if (was !== shown) {
    setWas(shown);
    setLeaving(!shown && phoneApp());
  }
  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => setLeaving(false), PHONE_CHAT_MOTION.jump.outMs);
    return () => clearTimeout(timer);
  }, [leaving]);
  return leaving;
}

export function JumpToLatestButton({ shown, onClick, className }: { shown: boolean; onClick: () => void; className?: string }) {
  const leaving = useLeaving(shown);
  if (!shown && !leaving) return null;
  return (
    <div className="relative">
      <Pressable
        onClick={onClick}
        aria-label={t("chat.jumpToLatestAria")}
        aria-hidden={leaving || undefined}
        tabIndex={leaving ? -1 : undefined}
        data-leaving={leaving ? "" : undefined}
        className={cn("chat-jump absolute left-1/2 z-10 flex size-8 -translate-x-1/2 items-center justify-center rounded-full bg-composer text-ink shadow-lift transition-colors duration-[120ms] ease-out hover:bg-[color-mix(in_srgb,var(--color-composer),var(--color-ink)_6%)]", leaving && "pointer-events-none", className)}
      >
        <Icon name="arrow-down" size={16} />
      </Pressable>
    </div>
  );
}
