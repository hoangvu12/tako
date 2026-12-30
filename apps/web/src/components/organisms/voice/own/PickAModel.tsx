import type { CopyingModelId, ModelForWork } from "../../../../../../../packages/shared/own-voices";
import type { OfferedModel } from "../../../../../../../packages/shared/voice-presets";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { Radio, RadioGroup } from "@/components/atoms/Radio";
import { downloadSize } from "../choose/services";
import { languageInASentence } from "../presets/hearing-languages";

const LINE = "text-pretty text-small text-ink-secondary drawer:text-body";

export function PickAModel({ models, offered, picked, onPick }: { models: readonly ModelForWork[]; offered: readonly OfferedModel[]; picked: CopyingModelId; onPick(id: CopyingModelId): void }) {
  return (
    <RadioGroup label={t("voice.own.pickModel")} value={picked} onValueChange={(id) => onPick(id as CopyingModelId)} className="flex flex-col gap-1">
      {models.map(({ id, name, missing, cannotCopyTheLanguage: unknown }) => {
        const offer = offered.find((one) => one.id === id);
        return (
          <label key={id} data-voice-own-model={id} className={cn("flex min-h-14 items-center gap-3 rounded-xl px-3 py-2", id === picked ? "bg-ink/10" : unknown ? "bg-ink/4 opacity-50" : "bg-ink/4 hover:bg-ink/7")}>
            <Radio value={id} disabled={unknown !== undefined} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-label font-medium text-ink drawer:text-lead">{name}</span>
              {unknown ? <span className={LINE}>{t("voice.own.notThisLanguage", { language: languageInASentence(activeLocale())(unknown) })}</span> : offer?.languages && <span className={LINE}>{t("voice.own.languages", { count: String(offer.languages.length) })}</span>}
              {offer?.onComputer?.notForCommercialUse && <span className={LINE}>{t("voice.models.notCommercial")}</span>}
              {offer?.onComputer?.slowWithoutGpu && <span className={LINE}>{t("voice.models.slowWithoutGpu")}</span>}
            </span>
            <span className="shrink-0 text-label tabular-nums text-ink-secondary drawer:text-body">{missing.bytes > 0 ? downloadSize(missing.bytes) : t("voice.local.downloaded")}</span>
          </label>
        );
      })}
    </RadioGroup>
  );
}
