import { useEffect, useMemo, useRef, useState } from "react";

import { attachmentAudioUrl } from "@/lib/composer-attachments";
import { t } from "@/lib/i18n";
import { useCall } from "@/lib/call/link";
import { speaker } from "@/lib/tts";
import { cn } from "@/lib/cn";
import { IconButton } from "@/components/atoms/IconButton";
import { BareSlider } from "@/components/atoms/Slider";
import { TextButton } from "@/components/atoms/TextButton";
import { Icon } from "@/components/atoms/icons/Icon";

export interface VoiceNoteAttachment {
  kind: "audio";
  path: string;
  mime: string;
  durationMs?: number;
  text?: string;
}

const SPEEDS = [1, 1.5, 2] as const;
const BAR_COUNT = 56;

export function decorativeBars(seed: string, count: number, height: (level: number) => number): string[] {
  let hash = 2166136261;
  for (const char of seed) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return Array.from({ length: count }, (_, index) => {
    hash = Math.imul(hash ^ (index + 1), 16777619);
    const level = ((hash >>> 0) % 1000) / 1000;
    return `${Math.round(height(level))}px`;
  });
}

export function Waveform({ bars, progress, className }: { bars: readonly string[]; progress: number; className?: string }) {
  return (
    <span aria-hidden="true" className={cn("flex h-full w-full items-center justify-between gap-px", className)}>
      {bars.map((height, index) => (
        <span key={index} className={cn("w-[1.5px] rounded-full", index / bars.length < progress ? "bg-ink/[0.56]" : "bg-ink/[0.2]")} style={{ height }} />
      ))}
    </span>
  );
}

export function clock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0:00";
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

export function VoiceNoteBubble({ attachment }: { attachment: VoiceNoteAttachment }) {
  const url = attachmentAudioUrl(attachment.path);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const releaseRef = useRef<(() => void) | null>(null);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState<number | null>(
    typeof attachment.durationMs === "number" && attachment.durationMs > 0
      ? attachment.durationMs / 1000
      : null,
  );
  const [time, setTime] = useState(0);
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const bars = useMemo(() => decorativeBars(attachment.path, BAR_COUNT, (level) => 4 + level * level * 20), [attachment.path]);
  const transcript = attachment.text?.trim() ?? "";
  const onLiveCall = useCall() !== null;

  useEffect(() => () => releaseRef.current?.(), []);

  if (!url) return null;

  const giveBackVoice = (release?: () => void) => {
    if (release && releaseRef.current !== release) return;
    releaseRef.current?.();
    releaseRef.current = null;
  };

  const toggle = () => {
    const audio = audioRef.current;
    if (!audio) return;
    const soundsAlreadyBeforeItsPlayEvent = !audio.paused;
    if (soundsAlreadyBeforeItsPlayEvent) {
      audio.pause();
      return;
    }
    if (onLiveCall) return;
    releaseRef.current?.();
    const release = speaker.claimExternalVoice(() => audio.pause());
    releaseRef.current = release;
    const refusedWithoutAPauseEvent = () => giveBackVoice(release);
    void audio.play().catch(refusedWithoutAPauseEvent);
  };

  const seek = (next: number) => {
    const audio = audioRef.current;
    if (audio && Number.isFinite(next)) audio.currentTime = next;
    setTime(next);
  };

  const progress = duration ? Math.min(1, time / duration) : 0;
  const cycleSpeed = () => {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]!;
    setSpeed(next);
    if (audioRef.current) audioRef.current.playbackRate = next;
  };
  const playLabel = playing ? t("chat.voiceNote.pause") : onLiveCall ? t("chat.voiceNote.onLiveCall") : t("chat.voiceNote.play");

  return (
    <div
      className="grid w-fit max-w-full grid-cols-[minmax(0,400px)] overflow-hidden rounded-[26px] bg-ink/[0.06]"
      data-test-voice-note=""
    >
      <div className="flex h-12 w-full items-center gap-3 px-2">
        <audio
          ref={audioRef}
          src={url}
          preload="metadata"
          onLoadedMetadata={(event) => {
            const loaded = event.currentTarget.duration;
            if (Number.isFinite(loaded) && loaded > 0) setDuration(loaded);
            event.currentTarget.playbackRate = speed;
          }}
          onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
          onPlay={() => setPlaying(true)}
          onPause={(event) => {
            const hasResumedSince = !event.currentTarget.paused;
            if (hasResumedSince) return;
            setPlaying(false);
            giveBackVoice();
          }}
          onEnded={() => {
            setPlaying(false);
            giveBackVoice();
          }}
        />
        <div className="flex h-8 shrink-0 items-center rounded-full bg-ink/[0.08] shadow-none">
          <IconButton size="tight" label={playLabel} onClick={toggle} disabled={onLiveCall && !playing} className="ms-1.5 me-1">
            <Icon name={playing ? "pause" : "play"} variant="filled" size={14} />
          </IconButton>
          <span aria-hidden="true" className="h-8 w-[0.5px] bg-ink/[0.06]" />
          <TextButton onClick={cycleSpeed} aria-label={t("chat.voiceNote.speed", { speed: String(speed) })} className="me-0.5 w-8">{speed}×</TextButton>
        </div>
        <BareSlider label={t("chat.voiceNote.seek")} max={duration ?? 1} step={0.1} value={Math.min(time, duration ?? 0)} valueText={clock} disabled={!duration} onValueChange={seek} className="min-w-0 flex-1">
          <span className="block h-8 w-full"><Waveform bars={bars} progress={progress} /></span>
        </BareSlider>
        <span className="shrink-0 text-[13px] leading-[18px] tabular-nums text-ink-secondary">
          {clock(playing || time > 0 ? time : duration ?? 0)}
        </span>
        {transcript ? (
          <IconButton label={t("chat.voiceNote.transcript")} data-tip-side="top" aria-expanded={transcriptOpen} data-test-voice-note-transcript="" onClick={() => setTranscriptOpen((open) => !open)}>
            <Icon name="chevrons-up-down" size={14} />
          </IconButton>
        ) : <span aria-hidden="true" className="w-1" />}
      </div>
      {transcript && transcriptOpen && (
        <>
          <span aria-hidden="true" className="h-px w-full bg-ink/[0.08]" />
          <p className="whitespace-pre-wrap px-3 py-1 pb-2.5 text-[14px] leading-5 text-ink/[0.48]">{transcript}</p>
        </>
      )}
    </div>
  );
}
