import { use, useState } from "react";

import { SENTENCES_TO_READ, type LanguageToReadIn } from "../../../../../../../packages/shared/own-voice-sentences";
import { CircleCheck, Mic, RefreshCw, RotateCcw, Square } from "@/icons";
import { activeLocale, t } from "@/lib/i18n";
import { phoneApp } from "@/lib/store-app";
import { Button } from "@/components/atoms/Button";
import { IconButton } from "@/components/atoms/IconButton";
import { Dropdown } from "@/components/molecules/Dropdown";
import { Notice } from "@/components/molecules/Notice";
import { InDrawer } from "@/components/molecules/Window";
import { clock } from "@/components/organisms/voice/VoiceNoteBubble";
import { languageNamerIn } from "../presets/hearing-languages";
import { PlayerMark } from "./MiniPlayer";
import type { Player } from "./player";
import { DEFAULT_MICROPHONE, useMicrophones, type Recording } from "./recording";
import { Status } from "./Status";
import { LiveWave, Wave } from "./Wave";

const LANGUAGES = Object.keys(SENTENCES_TO_READ) as LanguageToReadIn[];
const isReadable = (code: string): code is LanguageToReadIn => code in SENTENCES_TO_READ;

export interface SentenceToRead { language: LanguageToReadIn; sentence: string }

export function useSentence(): SentenceToRead & { another(): void; speak(language: LanguageToReadIn): void } {
  const spoken = activeLocale().split("-")[0]!;
  const [{ language, at }, setShown] = useState({ language: isReadable(spoken) ? spoken : "en" as const, at: 0 });
  const sentences = SENTENCES_TO_READ[language];
  return { language, sentence: sentences[at % sentences.length]!, another: () => setShown({ language, at: at + 1 }), speak: (next) => setShown({ language: next, at: 0 }) };
}

const nameInItself = (code: LanguageToReadIn): string => {
  const name = languageNamerIn(code)(code);
  return name.charAt(0).toLocaleUpperCase(code) + name.slice(1);
};

export function Sentence({ language, sentence, another, speak, isFixed }: ReturnType<typeof useSentence> & { isFixed: boolean }) {
  return (
    <div data-voice-own-sentence="" className="flex flex-col gap-2 rounded-card bg-fill px-4 pb-3 pt-3">
      <div className="flex h-7 items-center justify-between gap-2">
        <span className="text-label text-ink-secondary drawer:text-body">{t("voice.own.read")}</span>
        <Dropdown look="bare" label={t("voice.own.readLanguage")} value={language} onValueChange={speak} disabled={isFixed} options={LANGUAGES.map((code) => ({ value: code, label: nameInItself(code) }))} />
      </div>
      <p lang={language} className="m-0 text-pretty text-title text-ink drawer:text-[19px] drawer:leading-[27px]">{sentence}</p>
      <span className="-ms-2.5"><Button look="quiet" size="tight" icon={<RefreshCw />} disabled={isFixed} onClick={another}>{t("voice.own.anotherSentence")}</Button></span>
    </div>
  );
}

function Microphone({ picked, onPick, phase }: { picked: string; onPick(id: string): void; phase: Recording["take"]["phase"] }) {
  const found = useMicrophones(phase);
  const value = found.some(({ id }) => id === picked) ? picked : DEFAULT_MICROPHONE;
  return (
    <Dropdown look="bare" label={t("settings.voice.mic")} value={value} start={<Mic size={14} aria-hidden="true" />} onValueChange={onPick}
      options={[{ value: DEFAULT_MICROPHONE, label: t("voice.own.defaultMicrophone") }, ...found.map(({ id, name }) => ({ value: id, label: name }))]} />
  );
}

export type Verdict = { is: "short"; seconds: number } | { is: "nothing-heard" } | { is: "noisy" } | { is: "good" } | { is: "not-sent"; why: string } | null;

