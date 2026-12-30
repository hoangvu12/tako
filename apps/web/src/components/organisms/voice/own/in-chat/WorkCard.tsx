import { useState } from "react";

import type { OwnVoiceCard, OwnVoiceWork, WorkState } from "../../../../../../../../packages/shared/own-voices";
import { activeLocale, t } from "@/lib/i18n";
import { openVoiceService } from "@/lib/open-settings";
import { useOwnVoices, type Sound } from "@/state/server-data/own-voices";
import { useStore } from "@/state/store";
import { Button } from "@/components/atoms/Button";
import { Progress } from "@/components/atoms/Progress";
import { Problem } from "@/components/molecules/Problem";
import { AskCard } from "@/components/organisms/message-cards/AskCard";
import type { KeyedServiceId } from "../../choose/services";
import { languageInASentence } from "../../presets/hearing-languages";
import { useAct } from "../act";
import { useChoices } from "../choices";
import { DictationForRecording } from "../DictationForRecording";
import { DEFAULT_MICROPHONE, isUnderWay, LEAST_SECONDS, useRecording } from "../recording";
import { useSentence } from "../ReadASentence";
import { verdictOn, verdictWords, whyFileRefused } from "../refusals";
import { isUnderWayInTako, shareDone, whatItDoesInShort } from "../what-it-does";
import { MakeCard } from "./MakeCard";
import { ReadCard } from "./ReadCard";
import { EndedRow, FailedRow, MadeRow, VoiceRow } from "./VoiceRow";

const WAITS_FOR_A_RECORDING: readonly WorkState["phase"][] = ["waiting-for-recording", "opening", "refused"];

export function WorkCard({ card }: { card: Extract<OwnVoiceCard, { show: "work" }> }) {
  const { value, isNewest, failed, askAgain } = useOwnVoices({ onBotsComputer: true }), work = value?.works.find(({ id }) => id === card.work);
  if (work) return <OpenWork key={work.id} work={work} />;
  if (card.ended) return <EndedRow ended={card.ended} />;
  const isGone = value !== null && isNewest;
  return <VoiceRow name={t("voice.own.myVoice")} summary={isGone ? t("voice.own.failedGone") : failed ? t("voice.listFailed") : ""} summaryWraps tone={isGone ? "expired" : "done"}
    action={failed && <span className="pe-1"><Button size="row" onClick={() => void askAgain()}>{t("common.tryAgain")}</Button></span>} />;
}

function whyRefused(work: OwnVoiceWork): string | null {
  const verdict = work.state.phase === "refused" && work.recording?.read ? verdictOn(work, LEAST_SECONDS, null) : null;
  return verdict ? verdictWords(verdict) : whyFileRefused(work);
}

function Reading({ work, onSending, onSent, onBack }: { work: OwnVoiceWork; onSending(): void; onSent(): void; onBack?: () => void }) {
  const voices = useOwnVoices({ onBotsComputer: true }), { isBusy, trouble, act } = useAct(), { state } = work;
  const sentence = useSentence(state.phase === "waiting-for-recording" ? state : undefined);
  const send = (sound: Sound) => { onSending(); void act(() => voices.send(sound, { work: work.id }), onSent); };
  const recording = useRecording(DEFAULT_MICROPHONE, ({ seconds, sound }) => {
    if (seconds >= LEAST_SECONDS) send({ name: t("voice.own.myVoice"), body: sound, read: { sentence: sentence.sentence, language: sentence.language } });
  });
  const { take } = recording, isOpening = isBusy || state.phase === "opening";
  const tooShort = take.phase === "recorded" && take.seconds < LEAST_SECONDS ? verdictWords({ is: "short", seconds: take.seconds }) : null;
  return <ReadCard sentence={sentence} recording={recording} isSending={isOpening} warning={isOpening || isUnderWay(take) ? null : trouble ?? tooShort ?? whyRefused(work)} onBack={onBack}
    onFile={(file) => { recording.clear(); send({ name: file.name, body: file }); }} />;
}

