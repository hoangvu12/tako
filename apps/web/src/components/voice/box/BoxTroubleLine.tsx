import type { DictationProblem } from "@/lib/dictation/use-dictation";
import { t } from "@/lib/i18n";
import { OpenVoiceSettings } from "../../OpenVoiceSettings";

function words({ why, service = t("call.trouble.theService") }: DictationProblem): string {
  switch (why) {
    case "nothing-set-up": return t("dictation.needsVoice");
    case "mic-refused": return t("call.trouble.micRefused");
    case "mic-missing": return t("composer.voice.micMissing");
    case "refused": return t("voice.key.refused", { service });
    case "allowance": return t("call.trouble.allowance", { service });
    case "network": return t("voice.key.unreachable", { service });
    case "service": return t("composer.voice.serviceFailed", { service });
  }
}

export function BoxTroubleLine({ problem, onLeave }: { problem: DictationProblem; onLeave(): void }) {
  const fix = problem.why === "nothing-set-up" ? "call.trouble.openVoiceSettings" as const : problem.why === "refused" ? "call.trouble.checkKey" as const : null;
  return (
    <div role="alert" data-dictation-trouble={problem.why} onClickCapture={(event) => { if ((event.target as Element).closest("[data-open-voice-settings]")) onLeave(); }}
      className="flex items-center justify-between gap-3 px-2 pb-[9px] text-[13px] leading-[18px] text-danger">
      <span dir="auto" className="min-w-0">{words(problem)}</span>
      {fix && <OpenVoiceSettings labelKey={fix} className="shrink-0 rounded text-[13px] leading-[18px] text-accent-text hover:underline" />}
    </div>
  );
}
