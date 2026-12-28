import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion, useTransform } from "motion/react";
import { BareButton } from "@/components/atoms/BareButton";
import { EASE_OUT } from "@/lib/motion-presets";
import type { AmbientLabel } from "../labels";
import { MOOD_EMOJI } from "../mood";
import { say } from "../say";
import { attention, useSeen } from "../seen";
import { BotMark, FADE, FADE_OUT, LIVELY, SETTLE, traceAs, useAllClear, useAmbientFeed, useChangeMoment, useHeight, usePointerRegion, useSettledSignal, useSteady, useStill, useSurfaceValue, useTraceTransitions } from "../shared";
import type { AmbientBot, AmbientBridge, IslandLayout } from "../types";
import { IslandPanel } from "./IslandPanel";
import { MOMENT_POSE, WAKE_EMOJI, WAKE_MOMENT, wakeCount, wakesOf, type WakeKind, type WakeMoment } from "./wake";

const PANEL_W = 432;
const EAR = 10;
export const HOVER_OUT_MS = 260;
export const GRACE = 16;
const NUDGE = 22;
const NUDGE_MS = 1_600;
const WAKE_KEEPS_MS = 4_000;
const EXIT = { duration: 0.42, ease: [0.25, 0.8, 0.25, 1], delay: 0.04 } as const;
const NO_BOTS: readonly AmbientBot[] = [];
const BEFORE_LAYOUT: IslandLayout["collapsed"] = { kind: "pill", width: 208, height: 34, top: 6, notch: 0, notchHeight: 0 };

const wholeHeight = (element: HTMLElement) => Math.ceil(element.scrollHeight);

