import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { AnimatePresence, motion, useSpring, useTransform } from "motion/react";
import { TakoAvatar, type TakoAvatarHandle } from "@/components/atoms/Avatar";
import { Button } from "@/components/atoms/Button";
import { Pressable } from "@/components/atoms/Pressable";
import { usePrefersReducedMotion } from "@/components/atoms/tako/mascot-clock";
import { MOOD_EMOJI } from "@/ambient/mood";
import { FADE, FADE_OUT, LIVELY, SETTLE } from "@/ambient/shared";
import { t } from "@/lib/i18n";
import { THEME_SKINS } from "@/lib/skins";
import { IslandDock } from "./IslandDock";
import { IslandWords } from "./IslandWords";
import { BAR_H, BOTS, CHEER_MS, CYCLE_MS, EAR, emojiOf, faceOf, HERO, MID, NOTCH_W, PANEL_H, PANEL_W, PHASE_STARTS_MS, RESUME_MS, SCRIPT, SHAPES, STAGE_H, STAGE_W, TILE, type Shown } from "./island-demo";
import { useLiveIsland, type IslandChoice } from "./use-live-island";
import { Problem } from "@/components/molecules/Problem";

type Phase = "dark" | "notch" | "bloom" | "hero" | "home" | "live";

export function IslandIntro({ onDone, titleId = "welcome-title" }: { onDone: (choice: IslandChoice) => void; titleId?: string }) {
  const reduced = usePrefersReducedMotion();
  const [phase, setPhase] = useState<Phase>(reduced ? "live" : "dark");
  useEffect(() => {
    if (reduced) { setPhase("live"); return; }
    const timers = (Object.entries(PHASE_STARTS_MS) as [Phase, number][]).map(([next, at]) => setTimeout(() => setPhase(next), at));
    return () => timers.forEach(clearTimeout);
  }, [reduced]);
  const live = phase === "live";
  const real = useLiveIsland(live);

  const [step, setStep] = useState(0);
  const [pinned, setPinned] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const [cheer, setCheer] = useState<{ bot: number; key: number } | null>(null);
  const [over, setOver] = useState(false);
  const [absorbed, setAbsorbed] = useState<number | null>(null);
  const resume = useRef<ReturnType<typeof setTimeout>>(undefined);
  const cheerTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const absorbTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => { clearTimeout(resume.current); clearTimeout(cheerTimer.current); clearTimeout(absorbTimer.current); }, []);

  useEffect(() => {
    if (!live || pinned !== null || open || cheer) return;
    const timer = setInterval(() => setStep((now) => (now + 1) % SCRIPT.length), reduced ? CYCLE_MS * 1.5 : CYCLE_MS);
    return () => clearInterval(timer);
  }, [live, pinned, open, cheer, reduced]);

  const [scriptBot, scriptStatus] = SCRIPT[step]!;
  const focusIndex = cheer?.bot ?? pinned ?? scriptBot;
  const focusStatus: Shown = cheer ? "celebrate" : pinned !== null ? BOTS[pinned]!.status : scriptStatus;
  const focus = BOTS[focusIndex]!;
  const statusOf = (index: number): Shown => (index === focusIndex ? focusStatus : BOTS[index]!.status);

  const marks = useRef<(TakoAvatarHandle | null)[]>([]);
  const hero = useRef<TakoAvatarHandle>(null);
  const point = (index: number) => {
    clearTimeout(resume.current);
    setPinned(index);
  };
  const release = () => {
    clearTimeout(resume.current);
    resume.current = setTimeout(() => setPinned(null), RESUME_MS);
  };
  const cheerOn = (index: number) => {
    clearTimeout(cheerTimer.current);
    setCheer((now) => ({ bot: index, key: (now?.key ?? 0) + 1 }));
    if (!reduced) marks.current[index]?.react?.("cheer");
    cheerTimer.current = setTimeout(() => setCheer(null), CHEER_MS);
  };
  const absorb = (index: number) => {
    clearTimeout(absorbTimer.current);
    setAbsorbed(index);
    cheerOn(index);
    absorbTimer.current = setTimeout(() => setAbsorbed(null), 700);
  };

  const shape = phase === "dark" ? { w: NOTCH_W - 24, h: BAR_H - 6 } : phase === "notch" ? SHAPES.notch
    : phase === "live" ? (open ? SHAPES.open : SHAPES.peek) : SHAPES.compact;
  const targetW = shape.w + (over && !open ? 24 : 0);
  const w = useSpring(targetW, SETTLE);
  const h = useSpring(shape.h, SETTLE);
  useEffect(() => { if (reduced) w.jump(targetW); else w.set(targetW); }, [targetW, reduced, w]);
  useEffect(() => { if (reduced) h.jump(shape.h); else h.set(shape.h); }, [shape.h, reduced, h]);
  const r = useTransform(h, [BAR_H, SHAPES.peek.h, PANEL_H], [12, 22, 26]);
  const clip = useTransform(() => {
    const side = Math.max(0, (PANEL_W - w.get()) / 2);
    const bottom = Math.max(0, PANEL_H - h.get());
    return `inset(0px ${side}px ${bottom}px ${side}px round 0px 0px ${r.get()}px ${r.get()}px)`;
  });
  const leftEar = useTransform(w, (value) => MID - value / 2 - EAR);
  const rightEar = useTransform(w, (value) => MID + value / 2);
  const tileX = useTransform(w, (value) => MID - value / 2 + 11);
  const emojiX = useTransform(w, (value) => MID + value / 2 - 11 - TILE);

  const islandRef = useRef<HTMLButtonElement>(null);
  const nearIsland = (x: number, y: number) => {
    const box = islandRef.current?.getBoundingClientRect();
    return Boolean(box) && x >= box!.left - 28 && x <= box!.right + 28 && y >= box!.top - 28 && y <= box!.bottom + 36;
  };

  const [saving, setSaving] = useState<IslandChoice | null>(null);
  const [failed, setFailed] = useState(false);
  const pick = async (choice: IslandChoice) => {
    setSaving(choice);
    setFailed(false);
    try {
      await real.choose(choice);
      onDone(choice);
    } catch {
      setFailed(true);
      setSaving(null);
    }
  };
  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === "Escape" && open) {
      event.stopPropagation();
      setOpen(false);
    }
  };

  const heroStage = phase === "hero" ? "out" : phase === "home" ? "home" : "in";
  const fadeIn = (at: number, y = 6): object => reduced
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, transition: { duration: 0.2 } }
    : { initial: { opacity: 0, y }, animate: { opacity: 1, y: 0 }, transition: { opacity: { ...FADE, delay: at / 1000 }, y: { ...SETTLE, delay: at / 1000 } } };

  return (
    <div data-island-intro="" onKeyDown={onKeyDown} data-skin={THEME_SKINS.dark} className="relative h-full min-h-[600px] w-full text-ink">
      <motion.div aria-hidden className="absolute inset-0 bg-[#0b0b0c]" initial={{ opacity: 0 }} animate={{ opacity: 1 }}
        transition={{ duration: reduced ? 0.15 : 0.42, ease: [0.22, 1, 0.36, 1] }} />
      <motion.h1 id={titleId} {...fadeIn(160)}
        className="absolute left-1/2 top-[calc(50%-264px)] w-max max-w-[min(480px,calc(100%-32px))] -translate-x-1/2 text-center text-[28px] font-normal leading-[34px] tracking-[-0.02em]">
        {t("onboarding.notch.title")}
      </motion.h1>

      <div className="absolute left-1/2 top-[calc(50%-206px)] -translate-x-1/2" style={{ width: STAGE_W, height: STAGE_H }}>
        <motion.div role="group" aria-label={t("onboarding.notch.stage")} {...fadeIn(120, 10)}
          className="relative size-full overflow-hidden rounded-[20px] bg-[#161618] shadow-none">
          <MenuBar />
          <motion.span aria-hidden className="absolute top-0 bg-[radial-gradient(circle_farthest-side_at_0_100%,transparent_96%,#000_100%)]" style={{ x: leftEar, left: 0, width: EAR, height: EAR }} />
          <motion.span aria-hidden className="absolute top-0 bg-[radial-gradient(circle_farthest-side_at_100%_100%,transparent_96%,#000_100%)]" style={{ x: rightEar, left: 0, width: EAR, height: EAR }} />
          <motion.div data-island="" className="absolute top-0 bg-black will-change-[clip-path]"
            style={{ left: MID - PANEL_W / 2, width: PANEL_W, height: PANEL_H, clipPath: clip }}>
            <Pressable ref={islandRef} aria-expanded={open} aria-label={t("ambient.island")} disabled={!live}
              onClick={() => setOpen((now) => !now)} onMouseLeave={() => { if (open) setOpen(false); }}
              className="absolute left-1/2 top-0 -translate-x-1/2 rounded-b-tile"
              style={{ width: SHAPES.peek.w, height: open ? PANEL_H : SHAPES.peek.h }} />
            <IslandWords shows={!live ? "nothing" : open ? "every-bot" : "one-bot"} bot={focusIndex} statusOf={statusOf} reduced={reduced} />
          </motion.div>
          {live && (
            <motion.span aria-hidden className="pointer-events-none absolute left-0 flex" style={{ x: tileX, top: (BAR_H - TILE) / 2, width: TILE, height: TILE }}>
              <TakoAvatar color={focus.color} size={TILE} state={faceOf(focusStatus)} animated={!reduced} trackPointer={false} />
            </motion.span>
          )}
          {phase !== "dark" && phase !== "notch" && (
            <motion.span aria-hidden className="pointer-events-none absolute left-0 grid place-items-center" style={{ x: emojiX, top: (BAR_H - TILE) / 2, width: TILE, height: TILE, fontSize: 15 }}>
              <AnimatePresence initial={false} mode="popLayout">
                <motion.span key={live ? emojiOf(focusStatus) : "start"} data-island-emoji={live ? focusStatus : "idle"}
                  className="block leading-none [font-family:'Apple_Color_Emoji','Segoe_UI_Emoji','Noto_Color_Emoji',sans-serif]"
                  initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.5, y: 6, filter: "blur(3px)" }}
                  animate={{ opacity: 1, scale: 1, y: 0, filter: "blur(0px)" }}
                  exit={reduced ? { opacity: 0, transition: FADE_OUT } : { opacity: 0, scale: 0.96, filter: "blur(4px)", transition: FADE_OUT }}
                  transition={{ opacity: FADE, filter: FADE, scale: LIVELY, y: LIVELY }}>
                  {live ? emojiOf(focusStatus) : MOOD_EMOJI.idle}
                </motion.span>
              </AnimatePresence>
            </motion.span>
          )}

          {!reduced && (phase === "bloom" || phase === "hero" || phase === "home") && (
            <motion.span aria-hidden className="pointer-events-none absolute left-0 top-0 flex" style={{ width: HERO, height: HERO, zIndex: heroStage === "in" ? 0 : 2 }}
              initial={{ x: MID - HERO / 2, y: -HERO / 2, scale: 0.4, opacity: 0 }}
              animate={heroStage === "in" ? { x: MID - HERO / 2, y: -HERO / 2, scale: 0.4, opacity: 0 }
                : heroStage === "out" ? { x: MID - HERO / 2, y: 104, scale: 1, opacity: 1 }
                  : { x: MID - SHAPES.compact.w / 2 + 11 + TILE / 2 - HERO / 2, y: BAR_H / 2 - HERO / 2, scale: TILE / HERO, opacity: 1 }}
              transition={heroStage === "out" ? { x: LIVELY, y: { type: "spring", stiffness: 420, damping: 19 }, scale: LIVELY, opacity: FADE }
                : { x: SETTLE, y: SETTLE, scale: SETTLE, opacity: FADE }}
              onAnimationComplete={() => { if (heroStage === "out") hero.current?.react?.("greet"); }}>
              <TakoAvatar ref={hero} color="chrome" size={HERO}
                state={heroStage === "out" ? "excited" : "idle"} animated trackPointer={false} />
            </motion.span>
          )}

          <IslandDock
            shown={phase === "home" || live}
            reduced={reduced}
            statusOf={statusOf}
            focusIndex={focusIndex}
            absorbed={absorbed}
            marks={marks}
            onPoint={point}
            onRelease={release}
            onCheer={cheerOn}
            onDragOver={(x, y) => setOver(nearIsland(x, y))}
            onDrop={(index, x, y) => { setOver(false); if (nearIsland(x, y)) absorb(index); }}
          />
        </motion.div>
      </div>

      <motion.p {...fadeIn(PHASE_STARTS_MS.live - 200 + 120, 4)} className="absolute left-1/2 top-[calc(50%+108px)] m-0 w-[440px] max-w-[calc(100%-32px)] -translate-x-1/2 text-center text-label text-ink-tertiary">
        {t("onboarding.notch.hint")}
      </motion.p>
      <AnimatePresence>
        {real.live && (
          <motion.p key="live" role="status" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.22 }}
            className="absolute left-1/2 top-[calc(50%+138px)] m-0 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap text-label">
            <span aria-hidden className="size-1.5 rounded-full bg-[#00ba69]" />{t("onboarding.notch.live")}
          </motion.p>
        )}
      </AnimatePresence>

      <motion.div {...fadeIn(380, 4)} className="absolute left-1/2 top-[calc(50%+200px)] flex w-[288px] max-w-[calc(100%-32px)] -translate-x-1/2 flex-col items-center gap-3">
        {failed && <Problem at="inline" className="absolute -top-7 whitespace-nowrap">{t("settings.ambient.failed")}</Problem>}
        <Button look="primary" size="page" data-primary="" disabled={saving !== null} onClick={() => void pick("notch")} className="w-full">{t("onboarding.notch.keep")}</Button>
        <Button size="page" data-island-dock="" disabled={saving !== null} onClick={() => void pick("dock")} className="w-full">{t("onboarding.notch.dock")}</Button>
      </motion.div>
    </div>
  );
}

function MenuBar() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 flex h-[26px] items-center justify-between px-4">
      <span className="flex items-center gap-3">
        <span className="size-2.5 rounded-full bg-[rgb(245_245_245/0.28)]" />
        {[30, 22, 26, 34].map((width, index) => <span key={index} className="h-1.5 rounded-full bg-[rgb(245_245_245/0.14)]" style={{ width }} />)}
      </span>
      <span className="flex items-center gap-3">
        {[12, 12, 16].map((width, index) => <span key={index} className="h-1.5 rounded-full bg-[rgb(245_245_245/0.14)]" style={{ width }} />)}
        <span className="h-1.5 w-9 rounded-full bg-[rgb(245_245_245/0.22)]" />
      </span>
    </div>
  );
}
