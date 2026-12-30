import { useState } from "react";

import { isACopyingModel } from "../../../../../../../packages/shared/own-voices";
import { VOICE_LICENCES, type VoiceLicence } from "../../../../../../../packages/shared/voice-licences";
import type { WirePreset } from "../../../../../../../packages/shared/voice-presets";
import { AudioLines, ChevronRight, HardDrive, Mic } from "@/icons";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { Button } from "@/components/atoms/Button";
import { Pressable } from "@/components/atoms/Pressable";
import { NoteRow, rowArrowCls, rowCls, RowText } from "@/components/molecules/Row";
import { useSubPage } from "@/components/molecules/sub-page";
import { Warning } from "@/components/organisms/voice/choose/ModelRow";
import { PageHead, QUIET_NOTE } from "@/components/organisms/voice/choose/ServiceGroups";
import { downloadSize, removeLocalVoice, removeModel, useLocalVoice, useModelsOnThisComputer, useVoiceSettings, type ModelOnThisComputer } from "@/components/organisms/voice/choose/services";
import { WindowPresence } from "@/components/molecules/Window";
import { ModelLicense } from "./ModelLicense";
import { languagesIn } from "./hearing-languages";
import { rememberItWasRemoved } from "./part-list";
import { Card } from "@/components/molecules/RowGroup";
import { useVoicePresets } from "./presets";

export const VOICE_FILES = "voice-files";

const TILE = "flex size-[30px] shrink-0 items-center justify-center rounded-lg bg-ink/[0.06] text-ink-secondary";

const WHAT_IT_DOES = { hear: "voice.files.hears", speak: "voice.files.speaks", copy: "voice.files.copies" } as const;

const bytesHere = ({ bytes, bytesLeft }: ModelOnThisComputer): number => bytes - bytesLeft;
const isOneOfSeveralFiles = ({ id, pickedAs }: ModelOnThisComputer): boolean => id !== pickedAs;
const takesUpSpace = (model: ModelOnThisComputer): boolean => bytesHere(model) > 0 && model.state.phase !== "downloading";

function useVoiceFiles(): { models: readonly ModelOnThisComputer[]; program: number; total: number } {
  const models = useModelsOnThisComputer().filter(takesUpSpace), program = useLocalVoice()?.program.bytes ?? 0;
  return { models, program, total: models.reduce((sum, model) => sum + bytesHere(model), program) };
}

export function VoiceFilesOnThisComputer() {
  const { open } = useSubPage();
  const { models, total } = useVoiceFiles();
  const count = models.length === 0 ? t("voice.files.none") : models.length === 1 ? t("voice.files.countOne", { size: downloadSize(total) }) : t("voice.files.count", { count: String(models.length), size: downloadSize(total) });
  return (
    <Card label={t("voice.local.name")} data-settings-block="voice-files-open">
      <Pressable look="row" data-voice-files-open="" onClick={() => open(VOICE_FILES, t("settings.voice.title"))} className={cn(rowCls, "gap-x-3")}>
        <span className={TILE}><HardDrive size={15} aria-hidden="true" /></span>
        <RowText title={t("voice.settings.local.files")} hint={count} />
        <ChevronRight size={14} aria-hidden="true" className={cn(rowArrowCls, "rtl:-scale-x-100")} />
      </Pressable>
    </Card>
  );
}

const speaksOrHearsWith = (preset: WirePreset | undefined, { part, name }: ModelOnThisComputer): boolean => {
  if (!preset || "live" in preset.parts) return false;
  const its = part === "hear" ? "hears" : "speaks";
  return preset.parts[its].from === "local" && preset.models[its] === name;
};

const baseOf = (language: string): string => language.toLowerCase().split("-")[0]!;
const holdsLanguage = ({ languages }: ModelOnThisComputer, language: string): boolean => language === "auto" || languages.some((code) => baseOf(code) === baseOf(language));

