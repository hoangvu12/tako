import { useEffect } from "react";

import { takeCallAsk, useCallAsk } from "@/lib/call";
import { pressCall } from "@/lib/call/press";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { AudioLines } from "@/icons";
import { Icon } from "@/components/atoms/icons/Icon";

export function BoxCallButton({ bot, fill, ink, plain, onCall }: {
  bot: Bot;
  fill: string;
  ink: string;
  plain: boolean;
  onCall: boolean;
}) {
  const asked = useCallAsk() === bot.id;
  useEffect(() => {
    if (asked && !onCall && takeCallAsk(bot.id)) pressCall(bot);
  }, [asked, onCall, bot]);
  const name = onCall ? t("call.onCall") : t("call.callWith", { name: bot.name });
  return (
    <button
      type="button"
      onClick={() => pressCall(bot)}
      disabled={onCall}
      aria-label={name}
      title={name}
      data-call-button="composer"
      style={plain || onCall ? undefined : { backgroundColor: fill, color: ink }}
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full disabled:cursor-default",
        plain ? "size-8 text-ink-tertiary hover:text-ink disabled:text-ink/[0.26]" : "composer-press size-7 hover:brightness-[0.88] disabled:bg-ink/[0.08] disabled:text-ink/[0.26]",
      )}
    >
      {plain ? <AudioLines size={16} aria-hidden="true" /> : <Icon name="waveform" variant="filled" size={16} className="composer-glyph" />}
    </button>
  );
}
