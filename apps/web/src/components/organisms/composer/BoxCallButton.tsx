import { useEffect } from "react";

import { takeCallAsk, useCallAsk } from "@/lib/call";
import { pressCall } from "@/lib/call/press";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { IconButton } from "@/components/atoms/IconButton";
import { Icon } from "@/components/atoms/icons/Icon";

export function BoxCallButton({ bot, isPhoneLayout, onCall }: {
  bot: Bot;
  isPhoneLayout: boolean;
  onCall: boolean;
}) {
  const asked = useCallAsk() === bot.id;
  useEffect(() => {
    if (asked && !onCall && takeCallAsk(bot.id)) pressCall(bot);
  }, [asked, onCall, bot]);
  const name = onCall ? t("call.onCall") : t("call.callWith", { name: bot.name });
  return (
    <IconButton look={isPhoneLayout ? "quiet" : "bot"} size={isPhoneLayout ? "window" : "row"} onClick={() => pressCall(bot)} disabled={onCall} label={name} data-call-button="composer">
      <Icon name="waveform" variant={isPhoneLayout ? undefined : "filled"} size={16} className="composer-glyph" />
    </IconButton>
  );
}
