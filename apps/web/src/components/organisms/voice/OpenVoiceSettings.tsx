import { createElement, Fragment, type ReactNode } from "react";
import { t } from "@/lib/i18n";
import { openSettings, openVoiceService } from "@/lib/open-settings";
import type { LocaleKey } from "@/locales";
import { useStore } from "@/state/store";
import { Pressable } from "@/components/atoms/Pressable";
import type { ServiceId } from "@/components/organisms/voice/choose/services";

export function OpenVoiceSettings({ labelKey, className, service }: { labelKey: LocaleKey; className?: string; service?: ServiceId }) {
  const { dispatch } = useStore();
  return (
    <Pressable data-open-voice-settings="" onClick={() => dispatch(service ? openVoiceService(service) : openSettings("voice"))}
      className={className ?? "shrink-0 rounded text-[13px] text-ink-secondary transition-colors hover:text-ink"}>
      {t(labelKey)}
    </Pressable>
  );
}

export function withVoiceSettings(text: string, labelKey: LocaleKey): ReactNode {
  return createElement(Fragment, null, text, " ", createElement(OpenVoiceSettings, { labelKey }));
}