export function Island({ bridge }: { bridge: AmbientBridge }) {
  const { snapshot, layout } = useAmbientFeed(bridge);
  const island = layout?.surface === "island" ? layout : null;
  const reduced = useReducedMotion() === true;
  const bots = snapshot?.bots ?? NO_BOTS;
  const labels = snapshot?.labels ?? {};

  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const isOpen = hovered || pinned;
  const { seen, see } = useSeen(bridge, bots, isOpen);
  useSettledSignal(bridge, isOpen);

  const calm = attention(bots, seen), wakes = wakesOf(calm, seen);
  const wakeKey = useSteady(wakes[0] ? `${wakes[0].bot.id}|${wakes[0].kind}` : "", WAKE_KEEPS_MS);
  const isAwake = wakeKey !== "";
  const [wokenBy, wakeKind] = wakeKey.split("|");
  const kind = isAwake ? wakeKind as WakeKind : null;
  const moment = kind && WAKE_MOMENT[kind];
  const focus = calm.find(({ id }) => id === wokenBy);
  const { smiling, cheer } = useAllClear(isAwake);
  const isBare = !isAwake && !smiling;
  const isNudged = useNudge(wakeKey);

  const c = island?.collapsed ?? BEFORE_LAYOUT;
  const isNotch = c.kind === "notch";
  const stageW = island?.width ?? 560, stageH = island?.height ?? 500;
  const panelW = Math.max(PANEL_W, c.width + 48), maxH = stageH - c.top - 20;
  const content = useHeight(0, wholeHeight);
  const openH = Math.min(maxH, c.height + content.height);
  const bareW = isNotch ? c.notch : c.height + 20, bareH = isNotch ? c.notchHeight || c.height : c.height;
  const restW = isBare ? bareW : c.width + (isNudged && !reduced ? NUDGE : 0);
  const width = useSurfaceValue(isOpen ? panelW : restW, reduced, { away: EXIT, trace: traceAs(bridge, "width") });
  const height = useSurfaceValue(isOpen ? openH : isBare ? bareH : c.height, reduced, { away: EXIT, trace: traceAs(bridge, "height") });
  useTraceTransitions(bridge);
  useTraceOpening(bridge, isOpen, `hovered=${hovered} pinned=${pinned}`);

  const closedRadius = isNotch ? Math.min(14, Math.round(c.height * 0.38)) : c.height / 2;
  const radius = useTransform(height, [c.height, Math.max(c.height + 1, openH)], [closedRadius, isNotch ? 26 : 24], { clamp: true });
  const clipPath = useTransform(() => {
    const side = Math.max(0, (panelW - width.get()) / 2), bottom = Math.max(0, maxH - height.get());
    const above = isNotch ? 0 : radius.get(), below = radius.get();
    return `inset(0px ${side}px ${bottom}px ${side}px round ${above}px ${above}px ${below}px ${below}px)`;
  });
  const left = useTransform(width, (value) => stageW / 2 - value / 2);
  const right = useTransform(width, (value) => stageW / 2 + value / 2);
  const ear = useTransform(width, [c.notch, c.notch + 2 * EAR], [0, EAR], { clamp: true });
  const leftEar = useTransform(() => left.get() - ear.get());
  const tile = island?.tile ?? 20;
  const inset = isNotch ? 12 : Math.max(6, Math.round((c.height - tile) / 2) + 1);
  const tileX = useTransform(left, (value) => value + inset);
  const emojiX = useTransform(right, (value) => value - inset - tile);
  const compact = { top: c.top + (c.height - tile) / 2, width: tile, height: tile };

  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined);
  const isInside = usePointerRegion(bridge, {
    isNear: (x, y) => {
      const slack = isOpen ? GRACE : 0;
      const half = width.get() / 2 + (isNotch ? EAR : 0) + 2 + slack;
      return bots.length > 0 && Math.abs(x - stageW / 2) <= half && y >= c.top - 2 && y <= c.top + height.get() + 4 + slack;
    },
    onEnter: () => {
      clearTimeout(leaving.current);
      setHovered(true);
    },
    onLeave: () => {
      clearTimeout(leaving.current);
      leaving.current = setTimeout(() => setHovered(false), HOVER_OUT_MS);
    },
  });
  useEffect(() => () => clearTimeout(leaving.current), []);
  useEffect(() => {
    const blur = () => { setPinned(false); if (!isInside.current) setHovered(false); };
    window.addEventListener("blur", blur);
    return () => window.removeEventListener("blur", blur);
  }, [isInside]);

  const isStill = useStill(bridge);
  const hasJustChanged = useChangeMoment(wakeKey);
  const emoji = smiling ? MOOD_EMOJI.idle : kind && WAKE_EMOJI[kind];
  const waitingBehind = Math.max(0, wakeCount(wakes) - 1);
  const name = say(labels, "island");
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    setPinned(false);
    setHovered(false);
  };

  return (
    <div className="amb-stage" data-open={isOpen || undefined} data-empty={bots.length ? undefined : ""} style={{ width: stageW, height: stageH }} onKeyDown={onKeyDown}>
      {isNotch && (
        <>
          <motion.div aria-hidden className="amb-ear amb-ear-left" style={{ x: leftEar, width: ear, height: ear }} />
          <motion.div aria-hidden className="amb-ear amb-ear-right" style={{ x: right, width: ear, height: ear }} />
        </>
      )}
      <motion.section
        className="amb-island"
        data-kind={c.kind}
        data-open={isOpen || undefined}
        aria-label={name}
        style={{ left: (stageW - panelW) / 2, top: c.top, width: panelW, height: maxH, clipPath }}
      >
        {!isOpen && (
          <BareButton
            className="amb-island-hit"
            aria-expanded={false}
            aria-label={waitingBehind ? `${name}, ${say(labels, "more", { count: waitingBehind })}` : name}
            style={{ height: c.height, left: (panelW - c.width) / 2, width: c.width }}
            onClick={() => setHovered(true)}
          />
        )}
        <motion.div
          className="amb-panel"
          inert={!isOpen}
          style={{ paddingTop: c.height }}
          initial={false}
          animate={isOpen ? { opacity: 1, y: 0 } : { opacity: 0, y: reduced ? 0 : -6 }}
          transition={isOpen ? { opacity: { ...FADE, delay: 0.05 }, y: SETTLE } : { opacity: { duration: 0.2, ease: EASE_OUT }, y: EXIT }}
        >
          <div ref={content.ref}>
            <IslandPanel bots={bots} seen={seen} see={see} cheer={cheer} labels={labels} lang={snapshot?.lang ?? ""} isOpen={isOpen} bridge={bridge} onPin={setPinned} />
          </div>
        </motion.div>
      </motion.section>
      {focus && (
        <motion.div className="amb-compact amb-compact-tile" style={{ x: tileX, ...compact }}>
          <AnimatePresence initial={false} mode="popLayout">
            <motion.span
              key={wakeKey}
              className="amb-compact-mark"
              data-moment={moment ?? undefined}
              initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.9, y: -8, filter: "blur(3px)" }}
              animate={{ opacity: 1, scale: 1, y: 0, filter: "blur(0px)" }}
              exit={reduced ? { opacity: 0, transition: FADE_OUT } : { opacity: 0, scale: 0.9, y: -4, filter: "blur(3px)", transition: FADE_OUT }}
              transition={{ opacity: FADE, filter: FADE, scale: LIVELY, y: LIVELY }}
            >
              <MomentMotion moment={reduced ? null : moment}>
                <BotMark
                  bot={focus}
                  size={tile}
                  state={moment ? MOMENT_POSE[moment].state : undefined}
                  animated={!isStill || isOpen || hasJustChanged}
                  moment={moment ? { key: wakeKey, reactions: MOMENT_POSE[moment].reactions } : undefined}
                />
              </MomentMotion>
            </motion.span>
          </AnimatePresence>
          {waitingBehind > 0 && <span className="amb-more" aria-hidden>+{waitingBehind}</span>}
        </motion.div>
      )}
      <motion.div className="amb-compact amb-emoji" aria-live="polite" style={{ x: emojiX, ...compact, fontSize: Math.round(tile * 0.86) }}>
        <AnimatePresence initial={false} mode="popLayout">
          {emoji && (
            <motion.span
              key={emoji}
              className="amb-emoji-glyph"
              role="img"
              data-wake={smiling ? undefined : kind ?? undefined}
              aria-label={say(labels, smiling || !kind ? "quiet" : WAKE_LABEL[kind])}
              initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.5, y: 6, rotate: moment === "celebrate" ? -24 : 0, filter: "blur(3px)" }}
              animate={{ opacity: 1, scale: 1, y: 0, rotate: 0, filter: "blur(0px)" }}
              exit={reduced ? { opacity: 0, transition: FADE_OUT } : { opacity: 0, scale: 0.96, filter: "blur(4px)", transition: FADE_OUT }}
              transition={{ opacity: FADE, filter: FADE, scale: LIVELY, y: LIVELY, rotate: LIVELY }}
            >
              {emoji}
            </motion.span>
          )}
        </AnimatePresence>
      </motion.div>
    </div>
  );
}

