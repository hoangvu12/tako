import { useEffect, useRef, useState, type RefObject } from "react";

import type { DictationPhase } from "@/lib/dictation/use-dictation";
import { t } from "@/lib/i18n";
import { IconButton } from "@/components/atoms/IconButton";
import { Icon } from "@/components/atoms/icons/Icon";
import { shortcutLabel } from "@/components/atoms/ShortcutHint";
import { Spinner } from "@/components/atoms/Spinner";

const BAR_SHAPE = [3, 5, 8, 5, 3];
const BAR_REST_PX = 3;
const CLOCK_TICK_MS = 250;

type Levels = (heard: (level: number) => void) => () => void;

function LevelMeter({ levels }: { levels: Levels }) {
  const meter = useRef<HTMLSpanElement>(null);
  useEffect(() => levels((level) => {
    const loud = Math.min(1, level * 1.6);
    Array.from(meter.current?.children ?? []).forEach((bar, index) => {
      (bar as HTMLElement).style.height = `${BAR_REST_PX + BAR_SHAPE[index]! * loud}px`;
    });
  }), [levels]);
  return (
    <span ref={meter} data-dictation-level="" className="flex h-[14px] items-center gap-[2px]">
      {BAR_SHAPE.map((_, index) => <i key={index} className="block w-[2px] rounded-[1px] bg-ink/[0.66] motion-safe:transition-[height] motion-safe:duration-75" style={{ height: BAR_REST_PX }} />)}
    </span>
  );
}

function TakeClock({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), CLOCK_TICK_MS);
    return () => clearInterval(tick);
  }, []);
  const seconds = Math.max(0, Math.floor((now - startedAt) / 1000));
  return <span data-dictation-time="" className="tabular-nums">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</span>;
}

export function BoxMic({ phase, startedAt, levels, onCall, isPhoneLayout, buttonRef, onPress }: {
  phase: DictationPhase;
  startedAt: number;
  levels: Levels;
  onCall: boolean;
  isPhoneLayout: boolean;
  buttonRef: RefObject<HTMLButtonElement | null>;
  onPress(): void;
}) {
  const listening = phase === "listening";
  const waiting = phase === "starting" || phase === "finishing";
  const keys = shortcutLabel("voice-input");
  const name = listening ? t("dictation.stop") : phase === "finishing" ? t("composer.voice.transcribing") : t("dictation.hint");
  return (
    <IconButton
      ref={buttonRef}
      look={listening || isPhoneLayout ? "quiet" : "muted"}
      size={isPhoneLayout ? "window" : "row"}
      onClick={onPress}
      disabled={onCall}
      data-voice-mic={listening ? "stop" : waiting ? "busy" : "start"}
      label={name}
      title={phase === "idle" ? `${name}${keys ? ` ${keys}` : ""} · ${t("dictation.how")}` : name}
    >
      {listening ? (
        <span className="dictation-pill absolute right-0 top-0 flex h-full items-center gap-2 whitespace-nowrap rounded-full bg-[color-mix(in_srgb,var(--color-ink)_12%,var(--color-composer))] pl-[9px] pr-[10px] text-[15px] leading-[22px] text-ink hover:bg-[color-mix(in_srgb,var(--color-ink)_16%,var(--color-composer))]">
          <span className="block size-[10px] rounded-[2.5px] bg-ink" />
          <TakeClock startedAt={startedAt} />
          <LevelMeter levels={levels} />
        </span>
      ) : waiting ? <Spinner /> : <Icon name="mic" variant="filled" size={16} />}
    </IconButton>
  );
}
