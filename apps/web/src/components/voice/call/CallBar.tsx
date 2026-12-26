import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode, type Ref } from "react";

import { MessageSquare, Mic, MicOff, PhoneOff, Settings } from "../../../icons";
import { currentLink, type CallView, type CallViewTurn } from "@/lib/call/link";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { isMacPlatform } from "@/lib/keyboard-shortcuts";
import { liveCallChord } from "@/lib/live-call-media";
import { ease } from "@/lib/voice-call/meter";
import type { Bot } from "@/state/store";
import { BotAvatar } from "../../Avatar";
import { useMenuMotion } from "../../MenuMotion";
import { VoiceCallWave, type WaveFrame, type WaveSource } from "../../VoiceCallWave";
import { CallGear } from "../choose/CallGear";
import { CallLines } from "./CallLines";
import { CallShape, type CallSeat, type Shape } from "./morph";
import { useCallClock } from "./shown-call";
import "./call.css";

const QUIET = { person: 0, bot: 0 };
const ROUND = "flex size-10 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-50";
const ROUND_REST = "bg-ink/[0.07] text-ink-secondary hover:bg-ink/[0.11] hover:text-ink";
const ROUND_OPEN = "bg-ink/[0.14] text-ink";

export const botColorOf = (bot: Pick<Bot, "color">) => `var(--identity-${bot.color ?? "green"})`;

type Tray = "words" | "gear";
const NONE_OPEN: Readonly<Record<Tray, boolean>> = { words: false, gear: false };

export function RoundButton({ label, hint, look = "rest", className, children, ...button }: {
  label: string;
  hint?: { text: string; aria: string };
  look?: "rest" | "open" | "solid" | "danger";
  className?: string;
  children: ReactNode;
  disabled?: boolean;
  onClick: () => void;
  "aria-pressed"?: boolean;
  "aria-expanded"?: boolean;
}) {
  return (
    <button type="button" aria-label={label} aria-keyshortcuts={hint?.aria} title={hint ? `${label} (${hint.text})` : label}
      className={cn(ROUND, look === "rest" && ROUND_REST, look === "open" && ROUND_OPEN, look === "solid" && "bg-ink text-app", look === "danger" && "bg-danger text-white hover:brightness-110", className)} {...button}>
      {children}
    </button>
  );
}

export function CallFace({ bot, size, mood, faceRef }: { bot: Bot; size: number; mood?: "idle" | "listening" | "happy" | "curious"; faceRef?: Ref<HTMLDivElement> }) {
  return (
    <div ref={faceRef} data-call-face="" className="flex shrink-0 origin-left">
      <BotAvatar bot={bot} size={size} state={mood ?? "idle"} animated={mood !== undefined} />
    </div>
  );
}

const MOODS = { connecting: "curious", person: "listening", bot: "happy" } as const;

