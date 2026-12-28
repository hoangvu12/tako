import { useState } from "react";

import type { WirePreset } from "../../../../../../../packages/shared/voice-presets";
import { AudioLines, ChevronRight, HardDrive, Mic } from "@/icons";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { Pressable } from "@/components/atoms/Pressable";
import { rowCls, RowText, useSubPage } from "@/components/molecules/ListRows";
import { SettingsGroup, SettingsRows } from "@/components/molecules/SettingsPrimitives";
import { Warning } from "@/components/organisms/voice/choose/ModelRow";
import { PageHead, QUIET_NOTE } from "@/components/organisms/voice/choose/ServiceGroups";
import { downloadSize, removeLocalVoice, removeModel, useLocalVoice, useModelsOnThisComputer, useVoiceSettings, type ModelOnThisComputer } from "@/components/organisms/voice/choose/services";
import { languagesIn } from "./hearing-languages";
import { rememberItWasRemoved } from "./part-list";
import { useVoicePresets } from "./presets";

export const VOICE_FILES = "voice-files";

const TILE = "flex size-[30px] shrink-0 items-center justify-center rounded-lg bg-ink/[0.06] text-ink-secondary";
const OPENS_PAGE = cn(rowCls, "w-full cursor-pointer gap-x-3 text-start outline-none hover:bg-ink/[0.035] active:bg-ink/[0.05] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus");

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
    <SettingsGroup label={t("voice.local.name")} block="voice-files-open">
      <SettingsRows>
        <Pressable data-voice-files-open="" onClick={() => open(VOICE_FILES, t("settings.voice.title"))} className={OPENS_PAGE}>
          <span className={TILE}><HardDrive size={15} aria-hidden="true" /></span>
          <RowText title={t("voice.settings.local.files")} hint={count} />
          <ChevronRight size={14} aria-hidden="true" className="-me-0.5 shrink-0 text-ink-tertiary rtl:-scale-x-100" />
        </Pressable>
      </SettingsRows>
    </SettingsGroup>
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
      <PageHead id={VOICE_FILES} mark={<span className="flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-ink/[0.06] text-ink-secondary"><HardDrive size={20} aria-hidden="true" /></span>}
        title={t("voice.settings.local.files")} line={t("voice.files.line")} />
      <SettingsGroup label={t("voice.local.downloaded")} block="voice-files" footnote={refusal ? <Warning>{refusal}</Warning> : total > 0 ? t("voice.files.note") : undefined}
        actions={<span className={cn("flex min-h-[18px] shrink-0 items-center tabular-nums", QUIET_NOTE)}>{total > 0 && <span data-voice-files-total="">{t("voice.files.total", { size: downloadSize(total) })}</span>}</span>}>
        <SettingsRows>
          {models.map((model) => {
            const size = downloadSize(bytesHere(model)), part = t(model.part === "hear" ? "voice.files.hears" : "voice.files.speaks", { size }), use = usedBy(model);
            return (
              <div key={model.id} data-voice-file={model.id} className={cn(rowCls, "gap-x-3")}>
                <span className={TILE}>{model.part === "hear" ? <Mic size={15} aria-hidden="true" /> : <AudioLines size={15} aria-hidden="true" />}</span>
                <RowText title={isOneOfSeveralFiles(model) ? t("voice.files.modelLanguage", { model: model.name, language: languagesIn(model, activeLocale()) }) : model.name}
                  hint={use ? t("voice.files.partAndUse", { part, use }) : part} />
                <button type="button" data-voice-file-remove="" className="ui-button ui-button-pill shrink-0" onClick={() => void remove(async () => { await removeModel(model.id); rememberItWasRemoved(model.id); })}>{t("voice.local.remove")}</button>
              </div>
            );
          })}
          {program > 0 && (
            <div data-voice-file="program" className={cn(rowCls, "gap-x-3")}>
              <span className={TILE}><HardDrive size={15} aria-hidden="true" /></span>
              <RowText title={t("voice.files.program")} hint={models.length > 0 ? t("voice.files.programNeeded", { size: downloadSize(program) }) : downloadSize(program)} />
              {models.length === 0 && <button type="button" data-voice-file-remove="" className="ui-button ui-button-pill shrink-0" onClick={() => void remove(removeLocalVoice)}>{t("voice.local.remove")}</button>}
            </div>
          )}
          {total === 0 && <p className={cn(rowCls, "m-0", QUIET_NOTE)}>{t("voice.files.none")}</p>}
        </SettingsRows>
      </SettingsGroup>
    </>
  );
}
