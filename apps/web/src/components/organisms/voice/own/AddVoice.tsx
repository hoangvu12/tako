import { useEffect, useRef, useState } from "react";

import { isACopyingModel, type CopyingModelId, type ModelForWork, type OwnVoice, type OwnVoiceWork, type Recording } from "../../../../../../../packages/shared/own-voices";
import type { Hears } from "../../../../../../../packages/shared/voice-presets";
import { activeLocale, t } from "@/lib/i18n";
import { useMainBot } from "@/lib/main-bot";
import { openVoiceService } from "@/lib/open-settings";
import { friendlyError } from "@/lib/plain-error";
import { useStore } from "@/state/store";
import { soundOfWork, useOwnVoices, type Sound } from "@/state/server-data/own-voices";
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
import { downloadedSoFar, useModelsOnThisComputer, useVoiceSettings, type KeyedServiceId } from "../choose/services";
import { languageInASentence } from "../presets/hearing-languages";
import { useVoicePresets } from "../presets/presets";
import { DictationForRecording, dictationFor, offersThatKnow, serviceToSetUp } from "./DictationForRecording";
import { HowItSounds, nextBestTake, PickATake, takeInUse, type NextTake, type Ready } from "./Finished";
import { LONGEST_NAME } from "./longest-name";
import { MiniPlayer } from "./MiniPlayer";
import { PickAModel } from "./PickAModel";
import { usePlayer } from "./player";
import { DEFAULT_MICROPHONE, isUnderWay, LEAST_SECONDS, useRecording } from "./recording";
import { Recorder, Sentence, useSentence, type Verdict } from "./ReadASentence";
import { UploadAFile } from "./UploadAFile";
import { Wave } from "./Wave";

type Phase = OwnVoiceWork["state"]["phase"];
const NOT_AGREED_TO: readonly Phase[] = ["waiting-for-recording", "opening", "refused", "waiting-for-yes"];
const GOES_ON_WITHOUT_ITS_WINDOW: readonly Phase[] = ["downloading", "working", "asks-dictation", "failed"];

type At = "sound" | "name" | "model" | "done" | "another-take" | "the-text";
type Source = "record" | "upload";

const isUnfinished = ({ askedBy, state }: OwnVoiceWork): boolean => askedBy === null && !NOT_AGREED_TO.includes(state.phase);

function useModelToStartWith(): CopyingModelId {
  const inUse = useStore().state.config?.voice?.speaks?.list, spoken = activeLocale().split("-")[0]!;
  const speaks = (id: CopyingModelId) => models.some((model) => model.id === id && model.languages.includes(spoken));
  const models = useModelsOnThisComputer();
  return isACopyingModel(inUse) ? inUse : !speaks("pokka-mini") && speaks("pokka") ? "pokka" : "pokka-mini";
}

function verdictOn(work: OwnVoiceWork | undefined, seconds: number, trouble: string | null): Verdict {
  if (seconds < LEAST_SECONDS) return { is: "short", seconds };
  if (trouble) return { is: "not-sent", why: trouble };
  if (work?.state.phase === "refused") return work.state.why === "too-little-speech" ? { is: "short", seconds: work.state.seconds } : { is: "nothing-heard" };
  if (work?.state.phase !== "waiting-for-yes" || !work.recording?.read) return null;
  return { is: work.recording.noisy ? "noisy" : "good" };
}

const WHY_REFUSED = { "cannot-open": "voice.own.cannotOpen", "no-sound": "voice.own.noSound", "too-long": "voice.own.tooLong" } as const;

function whyRefused(work: OwnVoiceWork | undefined, file: string): string | null {
  if (work?.state.phase !== "refused" || work.recording?.read) return null;
  const { state } = work;
  return state.why === "too-little-speech" ? t("voice.own.tooLittle", { file, seconds: String(Math.floor(state.seconds)), needs: String(state.needs) }) : t(WHY_REFUSED[state.why], { file });
}

