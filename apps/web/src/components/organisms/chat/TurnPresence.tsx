import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronRight } from "@/icons";
import { cn } from "@/lib/cn";
import { Pressable } from "@/components/atoms/Pressable";
import { usePrefersReducedMotion } from "@/components/atoms/tako/mascot-clock";
import { plainWord } from "@/lib/friendly-activity";
import { keepPress } from "@/lib/keep-press";
import { pacedMs } from "@/lib/motion-speed";
import { quietText } from "@/lib/quiet-text";
import { t } from "@/lib/i18n";
import type { StepQuiet } from "../../../../../../packages/shared/turn-progress";
import { PLAIN_THINKING_PHASE, useStatusLabel, WORD_SWAP } from "./use-status-label";
import "./turn-presence.css";

export const STATUS_EXIT_MS = pacedMs(200);

function StatusShimmer({ text }: { text: string }) {
  return <span className="status-shimmer">{text}<span className="status-sheen" aria-hidden="true"><span data-words={text} /></span></span>;
}

type StepWords = { key: string; text: string };

function StepPhrase({ step, hover }: { step: StepWords; hover?: string }) {
  const reduced = usePrefersReducedMotion();
  const [shown, setShown] = useState(step);
  const [leaving, setLeaving] = useState<StepWords | null>(null);
  const [swapped, setSwapped] = useState(false);
  if (shown.key !== step.key || shown.text !== step.text) {
    setLeaving(reduced ? null : shown);
    setShown(step);
    setSwapped(true);
  }
  const cell = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const box = cell.current;
    const out = box?.querySelector<HTMLElement>("[data-word-out]");
    const into = box?.querySelector<HTMLElement>("[data-word-in]");
    if (!leaving || !box || !out || !into || typeof into.animate !== "function") {
      if (leaving) setLeaving(null);
      return;
    }
    const from = out.offsetWidth, to = into.offsetWidth;
    for (const word of [out, into]) word.style.width = "max-content";
    const timing = { duration: WORD_SWAP.duration, easing: WORD_SWAP.easing };
    const blur = (px: number) => `blur(${px}px)`;
    const fade = out.animate([{ opacity: 1, filter: blur(0) }, { opacity: 0, filter: blur(WORD_SWAP.blurPx) }], { ...timing, fill: "forwards" });
    into.animate([{ opacity: 0, filter: blur(WORD_SWAP.blurPx) }, { opacity: 1, filter: blur(0) }], { ...timing, fill: "backwards" });
    const width = Math.abs(from - to) >= 1 ? box.animate([{ width: `${from}px` }, { width: `${to}px` }], { ...timing, fill: "forwards" }) : null;
    fade.onfinish = () => setLeaving(null);
    return () => {
      fade.onfinish = null;
      fade.cancel();
      width?.cancel();
      into.style.width = "";
    };
  }, [leaving]);
  const word = (words: StepWords, out: boolean) => (
    <span
      key={`${words.key}|${words.text}`}
      className={cn("flex min-w-0 items-center justify-self-start [grid-area:1/1]", !swapped && "turn-label-in")}
      title={out ? undefined : hover}
      aria-hidden={out || undefined}
      data-turn-now={out ? undefined : ""}
      {...(out ? { "data-word-out": "" } : leaving ? { "data-word-in": "" } : {})}
    >
      <StatusShimmer text={words.text} />
    </span>
  );
  return (
    <span ref={cell} className="grid min-w-0">
      {leaving && word(leaving, true)}
      {word(shown, false)}
    </span>
  );
}

const Dot = () => <span aria-hidden="true" className="text-[12px] text-ink-tertiary"> · </span>;

function QuietPart({ quiet }: { quiet: StepQuiet }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (quiet.kind !== "output") return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, [quiet]);
  return <><Dot /><span data-turn-quiet="" className="text-[12px] text-ink-tertiary">{quietText(quiet, now)}</span></>;
}

export function TurnPresence({ avatar, visible, label, phrases, fun, phase, seed, since, size, detail, hover, quiet, className, opens }: {
  avatar: ReactNode;
  visible: boolean;
  label?: string;
  phrases?: readonly string[];
  fun?: readonly string[];
  phase?: string;
  seed: string;
  since: number | null;
  size?: string;
  detail?: string;
  hover?: string;
  quiet?: StepQuiet;
  className?: string;
  opens?: { label: string; open: () => void };
}) {
  const [mounted, setMounted] = useState(visible);
  if (visible && !mounted) setMounted(true);
  useEffect(() => {
    if (visible || !mounted) return;
    const timer = setTimeout(() => setMounted(false), STATUS_EXIT_MS);
    return () => clearTimeout(timer);
  }, [visible, mounted]);
  const statusId = useId();
  const now = phrases?.length ? phrases : null;
  const step = useStatusLabel({
    phrases: label ? [label] : now ?? [plainWord("thinking")],
    phase: label ? `label:${label}` : now ? phase ?? now[0]! : PLAIN_THINKING_PHASE,
    seed,
    since,
    active: mounted,
    fun: label ? undefined : fun,
  });
  if (!mounted) return null;
  const status = (
    <span id={statusId} className="turn-label-slot flex h-[22px] min-w-0 items-center gap-x-1.5 text-[13.5px] leading-[21px]" data-turn-status>
      {step && <StepPhrase step={step} hover={hover} />}
      {step && quiet && <QuietPart quiet={quiet} />}
    </span>
  );
  return (
    <div className={cn("turn-presence flex min-w-0 max-w-full flex-col items-start", className)}>
      <div
        data-working-line=""
        title={visible ? [label ?? t("chat.activity.working"), detail ?? now?.[0], size].filter(Boolean).join(" · ") : undefined}
        className={cn("flex h-9 min-w-0 max-w-full items-center gap-[8.5px] ps-2", visible ? "turn-status-in" : "turn-status-out")}
      >
        <span className="turn-status-mark inline-flex shrink-0">{avatar}</span>
        {opens && step ? (
          <Pressable data-turn-opens="" aria-label={opens.label} aria-describedby={statusId} title={opens.label} onPointerDown={keepPress} onClick={opens.open} className="turn-now-toggle">
            {status}
            <ChevronRight aria-hidden="true" size={12} strokeWidth={2} className="turn-now-chevron" />
          </Pressable>
        ) : status}
      </div>
    </div>
  );
}