function verdictWords(verdict: NonNullable<Verdict>): string {
  if (verdict.is === "not-sent") return verdict.why;
  if (verdict.is === "short") return verdict.seconds < 2 ? t("voice.own.tooShort") : t("voice.own.short", { seconds: String(Math.floor(verdict.seconds)) });
  return t(verdict.is === "noisy" ? "voice.own.noisy" : verdict.is === "good" ? "voice.own.good" : "voice.own.heardNothing");
}

const TAKE = "take";
const NO_MICROPHONE = { "microphone-blocked": "voice.own.micOff", "microphone-missing": "voice.own.noMic", "microphone-failed": "voice.own.micBusy" } as const;
const micOffHint = () => (phoneApp() ? t("voice.own.micOffPhone") : t(window.takoDesktop?.platform === "win32" ? "voice.own.micOffWindows" : "voice.own.micOffHere"));

export function Recorder({ recording: { take, start, stop }, microphone, onMicrophone, verdict, player, onUploadInstead }: {
  recording: Recording;
  microphone: string;
  onMicrophone(id: string): void;
  verdict: Verdict;
  player: Player;
  onUploadInstead(): void;
}) {
  const isDrawer = use(InDrawer);
  if (take.phase === "no-microphone") {
    return (
      <div className="flex min-h-[152px] flex-col justify-center drawer:min-h-[160px]">
        <Notice tone="danger" title={t(NO_MICROPHONE[take.why])} actions={[{ label: t("common.tryAgain"), onClick: start }, { label: t("voice.own.uploadInstead"), onClick: onUploadInstead }]}>
          {take.why === "microphone-blocked" ? micOffHint() : t(take.why === "microphone-missing" ? "voice.own.noMicHint" : "voice.own.micBusyHint")}
        </Notice>
      </div>
    );
  }
  const isRecorded = take.phase === "recorded", isRecording = take.phase === "recording", counts = take.phase === "counting" || take.phase === "opening";
  const heard = isRecorded || isRecording ? take : { levels: [], seconds: 0 }, isTooShort = verdict?.is === "short";
  const playing = player.of(TAKE), warns = verdict !== null && verdict.is !== "good";
  const press = () => {
    if (isRecording) stop();
    else if (isRecorded) player.toggle(TAKE, take.url, take.seconds);
    else if (!counts) start();
  };
  return (
    <div data-voice-own-recorder={take.phase} className="flex flex-col gap-3">
      {isRecorded && !isTooShort ? <Wave levels={heard.levels} to={playing?.phase === "playing" ? playing.heard : 1} /> : <LiveWave moments={heard.levels} />}
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center">
        <span>{isRecorded && <Button size="row" look={warns ? "primary" : "secondary"} icon={<RotateCcw />} onClick={() => { player.stop(); start(); }}>{t("voice.own.recordAgain")}</Button>}</span>
        <IconButton look={isRecorded || counts ? "filled" : "primary"} size="page" data-voice-own-record="" aria-disabled={counts || undefined} onClick={press}
          label={t(isRecording ? "chat.stop" : isRecorded ? (playing ? "uiCard.media.pause" : "uiCard.media.play") : "voice.own.record")}>
          {take.phase === "counting" ? <span className="text-title font-semibold tabular-nums">{take.left}</span>
            : isRecorded ? <PlayerMark isPlaying={playing?.phase === "playing"} size={18} /> : isRecording ? <Square size={16} fill="currentColor" /> : <Mic size={20} />}
        </IconButton>
        <span className="text-end text-label tabular-nums text-ink-secondary drawer:text-body">{clock(heard.seconds)}</span>
      </div>
      {isRecorded
        ? <Status warns={warns}>{verdict && <>{verdict.is === "good" && <CircleCheck size={14} fill="currentColor" aria-hidden="true" className="shrink-0 text-success" />}{verdictWords(verdict)}</>}</Status>
        : <Status>{counts ? t("voice.own.getReady") : isRecording ? t("voice.own.pressStop") : isDrawer ? t("voice.own.takes") : <Microphone picked={microphone} onPick={onMicrophone} phase={take.phase} />}</Status>}
    </div>
  );
}
