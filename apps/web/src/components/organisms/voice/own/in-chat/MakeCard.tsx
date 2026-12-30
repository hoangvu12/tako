import type { ModelForWork, OwnVoiceWork, Recording } from "../../../../../../../../packages/shared/own-voices";
import type { OfferedModel } from "../../../../../../../../packages/shared/voice-presets";
import type { CopyingModelId } from "../../../../../../../../packages/shared/own-voices";
import { RotateCcw } from "@/icons";
import { activeLocale, t } from "@/lib/i18n";
import type { SoundOf, Yes } from "@/state/server-data/own-voices";
import { useOfferedParts } from "@/state/server-data/voice";
import { Button } from "@/components/atoms/Button";
import { Checkbox } from "@/components/atoms/Checkbox";
import { ChoiceLabel } from "@/components/atoms/ChoiceLabel";
import { TextField } from "@/components/atoms/TextField";
import { Dropdown } from "@/components/molecules/Dropdown";
import { FormField } from "@/components/molecules/FormDialog";
import { Problem } from "@/components/molecules/Problem";
import { AskCard } from "@/components/organisms/message-cards/AskCard";
import { Warning } from "../../choose/ModelRow";
import { downloadSize, type KeyedServiceId } from "../../choose/services";
import type { useAct } from "../act";
import type { useChoices } from "../choices";
import { DictationForRecording } from "../DictationForRecording";
import { LONGEST_NAME } from "../longest-name";
import { MiniPlayer } from "../MiniPlayer";
import { NeedRow } from "../NeedRow";
import { usePlayer } from "../player";

const bytesWithoutDictation = ({ missing }: ModelForWork): number => missing.bytes - (missing.parts.find(({ what }) => what === "dictation")?.bytes ?? 0);

function hintFor(picked: ModelForWork): string {
  const { insteadOf } = picked, bytes = bytesWithoutDictation(picked), size = bytes > 0 ? downloadSize(bytes) : null;
  if (insteadOf) return size ? t("voice.own.insteadOfDownload", { model: insteadOf, size }) : t("voice.own.insteadOf", { model: insteadOf });
  return size ? t("voice.own.downloadsFirst", { size }) : t("voice.own.callsFollow");
}

function lineOf(model: ModelForWork, offer: OfferedModel | undefined): string {
  const bytes = bytesWithoutDictation(model), { notForCommercialUse, slowWithoutGpu } = offer?.onComputer ?? {};
  const facts = [offer?.languages && t("voice.own.languages", { count: String(offer.languages.length) }), bytes > 0 && downloadSize(bytes)].filter((one) => typeof one === "string");
  return [new Intl.ListFormat(activeLocale(), { type: "unit" }).format(facts), notForCommercialUse && t("voice.models.notCommercial"), slowWithoutGpu && t("voice.models.slowWithoutGpu")].filter(Boolean).join("\n");
}

function VoiceModel({ usable, picked, onPick }: { usable: readonly ModelForWork[]; picked: ModelForWork; onPick(id: CopyingModelId): void }) {
  const offered = useOfferedParts().value?.speaks.flatMap(({ models }) => models) ?? [], title = t("voice.own.voiceModel");
  return (
    <NeedRow title={title} hint={hintFor(picked)} isInChat data-voice-own-model={picked.id}>
      <Dropdown label={title} value={picked.id} onValueChange={onPick} options={usable.map((model) => ({ value: model.id, label: model.name, hint: lineOf(model, offered.find(({ id }) => id === model.id)) }))} />
    </NeedRow>
  );
}

export function MakeCard({ work, soundOf, recording, name, onName, keeps, onKeeps, choices, act: { isBusy, trouble, act }, onMake, onRecordAgain, onSetUp }: {
  work: OwnVoiceWork;
  soundOf: SoundOf;
  recording: Recording;
  name: string;
  onName(name: string): void;
  keeps: boolean;
  onKeeps(keeps: boolean): void;
  choices: ReturnType<typeof useChoices>;
  act: ReturnType<typeof useAct>;
  onMake(yes: Yes): Promise<unknown>;
  onRecordAgain(): void;
  onSetUp(service: KeyedServiceId): void;
}) {
  const player = usePlayer(), { usable, ofPicked, mustPickAModel, dictation, cannotWriteDown, pickDictation, yes } = choices.toMake(work);
  const isForAnother = work.forBot && work.forBot.botId !== work.askedBy?.botId, asksForAModel = ofPicked && (mustPickAModel || bytesWithoutDictation(ofPicked) > 0);
  const title = isForAnother ? t("voice.own.makeOneFor", { bot: work.forBot!.name }) : t("voice.own.makeOne");
  return (
    <AskCard ariaLabel={title} title={title}
      footer={
        <>
          {recording.read && <span className="-ms-4 me-auto"><Button size="card" look="quiet" icon={<RotateCcw />} disabled={isBusy} onClick={() => { player.stop(); onRecordAgain(); }}>{t("voice.own.recordAgain")}</Button></span>}
          <Button look="primary" size="card" busy={isBusy} disabled={!name.trim() || !ofPicked || cannotWriteDown} onClick={() => { player.stop(); void act(() => onMake(yes(name, keeps))); }}>
            {t(ofPicked && ofPicked.missing.bytes > 0 ? "voice.own.downloadAndMakeIt" : "voice.own.make")}
          </Button>
        </>
      }>
      <div className="flex flex-col gap-4">
        <MiniPlayer id="recording" name={recording.read ? t("voice.own.yourRecording") : recording.name} sound={{ url: soundOf(work.id), levels: recording.bars, seconds: recording.seconds }} player={player} givesNameTheRoom={!recording.read} isInChat />
        {recording.read && recording.noisy && <span className="text-label"><Warning>{t("voice.own.noisy")}</Warning></span>}
        <FormField label={t("voice.presets.name")}><TextField size="card" value={name} onValueChange={onName} maxLength={LONGEST_NAME} /></FormField>
        {(asksForAModel || dictation) && (
          <div className="flex flex-col gap-1.5">
            {asksForAModel && <VoiceModel usable={usable} picked={ofPicked} onPick={choices.pickModel} />}
            {dictation && <DictationForRecording {...dictation} isInChat onPick={(pick) => void act(() => pickDictation(pick))} onSetUp={onSetUp} />}
          </div>
        )}
        <div className="flex flex-col gap-2.5 touch:-mt-2 touch:gap-0">
          <ChoiceLabel size="card" box={<Checkbox checked={keeps} onCheckedChange={onKeeps} />}><span className="text-pretty">{t("voice.own.keep")}</span></ChoiceLabel>
          <p className="m-0 text-pretty text-body text-ink-secondary">{t("voice.own.makeOnlyIf")}</p>
        </div>
        <Problem>{trouble}</Problem>
      </div>
    </AskCard>
  );
}