function useWhatUsesIt(): (model: ModelOnThisComputer) => string | null {
  const { voice } = useVoiceSettings();
  const presets = useVoicePresets();
  const forCalls = presets ? [...presets.builtIn, ...presets.own].find(({ id }) => id === presets.inUse) : undefined, forDictation = presets?.dictation.now;
  return (model) => {
    const holdsWhatIsSpoken = !isOneOfSeveralFiles(model) || holdsLanguage(model, voice?.language ?? "auto");
    const calls = speaksOrHearsWith(forCalls, model) && holdsWhatIsSpoken, dictation = forDictation?.hears.from === "local" && model.part === "hear" && forDictation.name === model.name && holdsWhatIsSpoken;
    return calls && dictation ? t("voice.files.usedByBoth") : calls ? t("voice.files.usedByCalls") : dictation ? t("voice.files.usedByDictation") : null;
  };
}

export function VoiceFilesPage() {
  const { models, program, total } = useVoiceFiles();
  const usedBy = useWhatUsesIt();
  const [license, setLicense] = useState<{ model: string; license: VoiceLicence } | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const remove = async (theFiles: () => Promise<void>) => {
    setRefusal(null);
    try {
      await theFiles();
    } catch (cause) {
      setRefusal(friendlyError(cause));
    }
  };
  return (
    <>
      <PageHead id={VOICE_FILES} mark={<span className="flex size-10 shrink-0 items-center justify-center rounded-field bg-ink/[0.06] text-ink-secondary"><HardDrive size={20} aria-hidden="true" /></span>}
        title={t("voice.settings.local.files")} line={t("voice.files.line")} />
      <Card label={t("voice.local.downloaded")} data-settings-block="voice-files" footnote={refusal ? <Warning>{refusal}</Warning> : total > 0 ? t("voice.files.note") : undefined}
        action={<span className={cn("flex min-h-[18px] shrink-0 items-center tabular-nums", QUIET_NOTE)}>{total > 0 && <span data-voice-files-total="">{t("voice.files.total", { size: downloadSize(total) })}</span>}</span>}>
        {models.map((model) => {
          const size = downloadSize(bytesHere(model)), part = t(WHAT_IT_DOES[model.part], { size }), use = usedBy(model), itsLicense = isACopyingModel(model.id) ? VOICE_LICENCES[model.id] : null;
          return (
            <div key={model.id} data-voice-file={model.id} className={cn(rowCls, "gap-x-3")}>
              <span className={TILE}>{model.part === "hear" ? <Mic size={15} aria-hidden="true" /> : <AudioLines size={15} aria-hidden="true" />}</span>
              <RowText title={isOneOfSeveralFiles(model) ? t("voice.files.modelLanguage", { model: model.name, language: languagesIn(model, activeLocale()) }) : model.name}
                hint={use ? t("voice.files.partAndUse", { part, use }) : part} />
              {itsLicense && <Button size="row" look="quiet" data-voice-file-license="" onClick={() => setLicense({ model: model.name, license: itsLicense })}>{t("voice.files.license")}</Button>}
              <Button size="row" data-voice-file-remove="" onClick={() => void remove(async () => { await removeModel(model.id); rememberItWasRemoved(model.id); })}>{t("voice.local.remove")}</Button>
            </div>
          );
        })}
        {program > 0 && (
          <div data-voice-file="program" className={cn(rowCls, "gap-x-3")}>
            <span className={TILE}><HardDrive size={15} aria-hidden="true" /></span>
            <RowText title={t("voice.files.shared")} hint={models.length > 0 ? t("voice.files.programNeeded", { size: downloadSize(program) }) : downloadSize(program)} />
            {models.length === 0 && <Button size="row" data-voice-file-remove="" onClick={() => void remove(removeLocalVoice)}>{t("voice.local.remove")}</Button>}
          </div>
        )}
        {total === 0 && <NoteRow>{t("voice.files.none")}</NoteRow>}
      </Card>
      <WindowPresence>{license && <ModelLicense key={license.model} {...license} onClose={() => setLicense(null)} />}</WindowPresence>
    </>
  );
}
