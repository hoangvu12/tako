import { t } from "@/lib/i18n";
import { openSettings } from "@/lib/open-settings";
import { useStore } from "@/state/store";
import { dismissVoiceGpuFailed, useVoiceGpuFailed } from "@/state/voice-gpu";
import { Toast } from "@/components/molecules/Toasts";
import { CPU_SPEAKS_INSTEAD } from "./RunsOnRow";

export function GpuFailedToast({ leadsToSettings = false }: { leadsToSettings?: boolean }) {
  const { dispatch } = useStore(), failed = useVoiceGpuFailed();
  if (!failed) return null;
  const open = () => { dismissVoiceGpuFailed(); dispatch(openSettings("voice")); };
  return <Toast kind={`voice-gpu-failed:${failed.model}`} tone="error" text={t(CPU_SPEAKS_INSTEAD[failed.how])} action={leadsToSettings ? { label: t("voice.runsOn.openSettings"), onPress: open } : undefined} onGone={dismissVoiceGpuFailed} />;
}
