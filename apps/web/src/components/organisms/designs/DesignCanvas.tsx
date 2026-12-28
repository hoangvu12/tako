import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { useElapsed } from "@/lib/app-loading";
import { cn } from "@/lib/cn";
import { COMPOSER_FIELD, escapeIsUnclaimed, leaveCaretInComposer } from "@/lib/composer-focus";
import { t } from "@/lib/i18n";
import { useStore, type Bot, type Message } from "@/state/store";
import { keptWhileTabIsOpen } from "@/state/tab-memory";
import { useCaptionChrome } from "@/components/organisms/app-frame/DesktopCapabilities";
import { ELEVATED_FLOAT } from "@/components/atoms/elevated";
import { Icon } from "@/components/atoms/icons/Icon";
import { tabId, type DesignLook, type TabOf } from "@/components/organisms/right-side/tab-kinds";
import { WorkingDots } from "@/components/atoms/tako/WorkingIndicator";
import { CanvasCover } from "./CanvasCover";
import { CanvasPicks } from "./CanvasPicks";
import { DesignSwitcher } from "./DesignSwitcher";
import { ExportButton } from "./ExportButton";
import { GoneScreens } from "./GoneScreens";
import { screenAt } from "./hit";
import { stepBack } from "./picks";
import type { DesignView } from "./renderer";
import { useCanvasView, type FittedTo } from "./use-canvas-view";
import { usePlayedDesign, type PlayedDesign } from "./use-played-design";
import { useRenderer } from "./use-renderer";
import { whyUnread } from "./why-unread";
import { WorkerCursors } from "./WorkerCursors";

type DesignTab = TabOf<"design">;

const NARROWEST_NAME = 40;
const ENDS_SOFTLY = "transition-opacity duration-200 ease-out motion-reduce:transition-none";
const ZOOM_BUTTON = "flex h-7 min-w-7 cursor-pointer items-center justify-center rounded-full px-1.5 text-[13px] text-ink-secondary hover:bg-ink/[0.06] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus touch:h-9 touch:min-w-9 disabled:pointer-events-none disabled:opacity-40";

export function DesignCanvas({ tab, bot }: { tab: DesignTab; bot: Bot | undefined }) {
  const { state, dispatch } = useStore();
  const { noDragStyle } = useCaptionChrome();
  const played = usePlayedDesign(tab.botId, tab.designId, latestRevision(bot?.messages, tab));
  const { design, problem, reason, retry } = played;
  const name = played.name ?? tab.name;
  const picksGoTo = bot?.id === tab.botId ? bot.threadId : null;
  useEffect(() => {
    if (name !== tab.name) dispatch({ type: "renameTab", id: tabId(tab), name });
  }, [name, tab, dispatch]);
  useEscape(picksGoTo, tab.designId);
  return (
    <section
      data-design-canvas
      aria-label={t("design.canvas.label", { name })}
      onMouseDown={leaveCaretInComposer}
      style={noDragStyle}
      className="relative flex min-w-0 flex-1 overflow-hidden bg-canvas text-ink"
    >
      <div data-canvas-bar className="pointer-events-none absolute inset-x-0 z-10 top-0 flex items-center gap-2 p-3">
        <DesignSwitcher tab={tab} name={name} />
        <ExportButton botId={tab.botId} designId={tab.designId} played={played} />
      </div>
      <Surface played={played} tab={tab} name={name} picksGoTo={picksGoTo} />
      {problem === "gone" && <Says title={t("design.canvas.gone")}>{t("design.canvas.goneHint")}</Says>}
      {problem === "unread" && !design && <Says title={t("design.canvas.unread", { name })} onRetry={retry}>{whyUnread(state.bots.find((one) => one.id === tab.botId), reason)}</Says>}
      {!problem && !design && <Opening name={name} />}
    </section>
  );
}

function latestRevision(messages: Message[] | undefined, { designId, look }: DesignTab): number {
  return Math.max(look?.revision ?? 0, ...(messages ?? []).map(({ design }) => (design?.designId === designId ? design.revision : 0)));
}

