import { createElement, Fragment, type ReactNode } from "react";
import { t } from "@/lib/i18n";
import { openSettings } from "@/lib/open-settings";
import type { LocaleKey } from "@/locales";
import { useStore } from "@/state/store";
import { TextButton } from "@/components/atoms/TextButton";

function OpenVoiceSettings({ labelKey }: { labelKey: LocaleKey }) {
  const { dispatch } = useStore();
  return (
    <TextButton data-open-voice-settings="" onClick={() => dispatch(openSettings("voice"))}>{t(labelKey)}</TextButton>
  );
}

export function withVoiceSettings(text: string, labelKey: LocaleKey): ReactNode {
  return createElement(Fragment, null, text, " ", createElement(OpenVoiceSettings, { labelKey }));
}
