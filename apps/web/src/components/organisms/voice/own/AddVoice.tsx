import { useEffect, useRef, useState } from "react";

import { isACopyingModel, type CopyingModelId, type OwnVoice, type OwnVoiceWork, type Recording } from "../../../../../../../packages/shared/own-voices";
import { activeLocale, t } from "@/lib/i18n";
import { useMainBot } from "@/lib/main-bot";
import { openVoiceService } from "@/lib/open-settings";
import { friendlyError } from "@/lib/plain-error";
import { useStore } from "@/state/store";
import { useOwnVoices, type Sound } from "@/state/server-data/own-voices";
import { useOfferedParts } from "@/state/server-data/voice";
import { Button } from "@/components/atoms/Button";
import { Checkbox } from "@/components/atoms/Checkbox";
import { ChoiceLabel } from "@/components/atoms/ChoiceLabel";
import { BESIDE_A_FIELD } from "@/components/atoms/field-look";
import { Progress } from "@/components/atoms/Progress";
import { SegmentedControl } from "@/components/atoms/SegmentedControl";
import { TextField } from "@/components/atoms/TextField";
import { Dialog } from "@/components/molecules/Dialog";
import { FormField } from "@/components/molecules/FormDialog";
import { Notice } from "@/components/molecules/Notice";
import { Problem } from "@/components/molecules/Problem";
import { opensAsDrawer } from "@/components/molecules/Window";
import { cn } from "@/lib/cn";
import { Warning } from "../choose/ModelRow";
import { stopSample } from "../choose/voice-sample";
import { useModelsOnThisComputer, type KeyedServiceId } from "../choose/services";
import { languageInASentence } from "../presets/hearing-languages";
import { useAct } from "./act";
import { useChoices } from "./choices";
import { DictationForRecording } from "./DictationForRecording";
import { HowItSounds, nextBestTake, PickATake, takeInUse, type NextTake, type Ready } from "./Finished";
import { LONGEST_NAME } from "./longest-name";
import { MiniPlayer } from "./MiniPlayer";
import { PickAModel } from "./PickAModel";
import { usePlayer } from "./player";
import { DEFAULT_MICROPHONE, isUnderWay, LEAST_SECONDS, useRecording } from "./recording";
import { Recorder, Sentence, useSentence } from "./ReadASentence";
import { verdictOn, whyFileRefused, WHY_FAILED } from "./refusals";
import { UploadAFile } from "./UploadAFile";
import { Wave } from "./Wave";
import { isUnderWayInTako, shareDone, whatItDoes } from "./what-it-does";

type Phase = OwnVoiceWork["state"]["phase"];
const NOT_AGREED_TO: readonly Phase[] = ["waiting-for-recording", "opening", "refused", "waiting-for-yes"];
const GOES_ON_WITHOUT_ITS_WINDOW: readonly Phase[] = ["downloading", "working", "asks-dictation", "failed"];

export type OwnStep = "another-take" | "the-text";
type At = "sound" | "name" | "model" | "done" | OwnStep;
type Source = "record" | "upload";

const isUnfinished = ({ askedBy, openedAgain, state }: OwnVoiceWork): boolean => askedBy === null && !openedAgain && !NOT_AGREED_TO.includes(state.phase);

function useModelToStartWith(): CopyingModelId {
  const inUse = useStore().state.config?.voice?.speaks?.list, spoken = activeLocale().split("-")[0]!;
  const speaks = (id: CopyingModelId) => models.some((model) => model.id === id && model.languages.includes(spoken));
  const models = useModelsOnThisComputer();
  return isACopyingModel(inUse) ? inUse : !speaks("pokka-mini") && speaks("pokka") ? "pokka" : "pokka-mini";
}

const sizeOfALabel = () => (opensAsDrawer() ? "card" : "window");

export interface BotToSpeak { name: string; threadId: string; use(voice: OwnVoice): void }

const takeFor = (step: OwnStep, work: Ready): NextTake => (step === "another-take" ? nextBestTake(work) : takeInUse(work));

