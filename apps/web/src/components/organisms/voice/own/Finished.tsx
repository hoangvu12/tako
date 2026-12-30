import { useEffect, useState } from "react";

import type { OwnVoice, OwnVoiceWork, Part, Recording, WorkState } from "../../../../../../../packages/shared/own-voices";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import type { SoundOf } from "@/state/server-data/own-voices";
import { TextArea } from "@/components/atoms/TextArea";
import { TextButton } from "@/components/atoms/TextButton";
import { FormField } from "@/components/molecules/FormDialog";
import { sampleOf, urlUntil } from "../choose/voice-sample";
import { heardIn } from "./loudness";
import { MiniPlayer, type PlayableSound } from "./MiniPlayer";
import { PartOfTheRecording } from "./PartOfTheRecording";
import { usePlayer } from "./player";

export type Ready = OwnVoiceWork & { recording: Recording; state: Extract<WorkState, { phase: "ready" }> };

export function useHowItSounds(voice: OwnVoice | undefined, saidInChat: string | undefined): { sound: PlayableSound | null; tryAgain?: () => void } {
  const [heard, setHeard] = useState<PlayableSound | "failed" | null>(null), [tries, setTries] = useState(0);
  const id = voice?.id, madeAt = voice?.madeAt;
  useEffect(() => {
    setHeard(null);
    if (id === undefined) return;
    const stop = new AbortController(), { signal } = stop;
    const listen = async () => {
      const sample = await sampleOf({ id, saidInChat }, signal), { bars, seconds } = await heardIn(sample);
      if (!signal.aborted) setHeard({ url: urlUntil(signal, sample), levels: bars, seconds });
    };
    listen().catch(() => { if (!signal.aborted) setHeard("failed"); });
    return () => stop.abort();
  }, [id, madeAt, saidInChat, tries]);
  return heard === "failed" ? { sound: null, tryAgain: () => { setHeard(null); setTries(tries + 1); } } : { sound: heard };
}

const levelsIn = ({ bars, seconds }: Recording, { from, to }: Part): readonly number[] => bars.slice(Math.floor((from / seconds) * bars.length), Math.ceil((to / seconds) * bars.length));

export const soundOfRecording = ({ id, recording, state: { part } }: Ready, soundOf: SoundOf): PlayableSound => ({ url: soundOf(id, part), levels: levelsIn(recording, part), seconds: part.to - part.from });

export function HowItSounds({ work, soundOf, saidInChat, onRecordAgain, onAnotherTake, onFixText }: {
  work: Ready;
  soundOf: SoundOf;
  saidInChat: string | undefined;
  onRecordAgain(): void;
  onAnotherTake(): void;
  onFixText(): void;
}) {
  const { recording, state: { voice, words } } = work, player = usePlayer();
  const { sound, tryAgain } = useHowItSounds(voice, saidInChat);
  return (
    <>
      <MiniPlayer id="copy" name={voice.name} line={t("voice.own.sampleSays")} sound={sound} player={player} onTryAgain={tryAgain} isMain />
      <MiniPlayer id="recording" name={t("voice.own.theRecording")} sound={soundOfRecording(work, soundOf)} player={player} />
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 ps-3.5 text-label text-ink-secondary drawer:text-body">
        <span>{t("voice.own.soundsOff")}</span>
        {recording.read ? <TextButton look="accent" onClick={onRecordAgain}>{t("voice.own.recordAgain")}</TextButton> : <TextButton look="accent" onClick={onAnotherTake}>{t("voice.own.anotherTake")}</TextButton>}
        {!recording.read && words !== null && <TextButton look="accent" onClick={onFixText}>{t("voice.own.fixText")}</TextButton>}
      </span>
    </>
  );
}

export interface NextTake { part: Part; words: string | null }

export const takeInUse = ({ state: { part, words } }: Ready): NextTake => ({ part, words });
export const nextBestTake = (work: Ready): NextTake => (work.state.otherParts[0] ? { part: work.state.otherParts[0], words: null } : takeInUse(work));

export function PickATake({ work, soundOf, take, wordsOf, onTake, onTrouble }: { work: Ready; soundOf: SoundOf; take: NextTake; wordsOf(part: Part): Promise<string>; onTake(take: NextTake): void; onTrouble(why: string): void }) {
  const player = usePlayer(), needsWords = work.state.words !== null, isReading = needsWords && take.words === null;
  useEffect(() => {
    if (!isReading) return;
    let isShown = true;
    const show = (words: string) => { if (isShown) onTake({ part: take.part, words }); };
    wordsOf(take.part).then(show, (cause) => { show(""); if (isShown) onTrouble(friendlyError(cause)); });
    return () => { isShown = false; };
  }, [take.part, isReading]);
  return (
    <>
      <PartOfTheRecording recording={work.recording} part={take.part} soundOf={(at) => soundOf(work.id, at)} player={player} onPart={(part) => onTake({ part, words: null })} />
      {needsWords && <FormField label={t("voice.own.whatIsSaid")}><TextArea value={take.words ?? ""} onValueChange={(words) => onTake({ part: take.part, words })} disabled={isReading} rows={3} grows maxRows={5} /></FormField>}
    </>
  );
}