const WAKE_LABEL: Record<WakeKind, AmbientLabel> = {
  question: "wakeQuestion", approval: "wakeApproval", "sign-in": "wakeSignIn", review: "wakeReview", "needs-you": "wakeNeedsYou",
  failed: "wakeFailed", "long-done": "wakeLongDone", scheduled: "wakeScheduled",
};

const MOMENT_MOVES: Record<WakeMoment, { keyframes: Record<string, number[]>; duration: number }> = {
  nudge: { keyframes: { rotate: [0, -12, 10, -6, 0] }, duration: 0.7 },
  celebrate: { keyframes: { y: [0, -5, 0, -2, 0], rotate: [0, -8, 8, -3, 0] }, duration: 0.85 },
  worried: { keyframes: { x: [0, -1.5, 1.5, -1, 1, 0], y: [0, 1, 1, 1, 0.5, 0] }, duration: 0.5 },
};

function MomentMotion({ moment, children }: { moment: WakeMoment | null; children: ReactNode }) {
  const move = moment && MOMENT_MOVES[moment];
  return (
    <motion.span className="amb-moment" initial={false} animate={move ? move.keyframes : {}} transition={move ? { duration: move.duration, ease: "easeInOut", delay: 0.18 } : undefined}>
      {children}
    </motion.span>
  );
}

function useNudge(wakeKey: string): boolean {
  const [isNudged, setIsNudged] = useState(false);
  const before = useRef(wakeKey);
  useEffect(() => {
    const was = before.current;
    before.current = wakeKey;
    if (was === wakeKey || !wakeKey) return;
    setIsNudged(true);
    const timer = setTimeout(() => setIsNudged(false), NUDGE_MS);
    return () => clearTimeout(timer);
  }, [wakeKey]);
  return isNudged;
}

function useTraceOpening(bridge: AmbientBridge, isOpen: boolean, why: string) {
  const traced = useRef(isOpen);
  useEffect(() => {
    if (traced.current === isOpen) return;
    traced.current = isOpen;
    bridge.trace?.(isOpen ? "state-open" : "state-closing", why);
  }, [bridge, isOpen, why]);
}
