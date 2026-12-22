import { useState } from "react";
import { cn } from "@/lib/cn";
import { leaveCaretInComposer } from "@/lib/composer-focus";
import { t } from "@/lib/i18n";
import { phoneApp } from "@/lib/store-app";
import type { DesignCardPayload } from "../../../../../packages/shared/design/card";
import { designPicturePath } from "../../../../../packages/shared/design/routes";
import { joinedCorners } from "../chat-bubble";
import { WorkingDots } from "../WorkingIndicator";
import { DesignCanvas } from "./CanvasStage";
import { openCanvas } from "./open-canvas";

const STATE = { working: "design.card.working", done: "design.card.done", stopped: "design.card.stopped" } as const;

const TAIL_OF_THE_GROUP = joinedCorners("start", { above: false, below: false });
const CARD = cn("block w-[480px] max-w-full overflow-hidden rounded-[18px] bg-[color-mix(in_srgb,var(--color-app),var(--color-ink)_var(--chat-wash))] text-start text-ink", TAIL_OF_THE_GROUP);

export function DesignCard({ chatId, design }: { chatId: string; design: DesignCardPayload }) {
  const { botId, designId, name, revision, screens } = design;
  const state = t(STATE[design.state]);
  const look = (
    <>
      <span data-design-stage className="block aspect-[8/5] w-full bg-canvas"><Picture design={design} /></span>
      <span className="flex h-11 items-center justify-between gap-4 px-3.5">
        <span dir="auto" className="min-w-0 truncate text-[15px] font-medium leading-5">{name}</span>
        <span data-design-state={design.state} className="flex shrink-0 items-center gap-2 text-[13px] leading-[18px] text-ink-secondary">
          {design.state === "working" && <WorkingDots size={3.5} />}
          {state}
        </span>
      </span>
    </>
  );
  if (phoneApp()) return <div className="flex justify-start"><div data-design-card={designId} className={CARD}>{look}</div></div>;
  return (
    <div className="flex justify-start">
      <button
        type="button"
        data-design-card={designId}
        aria-label={t("design.card.open", { name, state })}
        onPointerEnter={() => void DesignCanvas.preload().catch(() => undefined)}
        onMouseDown={leaveCaretInComposer}
        onClick={(event) => openCanvas({ openedFromChatId: chatId, botId, designId, name, revision, screensToShowFirst: screens.map(({ id }) => id), returnFocusTo: event.detail === 0 ? event.currentTarget : null })}
        className={cn(CARD, "cursor-pointer transition-colors duration-[120ms] hover:bg-[color-mix(in_srgb,var(--color-app),var(--color-ink)_9%)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus")}
      >
        {look}
      </button>
    </div>
  );
}

function Picture({ design: { botId, picture } }: { design: DesignCardPayload }) {
  const [missing, setMissing] = useState<string | null>(null);
  if (!picture || missing === picture.file) return null;
  return <img src={designPicturePath(botId, picture.file)} width={picture.w} height={picture.h} alt="" draggable={false} onError={() => setMissing(picture.file)} className="size-full object-contain p-4" />;
}
