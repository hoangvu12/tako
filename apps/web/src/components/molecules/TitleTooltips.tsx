import { useEffect, useRef, useState } from "react";
import { createTooltipController, Tooltip, TooltipContent } from "@ui-sdk/react/tooltip";
import { motionReduced, playGhostExit } from "@/lib/ghost-exit";
import { SPRING } from "@/lib/motion-presets";
import { springTiming } from "@/lib/motion-speed";
import { cn } from "@/lib/cn";
import { popupHome } from "./popup";
import { readTitles } from "./title-reader";

const TIP_ID = "app-title-tooltip";
const GAP = 8;
const SAME_ROW = 4;
const NEAR = 400;

const lead = springTiming(SPRING.lead.stiffness, SPRING.lead.damping);
const trail = springTiming(SPRING.trail.stiffness, SPRING.trail.damping);
const fade = springTiming(SPRING.fade.stiffness, SPRING.fade.damping);

type Side = "top" | "bottom" | "right";
interface Tip { words: string; atOnce: boolean }
interface Parts { box: HTMLSpanElement | null; words: HTMLSpanElement | null }

const isOneLine = (box: DOMRect) => box.height <= 28;

function sideOf(element: HTMLElement): Side {
  const asked = element.closest<HTMLElement>("[data-tip-side]")?.dataset.tipSide;
  return asked === "right" || asked === "top" ? asked : "bottom";
}

function glideFrom(old: DOMRect, { box, words }: Parts) {
  if (!box || !words) return;
  const now = box.getBoundingClientRect();
  const far = Math.abs(now.top - old.top) >= SAME_ROW || Math.abs(now.left - old.left) >= NEAR;
  if (far || !isOneLine(old) || !isOneLine(now)) return;
  const forward = now.left >= old.left;
  box.animate({ left: [`${old.left - now.left}px`, "0px"] }, forward ? trail : lead);
  box.animate({ right: [`${now.right - old.right}px`, "0px"] }, forward ? lead : trail);
  words.animate([{ opacity: 0, transform: `translateX(${forward ? 14 : -14}px)`, filter: "blur(3px)" }, { opacity: 1, transform: "none", filter: "blur(0px)" }], fade);
}

function sendWordsOff({ box, words }: Parts, forward: boolean) {
  playGhostExit(words, box, (ghost) => [ghost.animate(
    [{ opacity: 1 }, { opacity: 0, transform: `translateX(${forward ? -10 : 10}px)`, filter: "blur(3px)" }],
    { duration: 120, easing: "ease-out", fill: "forwards" },
  )]);
}

export function TitleTooltips() {
  const [controller] = useState(() => createTooltipController<Tip>());
  const [side, setSide] = useState<Side>("bottom");
  const box = useRef<HTMLSpanElement>(null);
  const words = useRef<HTMLSpanElement>(null);
  const [reader] = useState(() => readTitles({
    id: TIP_ID,
    isOpen: () => controller.isOpen(),
    close: () => controller.close(),
    open: (text, element, atOnce) => {
      const parts = { box: box.current, words: words.current };
      const old = controller.isOpen() && !motionReduced() ? parts.box?.getBoundingClientRect() : undefined;
      if (old && isOneLine(old)) {
        const next = element.getBoundingClientRect();
        sendWordsOff(parts, next.left + next.width / 2 >= old.left + old.width / 2);
        requestAnimationFrame(() => glideFrom(old, { box: box.current, words: words.current }));
      }
      setSide(sideOf(element));
      void controller.open({ payload: { words: text, atOnce }, anchor: element });
    },
  }));
  useEffect(() => {
    reader.start();
    return reader.stop;
  }, [reader]);
  return (
    <Tooltip controller={controller} onOpenChange={(open) => { if (!open) reader.closed(); }}>
      <TooltipContent<Tip>
        id={TIP_ID}
        container={popupHome()}
        side={side}
        sideOffset={GAP}
        collisionPadding={GAP}
        className="tako-tip"
        render={(props, { payload }) => <div {...props} data-at-once={payload?.atOnce ? "" : undefined} />}
      >
        {({ payload }) => payload && (
          <>
            <span aria-hidden="true" className="tako-tip-words invisible">{payload.words}</span>
            <span ref={box} className={cn("ui-tooltip", side !== "right" && "overflow-hidden")}>
              <span ref={words} className="tako-tip-words">{payload.words}</span>
            </span>
          </>
        )}
      </TooltipContent>
    </Tooltip>
  );
}
