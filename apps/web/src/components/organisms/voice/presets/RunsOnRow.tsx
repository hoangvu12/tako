import { useEffect, useId, useState } from "react";

import type { RunsOn, RunsOnPick } from "../../../../../../../packages/shared/own-voices";
import type { VoiceParts, WirePreset } from "../../../../../../../packages/shared/voice-presets";
import { Dropdown } from "@/components/molecules/Dropdown";
import { rowCls, rowEndCls, RowText } from "@/components/molecules/Row";
import { Cpu } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { pickWhatItRunsOn } from "@/state/server-data/voice";
import { secondLine, Warning } from "../choose/ModelRow";
import { modelOnThisComputer } from "./part-list";

type Choice = Extract<RunsOn, { choice: "open" }>;

const WHY_NO_CHOICE = { "no-usable-gpu": "voice.runsOn.noGpu", "model-has-no-gpu-version": "voice.runsOn.onlyCpu" } as const;
export const CPU_SPEAKS_INSTEAD = { "did-not-start": "voice.runsOn.gpuDidNotStart", "stopped-while-speaking": "voice.runsOn.gpuStopped" } as const;
const NOW_CPU_AFTER = { "did-not-start": "voice.runsOn.nowCpuNotStarted", "stopped-while-speaking": "voice.runsOn.nowCpuStopped" } as const;

function whatRunsNow({ picked, now, gpu, gpuFailed }: Choice): string {
  if (picked === "cpu") return t("voice.runsOn.gpuStaysFree");
  if (now === "gpu") return gpu ? t("voice.runsOn.nowGpuNamed", { gpu }) : t("voice.runsOn.nowGpu");
  return t(gpuFailed ? NOW_CPU_AFTER[gpuFailed] : "voice.runsOn.nowCpu");
}

const isAnotherModel = ({ parts }: WirePreset, id: string): boolean => !("live" in parts) && parts.speaks.model !== undefined && parts.speaks.model !== id;

export function RunsOnRow({ preset, offers }: { preset: WirePreset; offers: Pick<VoiceParts, "speaks"> | null | undefined }) {
  const titleId = useId();
  const [asked, setAsked] = useState<{ on: RunsOnPick; refusal?: string } | null>(null);
  const model = "live" in preset.parts ? undefined : modelOnThisComputer(offers?.speaks ?? [], preset.parts.speaks), runsOn = model?.onComputer?.runsOn;
  const asSavedNow = JSON.stringify([model?.id, runsOn]);
  useEffect(() => { setAsked(null); }, [asSavedNow]);
  if (!model || !runsOn || isAnotherModel(preset, model.id)) return null;
  const pick = (on: RunsOnPick) => {
    setAsked({ on });
    pickWhatItRunsOn(model.id, on).catch((cause) => setAsked({ on, refusal: friendlyError(cause) }));
  };
  const title = t("voice.runsOn.title", { model: model.name });
  const line = asked?.refusal ? <Warning>{asked.refusal}</Warning>
    : runsOn.choice === "none" ? secondLine(t(WHY_NO_CHOICE[runsOn.why]))
    : runsOn.picked === "gpu" && runsOn.gpuFailed ? <Warning>{t(CPU_SPEAKS_INSTEAD[runsOn.gpuFailed])}</Warning>
    : secondLine(whatRunsNow(runsOn));
  return (
    <div role="group" aria-labelledby={titleId} data-setting-row="" data-voice-runs-on={model.id} className={cn(rowCls, "min-h-[52px] gap-x-3")}>
      <span aria-hidden="true" className="flex size-[30px] shrink-0 items-center justify-center rounded-full bg-ink/[0.06] text-ink-secondary"><Cpu size={15} /></span>
      <RowText title={title} titleId={titleId} hint={line} />
      <span className={rowEndCls}>
        {runsOn.choice === "none" ? <span className="text-label text-ink-secondary">{t("voice.runsOn.cpu")}</span> : (
          <Dropdown label={title} data-voice-runs-on-pick="" value={asked && !asked.refusal ? asked.on : runsOn.picked} onValueChange={pick} options={[
            { value: "automatic", label: t("voice.runsOn.automatic"), hint: t("voice.runsOn.automaticHint") },
            { value: "gpu", label: t("voice.runsOn.gpu"), ...(runsOn.gpu ? { hint: runsOn.gpu } : {}) },
            { value: "cpu", label: t("voice.runsOn.cpu"), hint: t("voice.runsOn.cpuHint") },
          ]} />
        )}
      </span>
    </div>
  );
}
