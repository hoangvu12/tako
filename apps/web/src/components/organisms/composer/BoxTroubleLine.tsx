import { useEffect, useRef } from "react";

import type { DictationProblem } from "@/lib/dictation/use-dictation";
import { activeLocale, t } from "@/lib/i18n";
import { openSettings, openVoiceService } from "@/lib/open-settings";
import { phoneApp } from "@/lib/store-app";
import { phoneVoice } from "@/lib/voice-input/device";
import type { LocaleKey } from "@/locales";
import { useStore } from "@/state/store";
import { VOICE_COMPANIES, type DictationServiceId } from "../../../../../../packages/shared/voice-services";
import { Notice, type NoticeAction } from "@/components/molecules/Notice";
import { useVoiceServices, type ServiceId } from "@/components/organisms/voice/choose/services";
import { languageNamerIn } from "@/components/organisms/voice/presets/hearing-languages";

const SERVICE_NAMES: Partial<Record<DictationServiceId, { name: string }>> = VOICE_COMPANIES;

function words({ why, service: id, refusedModel, missingLanguage, cannotRunHere }: DictationProblem): string {
  if (refusedModel) return t("voice.call.refusedModel", { service: VOICE_COMPANIES[refusedModel.service].name, model: refusedModel.name });
  if (missingLanguage) return t("voice.local.languageMissing", { language: languageNamerIn(activeLocale())(missingLanguage) });
  if (cannotRunHere) return t("voice.local.cannotRun");
  const service = (id && SERVICE_NAMES[id]?.name) ?? t("call.trouble.theService");
  switch (why) {
    case "nothing-set-up": return t("dictation.needsVoice");
    case "english-only": return t("voice.local.englishOnly");
    case "mic-refused": return t("call.trouble.micRefused");
    case "mic-missing": return t("composer.voice.micMissing");
    case "no-key": return t("voice.parts.needsKeyToHear", { service });
    case "refused": return phoneApp() ? t("call.trouble.key", { service }) : t("voice.key.refused", { service });
    case "allowance": return t("call.trouble.allowance", { service });
    case "network": return t("voice.key.unreachable", { service });
    case "service": return t("composer.voice.serviceFailed", { service });
    case "home-computer": return phoneApp() ? t("dictation.trouble.homeComputer") : t("voice.key.unreachable", { service });
    case "language": return t("composer.dictation.language");
    case "recogniser": return t("composer.dictation.failed");
  }
}

function useLeavesOnceTheKeyIsAdded({ why, service }: DictationProblem, onLeave: () => void): void {
  const hasItsKey = useVoiceServices(why === "no-key")?.find(({ id }) => id === service)?.configured;
  const lackedIt = useRef(false);
  useEffect(() => {
    if (hasItsKey && lackedIt.current) onLeave();
    lackedIt.current = hasItsKey === false;
  }, [hasItsKey, onLeave]);
}

function useWaysOut({ why, service, refusedModel }: DictationProblem, { onLeave, onRetry, onThisDevice }: { onLeave(): void; onRetry?: () => void; onThisDevice?: () => void }): NoticeAction[] {
  const { dispatch } = useStore();
  const settings = (label: LocaleKey, of?: ServiceId): NoticeAction[] => [{
    label: t(label),
    "data-open-voice-settings": "",
    onClick: () => { dispatch(of ? openVoiceService(of) : openSettings("voice")); onLeave(); },
  }];
  if (refusedModel) return settings("voice.call.changeModel", refusedModel.service);
  switch (why) {
    case "nothing-set-up": case "english-only": return settings("call.trouble.openVoiceSettings");
    case "no-key": return settings("voice.key.add", service);
    case "refused": return settings("call.trouble.checkKey", phoneApp() ? service : undefined);
    case "mic-refused": {
      const openPhoneSettings = phoneVoice()?.openSettings;
      return openPhoneSettings ? [{ label: t("settings.voice.mic.openSettings"), onClick: () => { void openPhoneSettings(); } }] : [];
    }
    case "home-computer": return [
      ...(onRetry ? [{ label: t("common.tryAgain"), onClick: onRetry }] : []),
      ...(onThisDevice ? [{ label: t("dictation.useThisPhone"), onClick: onThisDevice }] : []),
    ];
    default: return [];
  }
}

export function BoxTroubleLine({ problem, ...ways }: { problem: DictationProblem; onLeave(): void; onRetry?: () => void; onThisDevice?: () => void }) {
  useLeavesOnceTheKeyIsAdded(problem, ways.onLeave);
  const actions = useWaysOut(problem, ways);
  return (
    <div data-dictation-trouble={problem.why} className="mb-2">
      <Notice tone="danger" actions={actions}>{words(problem)}</Notice>
    </div>
  );
}