export function AddVoice({ forBot, beginsAt, onClose }: { forBot?: BotToSpeak; beginsAt?: { step: OwnStep; work: Ready; saidInChat: string }; onClose(): void }) {
  const voices = useOwnVoices({ onBotsComputer: beginsAt !== undefined }), mainBot = useMainBot(), { dispatch } = useStore();
  const [id, setId] = useState<string | null>(beginsAt?.work.id ?? null);
  const work = voices.value?.works.find((one) => one.id === id) ?? beginsAt?.work;
  const [at, setAt] = useState<At>(beginsAt?.step ?? "sound");
  const [source, setSource] = useState<Source>("record");
  const [microphone, setMicrophone] = useState(DEFAULT_MICROPHONE);
  const [isSending, setSending] = useState(false), { isBusy, trouble, setTrouble, act } = useAct(), choices = useChoices();
  const [name, setName] = useState<string | null>(null);
  const [saysYes, setSaysYes] = useState(false), [wasAsked, setWasAsked] = useState(false), [keeps, setKeeps] = useState(true);
  const [take, setTake] = useState<NextTake | null>(beginsAt ? takeFor(beginsAt.step, beginsAt.work) : null);
  const player = usePlayer(), sentence = useSentence(), startWith = useModelToStartWith();
  const offeredToSpeak = useOfferedParts().value?.speaks ?? [];
  const sending = useRef<AbortController | null>(null);
  useEffect(() => {
    stopSample();
    return () => sending.current?.abort();
  }, []);

  const send = async (sound: Sound): Promise<boolean> => {
    sending.current?.abort();
    const mine = sending.current = new AbortController();
    setTrouble(null);
    choices.forget();
    setSaysYes(false);
    setWasAsked(false);
    setSending(true);
    try {
      setId(await voices.send(sound, work ? { work: work.id } : { model: startWith }, mine.signal));
      return true;
    } catch (cause) {
      if (!mine.signal.aborted) setTrouble(friendlyError(cause));
      return false;
    } finally {
      if (sending.current === mine) setSending(false);
    }
  };
  const recording = useRecording(microphone, ({ seconds, sound }) => {
    if (seconds < LEAST_SECONDS) return;
    void send({ name: t("voice.own.myVoice"), body: sound, read: { sentence: sentence.sentence, language: sentence.language } });
  });
  const [lookedForUnfinished, setLookedForUnfinished] = useState(beginsAt !== undefined);
  if (voices.value && !lookedForUnfinished) {
    setLookedForUnfinished(true);
    const unfinished = voices.value.works.find(isUnfinished);
    if (unfinished && !id && !isSending && recording.take.phase === "idle") {
      setId(unfinished.id);
      setName(unfinished.name);
      setAt("done");
    }
  }
  const show = (next: Source) => {
    player.stop();
    setTrouble(null);
    setAt("sound");
    if (isUnderWay(recording.take)) recording.clear();
    if (source === "upload" && isSending) sending.current?.abort();
    setSource(next);
  };
  const upload = async (chosen: File) => {
    recording.clear();
    if (await send({ name: chosen.name, body: chosen })) setAt("name");
  };
  const goTo = (next: At) => { player.stop(); setTrouble(null); setAt(next); };
  const end = () => {
    if (work) void voices.end(work.id).catch(() => undefined);
    onClose();
  };
  const leave = beginsAt ? onClose : end;
  const setUp = (service: KeyedServiceId) => { leave(); dispatch(openVoiceService(service)); };
  const close = () => (work && GOES_ON_WITHOUT_ITS_WINDOW.includes(work.state.phase) ? onClose() : leave());
  const cancel = <Button className="drawer:hidden" onClick={close}>{t("common.cancel")}</Button>;

  if (!work || at === "sound" || work.state.phase === "waiting-for-recording" || work.state.phase === "opening" || work.state.phase === "refused") {
    const now = recording.take, verdict = now.phase === "recorded" ? verdictOn(isSending ? undefined : work, now.seconds, isSending ? null : trouble) : null;
    const isOpening = isSending || work?.state.phase === "opening", waitsForYes = !isOpening && work?.state.phase === "waiting-for-yes";
    const canGoOn = waitsForYes && (source === "upload" ? !work.recording?.read : verdict?.is === "good" || verdict?.is === "noisy");
    return (
      <Dialog title={t("voice.own.add")} onClose={close} alwaysOnFooter={cancel} data-voice-own={source}
        footer={<Button look={verdict?.is === "noisy" ? "secondary" : "primary"} disabled={!canGoOn} onClick={() => goTo("name")}>{t("voice.own.next")}</Button>}>
        <div className="flex flex-col gap-4">
          <SegmentedControl label={t("voice.own.source")} width="equal" value={source} onValueChange={show}
            options={[{ value: "record", label: t("voice.own.record") }, { value: "upload", label: t("voice.own.upload") }]} />
          {source === "upload"
            ? <UploadAFile isOpening={isOpening} trouble={isOpening ? null : trouble ?? whyFileRefused(work)} onFile={(chosen) => void upload(chosen)} />
            : (
              <>
                <Sentence {...sentence} isFixed={isUnderWay(now)} />
                <Recorder recording={recording} microphone={microphone} onMicrophone={setMicrophone} verdict={verdict} player={player} onUploadInstead={() => { recording.clear(); show("upload"); }} />
              </>
            )}
        </div>
      </Dialog>
    );
  }

  const { recording: heard, models } = work, state = work.state, title = name ?? work.name;
  if (state.phase === "waiting-for-yes") {
    const { usual, unknown, ofPicked, mustPickAModel, dictation, cannotWriteDown, pickDictation, yes } = choices.toMake(work);
    const dictationRow = dictation && <DictationForRecording {...dictation} onPick={(pick) => void pickDictation(pick).catch((cause) => setTrouble(friendlyError(cause)))} onSetUp={setUp} />;
    const make = () => void act(() => voices.make(work.id, yes(title, keeps)), () => { setName(title.trim()); choices.forget(); goTo("done"); });
    if (at === "model") {
      return (
        <Dialog title={usual?.insteadOf === undefined && unknown ? t("voice.own.doesNotKnow", { model: usual!.name, language: languageInASentence(activeLocale())(unknown) }) : t("voice.own.pickModel")}
          description={usual?.insteadOf === undefined ? t("voice.own.callsFollow") : t("voice.own.pickModelHint", { model: usual.insteadOf })} onClose={close} data-voice-own="model"
          alwaysOnFooter={<Button onClick={() => goTo("name")}>{t("voice.own.back")}</Button>}
          footer={<Button look="primary" busy={isBusy} disabled={!ofPicked || cannotWriteDown} onClick={make}>{t(ofPicked && ofPicked.missing.bytes > 0 ? "voice.own.downloadAndMake" : "voice.own.make")}</Button>}>
          <div className="flex flex-col gap-3">
            <PickAModel models={models} offered={offeredToSpeak.flatMap((offer) => offer.models)} picked={ofPicked?.id ?? work.model} onPick={choices.pickModel} />
            {dictationRow}
            <Problem>{trouble}</Problem>
          </div>
        </Dialog>
      );
    }
    const goOn = () => {
      if (!saysYes) return setWasAsked(true);
      if (mustPickAModel) goTo("model"); else make();
    };
    const isMissingTheYes = wasAsked && !saysYes;
    return (
      <Dialog title={t("voice.own.name")} onClose={close} data-voice-own="name" alwaysOnFooter={<Button onClick={() => goTo("sound")}>{t("voice.own.back")}</Button>}
        footer={<Button look="primary" busy={isBusy} disabled={!title.trim() || (!mustPickAModel && cannotWriteDown)} onClick={goOn}>{t("voice.own.make")}</Button>}>
        <div className="flex flex-col gap-4">
          {heard && <MiniPlayer id="recording" name={heard.read ? t("voice.own.yourRecording") : heard.name} sound={{ url: voices.soundOf(work.id), levels: heard.bars, seconds: heard.seconds }} player={player} givesNameTheRoom={!heard.read} />}
          <FormField label={t("voice.presets.name")}><TextField value={title} onValueChange={setName} maxLength={LONGEST_NAME} /></FormField>
          {!mustPickAModel && dictationRow}
          <div className="flex flex-col gap-2.5">
            <div className="flex flex-col gap-1.5">
              <ChoiceLabel size={sizeOfALabel()} box={<Checkbox checked={saysYes} wrong={isMissingTheYes} onCheckedChange={setSaysYes} />}><span className="text-pretty">{t("voice.own.permission")}</span></ChoiceLabel>
              {isMissingTheYes && <span className="text-label drawer:text-body"><Warning>{t("voice.own.tickFirst")}</Warning></span>}
            </div>
            <ChoiceLabel size={sizeOfALabel()} box={<Checkbox checked={keeps} onCheckedChange={setKeeps} />}><span className="text-pretty">{t("voice.own.keep")}</span></ChoiceLabel>
          </div>
          <Problem>{trouble}</Problem>
        </div>
      </Dialog>
    );
  }

  const modelInUse = models.find(({ id: one }) => one === work.model), model = modelInUse?.name ?? "";
  if (state.phase === "asks-dictation") {
    const locale = activeLocale(), language = languageInASentence(locale)(state.language), { picked, offers, onlyLanguage } = choices.toGoOn(state);
    const only = onlyLanguage && languageInASentence(locale)(onlyLanguage);
    const sounds = { file: heard?.name ?? title, language };
    return (
      <Dialog title={t("voice.own.doesNotKnow", { model: state.now, language })} onClose={close} data-voice-own="asks-dictation"
        description={!picked ? t("voice.own.nobodyKnows", { language, models: new Intl.ListFormat(locale).format(models.filter(({ dictation }) => dictation.state === "not-needed").map((one) => one.name)) }) : only ? t("voice.own.soundsLikeOnly", { ...sounds, model: state.now, only }) : t("voice.own.soundsLike", sounds)}
        alwaysOnFooter={<Button onClick={end}>{t("common.cancel")}</Button>}
        footer={picked && <Button look="primary" busy={isBusy} onClick={() => void act(() => voices.goOnWith(work.id, picked))}>{t("voice.own.goOn")}</Button>}>
        {picked && <DictationForRecording picked={picked} offers={offers} knows={language} onPick={choices.pickDictation} onSetUp={setUp} />}
        <Problem>{trouble}</Problem>
      </Dialog>
    );
  }

  if (state.phase === "failed") {
    const isGone = state.why === "recording-gone", isRead = heard?.read ?? true;
    const again = () => { setSource(isRead ? "record" : "upload"); recording.clear(); goTo("sound"); };
    const { dictation, cannotWriteDown, goesOnWith } = choices.toTryAgain(work, state);
    const tryAgain = () => (goesOnWith ? voices.goOnWith(work.id, goesOnWith) : voices.makeAgain(work.id));
    const wasNamed = state.why === "model" ? t("voice.own.failedModel", { model }) : t(WHY_FAILED[state.why]);
    return (
      <Dialog title={t("voice.own.makingName", { name: title })} onClose={close} data-voice-own="failed"
        alwaysOnFooter={<Button look={isGone ? "primary" : "secondary"} onClick={again}>{t(isRead ? "voice.own.recordAgain" : "voice.own.chooseFile")}</Button>}
        footer={!isGone && <Button look="primary" busy={isBusy} disabled={cannotWriteDown} onClick={() => void act(tryAgain, choices.forget)}>{t("common.tryAgain")}</Button>}>
        <div className="flex flex-col gap-4">
          <Notice tone="danger" title={wasNamed}>{t(isGone ? "voice.own.failedGoneHint" : isRead ? "voice.own.recordingKept" : "voice.own.fileKept")}</Notice>
          {dictation && <DictationForRecording {...dictation} onPick={choices.pickDictation} onSetUp={setUp} />}
          <Problem>{trouble}</Problem>
        </div>
      </Dialog>
    );
  }

  if (isUnderWayInTako(state)) {
    const share = shareDone(state);
    return (
      <Dialog title={t("voice.own.makingName", { name: title })} onClose={close} footer={<Button onClick={end}>{t("common.cancel")}</Button>} data-voice-own="making">
        <div className="flex flex-col gap-3 pb-1">
          <Wave levels={heard ? heard.bars.slice(0, Math.ceil(heard.bars.length * share)) : []} across={heard?.bars.length} />
          <Progress value={share} max={1} label={t("voice.own.making")} />
          <span className={cn(BESIDE_A_FIELD, "text-pretty text-label text-ink-secondary drawer:text-body")}>{whatItDoes(state, modelInUse)}</span>
        </div>
      </Dialog>
    );
  }

  const ready = { ...work, recording: heard ?? NO_RECORDING, state } satisfies Ready;
  if (take && (at === "another-take" || at === "the-text")) {
    const needsWords = state.words !== null;
    return (
      <Dialog title={t(at === "another-take" ? "voice.own.anotherTake" : "voice.own.fixText")} onClose={close} data-voice-own={at} alwaysOnFooter={<Button onClick={() => goTo("done")}>{t("voice.own.back")}</Button>}
        footer={<Button look="primary" busy={isBusy} disabled={needsWords && !take.words?.trim()} onClick={() => void act(() => voices.makeAgain(work.id, { part: take.part, ...(needsWords ? { words: take.words!.trim() } : {}) }), () => goTo("done"))}>{t("voice.own.makeAgain")}</Button>}>
        <div className="flex flex-col gap-4">
          <PickATake work={ready} soundOf={voices.soundOf} take={take} wordsOf={(part) => voices.wordsOf(work.id, part)} onTake={(next) => { setTrouble(null); setTake(next); }} onTrouble={setTrouble} />
          <Problem>{trouble}</Problem>
        </div>
      </Dialog>
    );
  }
  const pickATake = (next: OwnStep) => { setTake(takeFor(next, ready)); goTo(next); };
  return (
    <Dialog title={t("voice.own.ready")} onClose={leave} data-voice-own="ready" alwaysOnFooter={<Button look={forBot ? "secondary" : "primary"} onClick={leave}>{t("common.done")}</Button>}
      footer={forBot && <Button look="primary" onClick={() => { forBot.use(state.voice); end(); }}>{t("voice.own.useFor", { bot: forBot.name })}</Button>}>
      <div className="flex flex-col gap-4 pb-1">
        <HowItSounds work={ready} soundOf={voices.soundOf} saidInChat={beginsAt?.saidInChat ?? forBot?.threadId ?? mainBot?.threadId} onAnotherTake={() => pickATake("another-take")} onFixText={() => pickATake("the-text")}
          onRecordAgain={() => { recording.clear(); setSource("record"); goTo("sound"); }} />
        <Problem>{trouble}</Problem>
      </div>
    </Dialog>
  );
}

const NO_RECORDING: Recording = { name: "", seconds: 1, bars: [], read: true, noisy: false };