function OpenWork({ work }: { work: OwnVoiceWork }) {
  const voices = useOwnVoices({ onBotsComputer: true }), choices = useChoices(), acting = useAct(), { dispatch } = useStore(), { state } = work;
  const [name, setName] = useState<string | null>(null), [keeps, setKeeps] = useState(true);
  const [readsAgain, setReadsAgain] = useState(false);
  if (readsAgain && state.phase !== "waiting-for-yes") setReadsAgain(false);
  const setUp = (service: KeyedServiceId) => dispatch(openVoiceService(service)), title = name ?? work.name;
  const cancel = <Button size="row" look="quiet" onClick={() => void acting.act(() => voices.end(work.id))}>{t("common.cancel")}</Button>;

  if (readsAgain || WAITS_FOR_A_RECORDING.includes(state.phase)) {
    return <Reading work={work} onSending={choices.forget} onSent={() => setReadsAgain(false)} onBack={readsAgain ? () => setReadsAgain(false) : undefined} />;
  }
  if (state.phase === "waiting-for-yes") {
    return <MakeCard work={work} soundOf={voices.soundOf} recording={work.recording!} name={title} onName={setName} keeps={keeps} onKeeps={setKeeps} choices={choices} act={acting}
      onMake={(yes) => voices.make(work.id, yes).then(choices.forget)} onRecordAgain={() => setReadsAgain(true)} onSetUp={setUp} />;
  }
  if (state.phase === "asks-dictation") {
    const locale = activeLocale(), inWords = languageInASentence(locale), language = inWords(state.language), { picked, offers, onlyLanguage } = choices.toGoOn(state);
    const sounds = { file: work.recording?.name ?? title, language }, withoutWords = work.models.filter(({ dictation }) => dictation.state === "not-needed").map((one) => one.name);
    const asks = t("voice.own.doesNotKnow", { model: state.now, language });
    return (
      <AskCard ariaLabel={asks} title={asks}
        explanation={!picked ? t("voice.own.nobodyKnows", { language, models: new Intl.ListFormat(locale).format(withoutWords) }) : onlyLanguage ? t("voice.own.soundsLikeOnly", { ...sounds, model: state.now, only: inWords(onlyLanguage) }) : t("voice.own.soundsLike", sounds)}
        footer={
          <>
            <Button size="card" onClick={() => void acting.act(() => voices.end(work.id))}>{t("common.cancel")}</Button>
            {picked && <Button look="primary" size="card" busy={acting.isBusy} onClick={() => void acting.act(() => voices.goOnWith(work.id, picked), choices.forget)}>{t("voice.own.goOn")}</Button>}
          </>
        }>
        {picked && <DictationForRecording picked={picked} offers={offers} knows={language} isInChat onPick={choices.pickDictation} onSetUp={setUp} />}
        <Problem>{acting.trouble}</Problem>
      </AskCard>
    );
  }
  if (isUnderWayInTako(state)) {
    return (
      <VoiceRow name={title} summary={<span className="tabular-nums">{whatItDoesInShort(state, work.models.find(({ id }) => id === work.model))}</span>} summaryWraps action={<span className="pe-1">{cancel}</span>}
        below={<div className="-mx-1 flex flex-col gap-2"><Progress value={shareDone(state)} max={1} label={t("voice.own.makingName", { name: title })} /><Problem>{acting.trouble}</Problem></div>} />
    );
  }
  if (state.phase === "failed") {
    const { dictation, cannotWriteDown, goesOnWith } = choices.toTryAgain(work, state);
    const tryAgain = () => void acting.act(() => (goesOnWith ? voices.goOnWith(work.id, goesOnWith) : voices.makeAgain(work.id)), choices.forget);
    return (
      <FailedRow name={title} why={state.why} action={state.why !== "recording-gone" && <span className="pe-1"><Button size="row" busy={acting.isBusy} disabled={cannotWriteDown} onClick={tryAgain}>{t("common.tryAgain")}</Button></span>}
        below={(dictation || acting.trouble) && <div className="-mx-1 flex flex-col gap-2">{dictation && <DictationForRecording {...dictation} isInChat onPick={choices.pickDictation} onSetUp={setUp} />}<Problem>{acting.trouble}</Problem></div>} />
    );
  }
  return state.phase === "ready" ? <MadeRow name={state.voice.name} madeWith={state.voice.madeWith} /> : null;
}