function useEscape(threadId: string | null, designId: string) {
  useEffect(() => {
    if (!threadId) return;
    const onKey = (event: KeyboardEvent) => {
      const { target } = event;
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || !(target instanceof Element)) return;
      if (!target.matches(COMPOSER_FIELD) && !target.closest("[data-canvas-surface]") && !escapeIsUnclaimed(target, target === document.body)) return;
      if (stepBack(threadId, designId)) event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [threadId, designId]);
}

const canvasLeftAt = keptWhileTabIsOpen<{ view: DesignView; fittedTo: FittedTo | null; look: DesignLook | undefined }>();

function Surface({ played, tab, name, picksGoTo }: { played: PlayedDesign; tab: DesignTab; name: string; picksGoTo: string | null }) {
  const { play, design, now, problem } = played;
  const isGone = problem === "gone";
  const surface = useRef<HTMLDivElement>(null);
  const drawing = useRef<HTMLDivElement>(null);
  const { renderer, boxesRead, failed, retry } = useRenderer(drawing, tab.designId);
  const [opensDrawn] = useState(renderer !== null);
  const canvas = useCanvasView(surface);
  const { view } = canvas;
  const boxes = useMemo(() => new Map(design && renderer ? renderer.screens(design) : []), [design, renderer, boxesRead]);
  const isEmpty = design !== null && renderer !== null && !boxes.size, canMove = view !== null && boxes.size > 0;
  const percent = canMove ? Math.round(view.zoom * 100) : null;
  const { look } = tab;
  const id = tabId(tab);
  const shownFor = useRef<{ look: DesignLook | undefined } | null>(null);

  useLayoutEffect(() => {
    if (!boxes.size || (shownFor.current && shownFor.current.look === look)) return;
    const left = canvasLeftAt.get(id), stays = left?.look === look ? left : undefined;
    const named = look?.screens.flatMap(({ id }) => boxes.get(id) ?? []) ?? [];
    const first = named.length ? named : [...boxes.values()];
    if (shownFor.current) canvas.fitAll(first);
    else if (stays && !stays.fittedTo) canvas.showView(stays.view);
    else canvas.showAtOnce(stays?.fittedTo ?? { boxes: first });
    shownFor.current = { look };
  });
  useEffect(() => {
    if (view) canvasLeftAt.set(id, { view, fittedTo: canvas.fittedTo.current, look });
  }, [id, view, look]);
  useLayoutEffect(() => {
    if (design && renderer && view) renderer.draw(design, view);
  }, [design, renderer, view]);
  useEffect(() => {
    if (look?.takesFocus) surface.current?.focus({ preventScroll: true });
  }, [look]);

  const fitAll = () => canvas.fitAll([...boxes.values()]);
  const onKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === "+" || event.key === "=") canvas.zoomIn();
    else if (event.key === "-") canvas.zoomOut();
    else if (event.key === "0") fitAll();
    else if (!canvas.panByArrowKey(event)) return;
    event.preventDefault();
  };
  const goToScreenAt = (event: { clientX: number; clientY: number }) => {
    const point = canvas.pointAt(event), box = point && boxes.get(screenAt(boxes, point) ?? "");
    if (box) canvas.goTo(box);
  };

  return (
    <>
      <div
        ref={surface}
        data-canvas-surface
        role="application"
        aria-label={t("design.canvas.surface", { name })}
        tabIndex={0}
        {...canvas.drag}
        onDoubleClick={goToScreenAt}
        onKeyDown={onKeyDown}
        className={cn("@container absolute inset-0 touch-none select-none overflow-hidden focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus", ENDS_SOFTLY, isGone && "opacity-0", canvas.dragging ? "cursor-grabbing" : "cursor-grab")}
      >
        <div ref={drawing} className="size-full" />
        {picksGoTo && play && renderer && view && !isGone && <CanvasPicks surface={surface} design={play.design} renderer={renderer} boxes={boxes} view={view} pointAt={canvas.pointAt} threadId={picksGoTo} />}
        {view && design && [...boxes].map(([id, box]) => {
          const screen = design.nodes[id]?.name, width = box.w * view.zoom;
          return screen && (
            <button
              key={id}
              type="button"
              data-canvas-screen={id}
              onClick={() => canvas.goTo(box)}
              onDoubleClick={(event) => event.stopPropagation()}
              aria-label={t("design.canvas.goTo", { name: screen })}
              title={screen}
              style={{ left: (box.x - view.x) * view.zoom, top: (box.y - view.y) * view.zoom, maxWidth: width }}
              className={cn("absolute -translate-y-full cursor-pointer truncate rounded pb-1.5 text-[13px] leading-[18px] text-ink-secondary hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus", ENDS_SOFTLY, width < NARROWEST_NAME && "pointer-events-none opacity-0 focus-visible:opacity-100")}
            >
              {screen}
            </button>
          );
        })}
        {view && renderer && <WorkerCursors live={played} now={now} view={view} renderer={renderer} withNames />}
      </div>
      {!opensDrawn && <CanvasCover canDraw={Boolean(design && renderer) || failed || problem !== null} />}
      {boxes.size > 0 && <GoneScreens look={look} screens={boxes} />}
      {failed && <Says title={t("design.canvas.undrawable")} onRetry={retry} />}
      {isEmpty && <Says title={t("design.canvas.empty")} />}
      {!failed && !isEmpty && (design || !problem) && (
        <div className={cn("absolute bottom-4 right-3.5 flex h-9 items-center gap-0.5 rounded-full px-1 touch:h-11", ELEVATED_FLOAT, ENDS_SOFTLY, isGone && "pointer-events-none opacity-0")}>
          <button type="button" disabled={!canMove} onClick={canvas.zoomOut} aria-label={t("design.canvas.zoomOut")} title={t("design.canvas.zoomOut")} className={ZOOM_BUTTON}><Icon name="minus" size={14} /></button>
          <button type="button" data-canvas-fit disabled={!canMove} onClick={fitAll} aria-label={percent === null ? t("design.canvas.fitAllShort") : t("design.canvas.fitAll", { percent })} title={t("design.canvas.fitAllShort")} className={cn(ZOOM_BUTTON, "min-w-[46px] tabular-nums")}>{percent !== null && `${percent}%`}</button>
          <button type="button" disabled={!canMove} onClick={canvas.zoomIn} aria-label={t("design.canvas.zoomIn")} title={t("design.canvas.zoomIn")} className={ZOOM_BUTTON}><Icon name="plus" size={14} /></button>
        </div>
      )}
    </>
  );
}

function Opening({ name }: { name: string }) {
  const slow = useElapsed(1000);
  return slow ? <Says title={t("design.canvas.opening", { name })}><WorkingDots /></Says> : null;
}

function Says({ title, children, onRetry }: { title: string; children?: ReactNode; onRetry?: () => void }) {
  return (
    <div role="status" className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center">
      <p className="m-0 text-[15px] font-medium leading-5 text-ink">{title}</p>
      {children && <div className="text-[13px] leading-[18px] text-ink-secondary">{children}</div>}
      {onRetry && <button type="button" onClick={onRetry} className="ui-button pointer-events-auto mt-1">{t("common.tryAgain")}</button>}
    </div>
  );
}
