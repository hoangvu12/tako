import { useLayoutEffect, useRef } from "react";
import type { ComputerAtWork } from "@/hooks/use-computer-card";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";
import { Monitor } from "@/icons";
import { Pressable } from "@/components/atoms/Pressable";
import { StopSquare, useWorkInView } from "@/components/organisms/message-cards/ComputerCard";
import { jumpRoom, PILL, PILL_PART } from "@/components/organisms/chat/StartedWork";
import { ICON } from "@/components/organisms/chat/strip-rows";

const ICON_GAP = 6;

function hideWordsWithoutRoom(pill: HTMLElement) {
  const row = pill.closest<HTMLElement>("[data-pill-row]")!, room = pill.closest<HTMLElement>("[data-pill-room]")!;
  const words = [...pill.querySelectorAll<HTMLElement>("[data-pill-words]")];
  const isHidden = (word: HTMLElement) => word.style.position === "absolute";
  const fit = () => {
    const widthOf = (word: HTMLElement) => word.offsetWidth + ICON_GAP;
    let over = jumpRoom() + row.offsetWidth - room.clientWidth;
    for (const word of words) if (isHidden(word)) over += widthOf(word);
    for (const word of words) {
      const hides = over > 0;
      if (hides) over -= widthOf(word);
      if (hides !== isHidden(word)) Object.assign(word.style, hides ? { position: "absolute", visibility: "hidden" } : { position: "", visibility: "" });
    }
  };
  fit();
  const observer = new ResizeObserver(fit);
  for (const element of [room, row, ...words]) observer.observe(element);
  return () => observer.disconnect();
}

export function ComputerPill({ work, onShow }: { work: ComputerAtWork; onShow: () => void }) {
  const pill = useRef<HTMLDivElement>(null);
  const { title, opens, liveIsShown } = useWorkInView(work);
  const { dispatch } = useStore();
  const isOpen = opens && liveIsShown;
  const isStopping = work.state === "stopping";
  useLayoutEffect(() => hideWordsWithoutRoom(pill.current!), []);
  return (
    <div ref={pill} data-computer-pill="" role="group" aria-label={title} className={PILL}>
      <Pressable aria-label={title} title={title} aria-expanded={isOpen} onClick={isOpen ? () => dispatch({ type: "closeSide" }) : opens?.open ?? onShow} className={cn(PILL_PART, "justify-center gap-1.5 px-2 font-medium")}>
        <Monitor size={ICON} aria-hidden="true" className="shrink-0 text-ink-secondary" /><span data-pill-words="" dir="auto" className="max-w-[180px] truncate">{title}</span>
      </Pressable>
      <Pressable aria-label={t("chat.stop")} disabled={isStopping} onClick={work.stop} className={cn(PILL_PART, "justify-center gap-1.5 px-2 text-ink-secondary hover:text-ink disabled:opacity-40")}>
        <StopSquare pulses={isStopping} /><span data-pill-words="">{t("chat.stop")}</span>
      </Pressable>
    </div>
  );
}
