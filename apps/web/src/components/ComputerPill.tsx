import type { ComputerAtWork } from "@/hooks/use-computer-card";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { Monitor } from "../icons";
import { StopSquare, useWorkTitle } from "./ComputerCard";
import { PILL, PILL_PART } from "./StartedWork";
import { ICON } from "./strip-rows";

/** Stands for the computer card while the card is scrolled out of sight. */
export function ComputerPill({ work, onShow }: { work: ComputerAtWork; onShow: () => void }) {
  const title = useWorkTitle(work);
  const isStopping = work.state === "stopping";
  return (
    <div data-computer-pill="" role="group" aria-label={title} className={PILL}>
      <button type="button" onClick={onShow} className={cn(PILL_PART, "min-w-0 gap-1.5 px-2 font-medium")}>
        <Monitor size={ICON} aria-hidden="true" className="shrink-0 text-ink-secondary" /><span dir="auto" className="max-w-[180px] truncate">{title}</span>
      </button>
      <button type="button" disabled={isStopping} onClick={work.stop} className={cn(PILL_PART, "gap-1.5 px-2 text-ink-secondary hover:text-ink disabled:opacity-40")}>
        <StopSquare pulses={isStopping} />{t("chat.stop")}
      </button>
    </div>
  );
}