export function CallBar({ bot, call, seat, foldingAway, nameShape, bubbleStyle, className, style }: {
  bot: Bot;
  call: CallView;
  seat: Exclude<CallSeat, "pill">;
  foldingAway: boolean;
  nameShape?: () => Shape | null;
  bubbleStyle?: CSSProperties;
  className?: string;
  style?: CSSProperties;
}) {
  const [open, setOpen] = useState(NONE_OPEN);
  const docked = seat === "dock";
  const root = useRef<HTMLDivElement>(null);
  const face = useRef<HTMLDivElement>(null);
  const lean = useRef({ bob: 0, tilt: 0, last: 0 });
  const clock = useCallClock(docked ? call.startedAt : undefined);
  const isMac = isMacPlatform();
  const botWorksInTurns = call.phase === "quiet" && !call.service;
  const waiting = call.phase === "connecting" || call.phase === "ending" || botWorksInTurns;
  const muteLabel = call.muted ? t("call.live.unmute") : t("call.live.mute");

  const anyOpen = open.words || open.gear;
  useEffect(() => {
    if (!anyOpen) return;
    const outside = ({ target }: PointerEvent) => {
      if (target instanceof Element && !root.current?.contains(target) && !target.closest("[role=listbox]")) setOpen((was) => ({ ...was, gear: false }));
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpen(NONE_OPEN);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape, true);
    };
  }, [anyOpen]);

  const sound = useCallback<WaveSource>(() => {
    const { person, bot: voice } = currentLink()?.levels() ?? QUIET;
    if (voice > 0.01) return { level: voice, who: "bot" };
    const mic = call.muted ? 0 : person;
    return { level: mic, who: mic > 0 ? "person" : "none" };
  }, [call.muted]);

  const onFrame = useCallback((frame: WaveFrame) => {
    const el = face.current?.firstElementChild as HTMLElement | null;
    if (!el) return;
    const now = performance.now();
    const state = lean.current;
    const dt = state.last ? Math.min(64, now - state.last) : 16;
    state.last = now;
    state.bob = ease(state.bob, frame.bot * frame.level, dt, 45);
    state.tilt = ease(state.tilt, frame.person > 0.3 ? 1 : 0, dt, 160);
    el.style.transformOrigin = "50% 100%";
    el.style.transform = `translateY(${(-state.bob * 3.2).toFixed(2)}px) rotate(${(-7 * state.tilt).toFixed(2)}deg) scale(${(1 + state.bob * 0.05).toFixed(3)}, ${(1 - state.bob * 0.035).toFixed(3)})`;
  }, []);

  const toggle = (which: Tray) => setOpen((was) => ({ ...(docked ? was : NONE_OPEN), [which]: !was[which] }));
  const link = currentLink();
  const words = <LiveWords call={call} bubbleStyle={bubbleStyle} />;
  const gear = <CallTray open={open.gear} seat={seat} label={t("call.gear.title")} className="p-3">{link && <CallGear bot={bot} link={link} />}</CallTray>;
  return (
    <div ref={root} className="contents">
      <CallShape
        seat={seat}
        nameShape={nameShape}
        foldingAway={foldingAway}
        className={className}
        style={style}
        shapeClassName={docked ? "absolute inset-x-0 bottom-0 flex-col items-stretch justify-end rounded-[26px]" : "h-14 gap-1.5 p-2"}
        role="region"
        aria-label={t("chat.callRecord.title", { name: bot.name })}
        data-call-phase={call.phase}
        beside={!docked && <>
          <CallTray open={open.words} seat={seat} label={t("call.transcript")} className="overflow-hidden">{words}</CallTray>
          {gear}
        </>}
      >
        {docked && gear}
        {docked && (
          <div role="group" aria-label={t("call.transcript")} data-call-words="" data-open={open.words ? "" : undefined} inert={!open.words} className="call-words whitespace-normal">
            <div className="min-h-0 overflow-hidden">{words}</div>
          </div>
        )}
        <div className={docked ? "flex h-[52px] shrink-0 items-center gap-1.5 p-1.5" : "contents"}>
          <CallFace bot={bot} size={40} mood={MOODS[call.phase as keyof typeof MOODS] ?? "idle"} faceRef={face} />
          <div className={docked ? "flex min-w-0 flex-1 flex-wrap content-start items-center gap-x-1.5 self-stretch overflow-hidden" : "contents"}>
            <div data-call-line="" style={{ color: botColorOf(bot) }} className={cn("flex h-10 items-center overflow-hidden px-2", docked ? "min-w-0 max-w-[196px] flex-[1_1_0] justify-start" : "w-[166px] min-w-0 justify-center")}>
              {waiting
                ? <span className="call-slide shrink-0" role="status" aria-label={t(botWorksInTurns ? "call.progress.working" : "call.live.connecting")} />
                : <span className="flex shrink-0 text-ink" title={call.phase === "your-turn" ? t("call.yourTurn") : undefined}><VoiceCallWave source={sound} height={28} botColor={botColorOf(bot)} onFrame={onFrame} /></span>}
            </div>
            {docked && <span data-call-clock="" className="flex h-6 shrink-0 items-center rounded-full bg-ink/[0.07] px-2 text-[12px] leading-4 tabular-nums text-ink-secondary">{clock ?? "0:00"}</span>}
          </div>
          <RoundButton label={t("call.gear.title")} look={open.gear ? "open" : "rest"} aria-expanded={open.gear} onClick={() => toggle("gear")}><Settings size={18} /></RoundButton>
          <RoundButton label={t("call.transcript")} look={open.words ? "open" : "rest"} aria-expanded={open.words} onClick={() => toggle("words")}><MessageSquare size={18} /></RoundButton>
          <RoundButton label={muteLabel} hint={liveCallChord("mute", isMac)} look={call.muted ? "solid" : "rest"} aria-pressed={call.muted} onClick={() => currentLink()?.mute(!call.muted)}>
            {call.muted ? <MicOff size={18} /> : <Mic size={18} />}
          </RoundButton>
          <RoundButton label={t("call.live.hangUp")} hint={liveCallChord("hangUp", isMac)} look="danger" disabled={call.phase === "ending"} onClick={() => currentLink()?.hangUp()}><PhoneOff size={18} /></RoundButton>
        </div>
      </CallShape>
    </div>
  );
}

function CallTray({ open, seat, label, className, children }: { open: boolean; seat: Exclude<CallSeat, "pill">; label: string; className: string; children: ReactNode }) {
  const motion = useMenuMotion(open);
  if (!motion.shown) return null;
  return (
    <div role="group" aria-label={label} data-call-tray=""
      className={cn("call-tray absolute z-10 w-[412px] max-w-[calc(100vw-24px)] whitespace-normal rounded-[22px] text-ink", seat === "dock" ? "bottom-full right-0 mb-1.5" : "left-1/2 top-full mt-1.5 -translate-x-1/2", className, motion.className)} {...motion.exitProps}>
      {children}
    </div>
  );
}

const settledOf = (known: Map<string, { text: string; settled: number }>, turn: CallViewTurn): number => {
  const was = known.get(turn.id);
  if (was?.text !== turn.text) known.set(turn.id, { text: turn.text, settled: was && turn.text.startsWith(was.text) ? was.text.length : 0 });
  return turn.final ? turn.text.length : known.get(turn.id)!.settled;
};

function LiveWords({ call, bubbleStyle }: { call: CallView; bubbleStyle?: CSSProperties }) {
  const known = useRef(new Map<string, { text: string; settled: number }>());
  const personSpeaks = call.phase === "person" && call.turns.at(-1)?.who !== "person";
  return <CallLines live personSpeaks={personSpeaks} bubbleStyle={bubbleStyle} lines={call.turns.map((turn) => ({ ...turn, settledChars: settledOf(known.current, turn) }))} />;
}