const WHY_FAILED = { dictation: "voice.own.failedDictation", offline: "voice.own.failedOffline", "no-space": "voice.own.failedNoSpace", "recording-gone": "voice.own.failedGone" } as const;

const sizeOfALabel = () => (opensAsDrawer() ? "card" : "window");

export interface BotToSpeak { name: string; threadId: string; use(voice: OwnVoice): void }

export function AddVoice({ forBot, onClose }: { forBot?: BotToSpeak; onClose(): void }) {
  const voices = useOwnVoices(), mainBot = useMainBot(), { dispatch } = useStore();
  const [id, setId] = useState<string | null>(null);
  const work = voices.value?.works.find((one) => one.id === id);
  const [at, setAt] = useState<At>("sound");
  const [source, setSource] = useState<Source>("record");
  const [microphone, setMicrophone] = useState(DEFAULT_MICROPHONE);
  const [isSending, setSending] = useState(false), [isBusy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [file, setFile] = useState("");
  const [name, setName] = useState<string | null>(null);
  const [saysYes, setSaysYes] = useState(false), [wasAsked, setWasAsked] = useState(false), [keeps, setKeeps] = useState(true);
  const [pickedModel, setPickedModel] = useState<CopyingModelId | null>(null);
  const [pickedDictation, setPickedDictation] = useState<Hears | null>(null);
  const [take, setTake] = useState<NextTake | null>(null);
  const player = usePlayer(), sentence = useSentence(), startWith = useModelToStartWith();
  const { save } = useVoiceSettings(), presets = useVoicePresets(), hearing = useModelsOnThisComputer(), offeredToSpeak = useOfferedParts().value?.speaks ?? [];
  const sending = useRef<AbortController | null>(null);
  useEffect(() => {
    stopSample();
    return () => sending.current?.abort();
  }, []);

  const send = async (sound: Sound): Promise<boolean> => {
    sending.current?.abort();
    const mine = sending.current = new AbortController();
    setTrouble(null);
    setPickedModel(null);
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
  const [lookedForUnfinished, setLookedForUnfinished] = useState(false);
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
    setFile(chosen.name);
    if (await send({ name: chosen.name, body: chosen })) setAt("name");
  };
  const act = async (does: () => Promise<unknown>, then?: () => void) => {
    setTrouble(null);
    setBusy(true);
    try {
      await does();
      then?.();
    } catch (cause) {
      setTrouble(friendlyError(cause));
    } finally {
      setBusy(false);
    }
  };
  const goTo = (next: At) => { player.stop(); setTrouble(null); setAt(next); };
  const end = () => {
    if (work) void voices.end(work.id).catch(() => undefined);
    onClose();
  };
  const setUp = (service: KeyedServiceId) => { end(); dispatch(openVoiceService(service)); };
  const close = () => (work && GOES_ON_WITHOUT_ITS_WINDOW.includes(work.state.phase) ? onClose() : end());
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
            ? <UploadAFile isOpening={isOpening} trouble={isOpening ? null : trouble ?? whyRefused(work, file)} onFile={(chosen) => void upload(chosen)} />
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
    const usable = models.filter(({ cannotCopyTheLanguage }) => cannotCopyTheLanguage === undefined), usual = models.find(({ id: one }) => one === work.model), unknown = usual?.cannotCopyTheLanguage;
    const ofPicked: ModelForWork | undefined = usable.find(({ id: one }) => one === (pickedModel ?? work.model)) ?? usable.find(({ missing }) => missing.bytes === 0) ?? usable[0];
    const mustPickAModel = usual?.insteadOf !== undefined || unknown !== undefined;
    const needs = ofPicked?.dictation ?? { state: "not-needed" as const }, dictationOffers = presets?.dictation.offers ?? [];
    const dictation = pickedDictation ?? dictationFor(needs, presets?.dictation.now?.hears ?? null, dictationOffers);
    const asksForDictation = needs.state !== "not-needed" && (pickedDictation !== null || needs.state !== "here" || needs.bytesLeft > 0);
    const cannotWriteDown = asksForDictation && (dictation === null || serviceToSetUp(dictation, dictationOffers) !== null);
    const pickDictation = (pick: Hears) => {
      setPickedDictation(pick);
      if (needs.state === "none-picked") void save({ dictationHears: pick }).catch((cause) => setTrouble(friendlyError(cause)));
    };
    const dictationRow = asksForDictation && <DictationForRecording picked={dictation} offers={dictationOffers} onPick={pickDictation} onSetUp={setUp} />;
    const make = () => void act(() => voices.make(work.id, { name: title.trim(), model: ofPicked!.id, keepRecording: keeps, ...(asksForDictation && pickedDictation ? { dictation: pickedDictation } : {}) }), () => { setName(title.trim()); setPickedDictation(null); goTo("done"); });
    if (at === "model") {
      return (
        <Dialog title={usual?.insteadOf === undefined && unknown ? t("voice.own.doesNotKnow", { model: usual!.name, language: languageInASentence(activeLocale())(unknown) }) : t("voice.own.pickModel")}
          description={usual?.insteadOf === undefined ? t("voice.own.callsFollow") : t("voice.own.pickModelHint", { model: usual.insteadOf })} onClose={close} data-voice-own="model"
          alwaysOnFooter={<Button onClick={() => goTo("name")}>{t("voice.own.back")}</Button>}
          footer={<Button look="primary" busy={isBusy} disabled={!ofPicked || cannotWriteDown} onClick={make}>{t(ofPicked && ofPicked.missing.bytes > 0 ? "voice.own.downloadAndMake" : "voice.own.make")}</Button>}>
          <div className="flex flex-col gap-3">
            <PickAModel models={models} offered={offeredToSpeak.flatMap((offer) => offer.models)} picked={ofPicked?.id ?? work.model} onPick={setPickedModel} />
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
          {heard && <MiniPlayer id="recording" name={heard.read ? t("voice.own.yourRecording") : heard.name} sound={{ url: soundOfWork(work.id), levels: heard.bars, seconds: heard.seconds }} player={player} givesNameTheRoom={!heard.read} />}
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
    const locale = activeLocale(), language = languageInASentence(locale)(state.language), knownBy = hearing.filter((one) => one.name === state.now);
    const only = knownBy.length === 1 && knownBy[0]!.languages.length === 1 ? languageInASentence(locale)(knownBy[0]!.languages[0]!) : null;
    const usual = state.offers[0], picked = pickedDictation && state.offers.some(({ from, model }) => from === pickedDictation.from && (model === undefined || model === pickedDictation.model)) ? pickedDictation : usual ? { from: usual.from, ...(usual.model ? { model: usual.model } : {}) } : null;
    const offers = offersThatKnow(presets?.dictation.offers ?? [], state.offers);
    const sounds = { file: heard?.name ?? title, language };
    return (
      <Dialog title={t("voice.own.doesNotKnow", { model: state.now, language })} onClose={close} data-voice-own="asks-dictation"
        description={!picked ? t("voice.own.nobodyKnows", { language, models: new Intl.ListFormat(locale).format(models.filter(({ dictation }) => dictation.state === "not-needed").map((one) => one.name)) }) : only ? t("voice.own.soundsLikeOnly", { ...sounds, model: state.now, only }) : t("voice.own.soundsLike", sounds)}
        alwaysOnFooter={<Button onClick={end}>{t("common.cancel")}</Button>}
        footer={picked && <Button look="primary" busy={isBusy} onClick={() => void act(() => voices.goOnWith(work.id, picked))}>{t("voice.own.goOn")}</Button>}>
        {picked && <DictationForRecording picked={picked} offers={offers} knows={language} onPick={setPickedDictation} onSetUp={setUp} />}
        <Problem>{trouble}</Problem>
      </Dialog>
    );
  }

  if (state.phase === "failed") {
    const isGone = state.why === "recording-gone", isRead = heard?.read ?? true;
    const again = () => { setSource(isRead ? "record" : "upload"); recording.clear(); goTo("sound"); };
    const dictationOffers = presets?.dictation.offers ?? [], dictation = pickedDictation ?? dictationFor(modelInUse?.dictation, presets?.dictation.now?.hears ?? null, dictationOffers);
    const tryAgain = () => (state.why === "dictation" && pickedDictation ? voices.goOnWith(work.id, pickedDictation) : voices.makeAgain(work.id));
    const wasNamed = state.why === "model" ? t("voice.own.failedModel", { model }) : t(WHY_FAILED[state.why]);
    return (
      <Dialog title={t("voice.own.makingName", { name: title })} onClose={close} data-voice-own="failed"
        alwaysOnFooter={<Button look={isGone ? "primary" : "secondary"} onClick={again}>{t(isRead ? "voice.own.recordAgain" : "voice.own.chooseFile")}</Button>}
        footer={!isGone && <Button look="primary" busy={isBusy} disabled={state.why === "dictation" && serviceToSetUp(dictation, dictationOffers) !== null} onClick={() => void act(tryAgain, () => setPickedDictation(null))}>{t("common.tryAgain")}</Button>}>
        <div className="flex flex-col gap-4">
          <Notice tone="danger" title={wasNamed}>{t(isGone ? "voice.own.failedGoneHint" : isRead ? "voice.own.recordingKept" : "voice.own.fileKept")}</Notice>
          {state.why === "dictation" && <DictationForRecording picked={dictation} offers={offersThatKnow(dictationOffers, [...state.offers, ...dictationOffers.filter(({ hasKey }) => !hasKey)])} onPick={setPickedDictation} onSetUp={setUp} />}
          <Problem>{trouble}</Problem>
        </div>
      </Dialog>
    );
  }

  if (state.phase === "downloading" || state.phase === "working") {
    const share = state.phase === "downloading" ? state.received / (state.bytes || 1) : state.done;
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
          <PickATake work={ready} take={take} wordsOf={(part) => voices.wordsOf(work.id, part)} onTake={(next) => { setTrouble(null); setTake(next); }} onTrouble={setTrouble} />
          <Problem>{trouble}</Problem>
        </div>
      </Dialog>
    );
  }
  const pickATake = (next: "another-take" | "the-text") => { setTake(next === "another-take" ? nextBestTake(ready) : takeInUse(ready)); goTo(next); };
  return (
    <Dialog title={t("voice.own.ready")} onClose={end} data-voice-own="ready" alwaysOnFooter={<Button look={forBot ? "secondary" : "primary"} onClick={end}>{t("common.done")}</Button>}
      footer={forBot && <Button look="primary" onClick={() => { forBot.use(state.voice); end(); }}>{t("voice.own.useFor", { bot: forBot.name })}</Button>}>
      <div className="flex flex-col gap-4 pb-1">
        <HowItSounds work={ready} saidInChat={forBot?.threadId ?? mainBot?.threadId} onAnotherTake={() => pickATake("another-take")} onFixText={() => pickATake("the-text")}
          onRecordAgain={() => { recording.clear(); setSource("record"); goTo("sound"); }} />
        <Problem>{trouble}</Problem>
      </div>
    </Dialog>
  );
}

const NO_RECORDING: Recording = { name: "", seconds: 1, bars: [], read: true, noisy: false };

function whatItDoes(state: Extract<OwnVoiceWork["state"], { phase: "downloading" | "working" }>, model: ModelForWork | undefined): string {
  if (state.phase === "downloading") return t("voice.own.downloading", { progress: downloadedSoFar(state.received, state.bytes) });
  if (state.step === "finding-the-best-part") return t("voice.own.findingPart");
  if (state.step === "comparing") return t("voice.own.comparing");
  if (state.step === "making") return t("voice.own.copying", { model: model?.name ?? "" });
  const writes = model?.dictation;
  return writes && "name" in writes ? t("voice.own.writingDown", { model: writes.name }) : t("voice.own.writingWords");
}
