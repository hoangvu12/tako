import { useEffect, useRef } from "react";

import type { DictationProblem } from "@/lib/dictation/use-dictation";
import { activeLocale, t } from "@/lib/i18n";
import { phoneApp } from "@/lib/store-app";
import { phoneVoice } from "@/lib/voice-input/device";
import { VOICE_COMPANIES, type DictationServiceId } from "../../../../../../packages/shared/voice-services";
import { OpenVoiceSettings } from "@/components/organisms/voice/OpenVoiceSettings";
import { useVoiceServices } from "@/components/organisms/voice/choose/services";
import { languageNamerIn } from "@/components/organisms/voice/presets/hearing-languages";

const FIX = "shrink-0 rounded text-label text-accent-text hover:underline";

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

export function BoxTroubleLine({ problem, onLeave, onRetry, onThisDevice }: { problem: DictationProblem; onLeave(): void; onRetry?: () => void; onThisDevice?: () => void }) {
  useLeavesOnceTheKeyIsAdded(problem, onLeave);
  const fix = problem.refusedModel ? "voice.call.changeModel" as const : problem.why === "nothing-set-up" || problem.why === "english-only" ? "call.trouble.openVoiceSettings" as const : problem.why === "no-key" ? "voice.key.add" as const : problem.why === "refused" ? "call.trouble.checkKey" as const : null;
  const unreachable = problem.why === "home-computer";
  const phoneSettings = problem.why === "mic-refused" && Boolean(phoneVoice()?.openSettings);
  return (
    <div role="alert" data-dictation-trouble={problem.why} onClick={(event) => { if ((event.target as Element).closest("[data-open-voice-settings]")) onLeave(); }}
      className="flex items-center justify-between gap-x-3 px-2 pb-[9px] text-label text-danger">
      <span dir="auto" className="min-w-0">{words(problem)}</span>
      {fix && <OpenVoiceSettings labelKey={fix} className={FIX} service={problem.refusedModel?.service ?? (problem.why === "no-key" || (problem.why === "refused" && phoneApp()) ? problem.service : undefined)} />}
      {phoneSettings && <button type="button" data-dictation-fix="settings" className={FIX} onClick={() => void phoneVoice()?.openSettings?.()}>{t("settings.voice.mic.openSettings")}</button>}
      {unreachable && (onRetry || onThisDevice) && (
        <span className="ms-auto flex gap-x-4">
          {onRetry && <button type="button" data-dictation-fix="retry" className={FIX} onClick={onRetry}>{t("common.tryAgain")}</button>}
          {onThisDevice && <button type="button" data-dictation-fix="this-device" className={FIX} onClick={onThisDevice}>{t("dictation.useThisPhone")}</button>}
        </span>
      )}
    </div>
  );
}
