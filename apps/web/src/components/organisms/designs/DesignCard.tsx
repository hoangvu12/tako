import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { leaveCaretInComposer } from "@/lib/composer-focus";
import { t } from "@/lib/i18n";
import { useOnScreen } from "@/lib/on-screen";
import { phoneApp } from "@/lib/store-app";
import { useStoreRef } from "@/state/store-ref";
import { hasItsLastPicture, type DesignCardPayload } from "../../../../../../packages/shared/design/card";
import { joinedCorners } from "@/components/organisms/chat/chat-bubble";
import { kindOf, type TabOf } from "@/components/organisms/right-side/tab-kinds";
import { useMotionReduced } from "@/components/molecules/SheetMotion";
import { WorkingDots } from "@/components/atoms/tako/WorkingIndicator";
import { CardPicture } from "./CardPicture";
import { LiveStage, type LiveStageProps } from "./LiveStage";
import { hasGraphics, useLiveTurn } from "./live-turn";
import type { Word } from "./word";

const STATE = { working: "design.card.working", done: "design.card.done", stopped: "design.card.stopped" } as const;
const PICTURE_WAITS_MS = 4000;
const BLOCK_COMES_FIRST_MS = 1000;

const TAIL_OF_THE_GROUP = joinedCorners("start", { above: false, below: false });
const CARD = cn("block w-[480px] max-w-full overflow-hidden rounded-[18px] bg-[color-mix(in_srgb,var(--color-app),var(--color-ink)_var(--chat-wash))] text-start text-ink", TAIL_OF_THE_GROUP);

function wordsFor(word: Word, screens: DesignCardPayload["screens"]): string {
  switch (word.says) {
    case "thinking": return t("design.card.thinking");
    case "checking": return t("design.card.checking");
    case "together": return t("design.card.together", { count: word.count });
    case "drawing":
    case "fixing": {
      const name = screens.find(({ id }) => id === word.screen)?.name;
      return name ? t(word.says === "drawing" ? "design.card.drawing" : "design.card.fixing", { name }) : t(STATE.working);
    }
    default: return t(STATE[word.says]);
  }
}

export function DesignCard({ design, isArriving }: { design: DesignCardPayload; isArriving: boolean }) {
  const { botId, designId, name, revision, screens, state } = design;
  const store = useStoreRef();
  const words = t(STATE[state]);
  const look = <CardLook design={design} />;
  const row = { "data-arrival": isArriving ? "start" : undefined, className: "flex justify-start" };
  const tab = (takesFocus: boolean): TabOf<"design"> => ({ kind: "design", botId, designId, name, look: { revision, screens, takesFocus } });
  if (phoneApp()) return <div {...row}><div data-design-card={designId} className={CARD}>{look}</div></div>;
  return (
    <div {...row}>
      <button
        type="button"
        data-design-card={designId}
        aria-label={t("design.card.open", { name, state: words })}
        onPointerEnter={() => void kindOf(tab(false)).Draw.preload().catch(() => undefined)}
        onMouseDown={leaveCaretInComposer}
        onClick={(event) => store.dispatch({ type: "openTab", tab: tab(event.detail === 0) })}
        className={cn(CARD, "cursor-pointer transition-colors duration-[120ms] hover:bg-[color-mix(in_srgb,var(--color-app),var(--color-ink)_9%)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus")}
      >
        {look}
      </button>
    </div>
  );
}

function CardLook({ design }: { design: DesignCardPayload }) {
  const { botId, name, screens, state, picture } = design;
  const isWorking = state === "working";
  const [cameUpAt] = useState(() => performance.now());
  const [isLive, setLive] = useState(() => isWorking && !phoneApp() && hasGraphics());
  const [waitsForStage, setWaitsForStage] = useState(isLive && !picture);
  const [isCovered, setCovered] = useState(false);
  const [shownFile, setShownFile] = useState<string | null>(null);
  const [word, setWord] = useState<Word | null>(null);
  useEffect(() => {
    if (!waitsForStage) return;
    const late = setTimeout(() => setWaitsForStage(false), PICTURE_WAITS_MS);
    return () => clearTimeout(late);
  }, [waitsForStage]);
  const onCovers = useCallback((covers: boolean) => {
    setCovered(covers);
    if (covers) setWaitsForStage(false);
  }, []);
  const onOver = useCallback(() => setLive(false), []);
  const said: Word = word ?? { says: state };
  const isBehindTheStage = isLive && (waitsForStage || (isCovered && isWorking));
  return (
    <>
      <span data-design-stage className="relative block aspect-[8/5] w-full overflow-hidden bg-canvas">
        <CardPicture botId={botId} picture={isBehindTheStage ? undefined : picture} onShown={setShownFile} className="p-4" />
        {isLive && (
          <LiveLayer
            card={design}
            playsBlocksSince={waitsForStage ? cameUpAt - BLOCK_COMES_FIRST_MS : null}
            shownSince={cameUpAt}
            hasPicture={hasItsLastPicture(design) && shownFile === picture?.file}
            onCovers={onCovers}
            onWord={setWord}
            onOver={onOver}
          />
        )}
      </span>
      <span className="flex h-11 items-center justify-between gap-4 px-3.5">
        <span dir="auto" className="min-w-0 truncate text-[15px] font-medium leading-5">{name}</span>
        <CardWord says={wordsFor(said, screens)} state={state} isBusy={said.says !== "done" && said.says !== "stopped"} />
      </span>
    </>
  );
}

function CardWord({ says, state, isBusy }: { says: string; state: DesignCardPayload["state"]; isBusy: boolean }) {
  const reduced = useMotionReduced();
  const [first] = useState(says);
  const [hasDots, setHasDots] = useState(isBusy);
  if (isBusy && !hasDots) setHasDots(true);
  return (
    <span data-design-state={state} className="flex min-w-0 max-w-[60%] shrink-0 items-center text-[13px] leading-[18px] text-ink-secondary">
      <span key={says} dir="auto" className={cn("truncate", says !== first && !reduced && "turn-phrase-in")}>{says}</span>
      <span onTransitionEnd={() => setHasDots(isBusy)} className={cn("flex shrink-0 justify-end overflow-hidden", !reduced && "transition-[width,opacity] duration-200 ease-(--tako-ease-out)", isBusy ? "w-[27px]" : "w-0 opacity-0")}>
        {(reduced ? isBusy : hasDots) && <WorkingDots size={3.5} />}
      </span>
    </span>
  );
}

function LiveLayer({ onOver, ...stage }: Omit<LiveStageProps, "mustLeave" | "onLeft">) {
  const place = useRef<HTMLSpanElement>(null);
  const isOnScreen = useOnScreen(place);
  const isWorking = stage.card.state === "working";
  const { turn, giveBack } = useLiveTurn(place, isWorking && isOnScreen);
  const draws = turn !== "waits";
  useEffect(() => {
    if (!isOnScreen) giveBack();
  }, [isOnScreen, giveBack]);
  useEffect(() => {
    if (!isWorking && !draws) onOver();
  }, [isWorking, draws, onOver]);
  return (
    <span ref={place} className="absolute inset-0">
      {draws && <LiveStage {...stage} mustLeave={turn === "leaves"} onOver={onOver} onLeft={giveBack} />}
    </span>
  );
}
