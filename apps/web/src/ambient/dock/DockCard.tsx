import { useEffect, useLayoutEffect, useRef, type ReactNode, type Ref } from "react";
import { motion } from "motion/react";
import { EASE_OUT, SPRING } from "@/lib/motion-presets";
import { SETTLE } from "../shared";
import { CARD_W } from "./card-place";

const OUT = { duration: 0.14, ease: EASE_OUT } as const;
const JUMP = { duration: 0 } as const;
const GROW_WIDTH = { type: "spring", stiffness: 380, damping: 26, mass: 1 } as const;
const SMALL = { scaleX: 0.6, scaleY: 0.5 } as const;
const REDUCED_SWAP_MS = 120;
const SWAP_MS = 200;
const FIRST_WORDS_DELAY_MS = 90;

export interface DockCardProps {
  bot: { id: string; name: string } | null;
  card: string | null;
  order: readonly string[];
  left: number;
  y: number;
  height: number;
  words: Ref<HTMLDivElement>;
  reduced: boolean;
  children: ReactNode;
}

export function DockCard({ bot, card, order, left, y, height, words, reduced, children }: DockCardProps) {
  const isShown = card !== null;
  const place = useRef({ y, height });
  if (isShown) place.current = { y, height };
  const wasShown = useRef(false);
  const isGliding = wasShown.current && !reduced;
  const page = useSwappedWords({ id: isShown ? bot?.id ?? null : null, order, wasShown, reduced });
  useEffect(() => { wasShown.current = isShown; });

  return (
    <motion.div
      className="amb-card"
      role="dialog"
      aria-label={bot?.name}
      data-card={card ?? undefined}
      inert={!isShown}
      style={{ left, top: 0, width: CARD_W, transformOrigin: "100% 50%" }}
      initial={reduced ? false : { opacity: 0, ...SMALL }}
      animate={isShown
        ? { opacity: 1, scaleX: 1, scaleY: 1, x: 0, y, height }
        : { opacity: 0, scaleX: reduced ? 1 : 0.97, scaleY: reduced ? 1 : 0.97, x: reduced ? 0 : 6, y: place.current.y, height: place.current.height, transitionEnd: reduced ? undefined : SMALL }}
      transition={isShown
        ? { opacity: { duration: 0.12, ease: EASE_OUT }, scaleX: isGliding || reduced ? SETTLE : GROW_WIDTH, scaleY: isGliding || reduced ? SETTLE : SPRING.height, x: SETTLE, y: isGliding ? SPRING.settle : JUMP, height: isGliding ? SPRING.height : JUMP }
        : { opacity: OUT, scaleX: OUT, scaleY: OUT, x: OUT, y: JUMP, height: JUMP }}
    >
      <div ref={words} className="amb-card-inner">
        {bot && <div ref={page} className="amb-card-page" data-page={bot.id}>{children}</div>}
      </div>
    </motion.div>
  );
}

function useSwappedWords({ id, order, wasShown, reduced }: { id: string | null; order: readonly string[]; wasShown: { readonly current: boolean }; reduced: boolean }) {
  const page = useRef<HTMLDivElement>(null);
  const before = useRef<string | null>(null);
  const orderNow = useRef(order);
  orderNow.current = order;
  useLayoutEffect(() => {
    const was = before.current;
    before.current = id;
    if (!id || was === id) return;
    const easing = `cubic-bezier(${EASE_OUT.join(", ")})`;
    const from = (opacity: number, y: number): Keyframe[] => (reduced
      ? [{ opacity }, { opacity: 1 }]
      : [{ opacity: 0, transform: `translateY(${y}px)`, filter: "blur(4px)" }, { opacity: 1, transform: "none", filter: "blur(0px)" }]);
    if (!was || !wasShown.current) {
      page.current?.animate?.(from(0, 8), { duration: SWAP_MS, delay: reduced ? 0 : FIRST_WORDS_DELAY_MS, easing, fill: "backwards" });
      return;
    }
    const isBelow = orderNow.current.indexOf(id) >= orderNow.current.indexOf(was);
    page.current?.animate?.(from(0.5, isBelow ? 8 : -8), { duration: reduced ? REDUCED_SWAP_MS : SWAP_MS, easing });
  }, [id, reduced, wasShown]);
  return page;
}
