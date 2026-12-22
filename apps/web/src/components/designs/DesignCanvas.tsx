import { useEffect, useLayoutEffect, useMemo, useRef, type KeyboardEvent, type ReactNode } from "react";
import { useElapsed } from "@/lib/app-loading";
import { cn } from "@/lib/cn";
import { leaveCaretInComposer } from "@/lib/composer-focus";
import { t } from "@/lib/i18n";
import { useStore, type Message } from "@/state/store";
import { useCaptionChrome } from "../DesktopCapabilities";
import { ELEVATED_FLOAT } from "../elevated";
import { Icon } from "../Icon";
import { roundButtonCls } from "../ListRows";
import { WorkingDots } from "../WorkingIndicator";
import { CanvasCover } from "./CanvasCover";
import { CanvasPicks } from "./CanvasPicks";
import { DesignSwitcher } from "./DesignSwitcher";
import { ExportButton } from "./ExportButton";
import { GoneScreens } from "./GoneScreens";
import { screenAt } from "./hit";
import { closeCanvas, type CanvasTarget } from "./open-canvas";
import { useCanvasView } from "./use-canvas-view";
import { usePlayedDesign, type PlayedDesign } from "./use-played-design";
import { useRenderer } from "./use-renderer";
import { whyUnread } from "./why-unread";
import { WorkerCursors } from "./WorkerCursors";

const ENDS_SOFTLY = "transition-opacity duration-200 ease-out motion-reduce:transition-none";
const ZOOM_BUTTON = "flex h-7 min-w-7 cursor-pointer items-center justify-center rounded-full px-1.5 text-[13px] text-ink-secondary hover:bg-ink/[0.06] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus touch:h-9 touch:min-w-9";

export function DesignCanvas({ target }: { target: CanvasTarget }) {
  const { state } = useStore();
  const { noDragStyle } = useCaptionChrome();
  const chat = state.bots.find((bot) => bot.id === target.openedFromChatId);
  const played = usePlayedDesign(target.botId, target.designId, latestRevision(chat?.messages, target));
  const { design, problem, reason, retry } = played;
  const name = played.name ?? target.name;
  return (
    <section
      data-design-canvas
      aria-label={t("design.canvas.label", { name })}
      onMouseDown={leaveCaretInComposer}
      style={noDragStyle}
      className="relative flex min-w-0 flex-1 overflow-hidden bg-canvas text-ink"
    >
      <div data-canvas-bar className="pointer-events-none absolute inset-x-0 z-10 top-0 flex items-center gap-2 p-3 max-md:pl-[var(--narrow-button-x,0.75rem)]">
        <button type="button" onClick={closeCanvas} aria-label={t("design.canvas.close")} title={t("design.canvas.close")} className={cn(roundButtonCls, "pointer-events-auto")}>
          <Icon name="close" size={16} />
        </button>
        <DesignSwitcher target={target} name={name} />
        <ExportButton botId={target.botId} designId={target.designId} played={played} />
      </div>
      <Surface key={target.designId} played={played} target={target} name={name} picksGoTo={chat?.id === target.botId ? chat.threadId : null} />
      {problem === "gone" && <Says title={t("design.canvas.gone")}>{t("design.canvas.goneHint")}</Says>}
      {problem === "unread" && !design && <Says title={t("design.canvas.unread", { name })} onRetry={retry}>{whyUnread(state.bots.find((bot) => bot.id === target.botId), reason)}</Says>}
      {!problem && !design && <Opening key={target.designId} name={name} />}
    </section>
  );
}

function latestRevision(messages: Message[] | undefined, { designId, revision }: CanvasTarget): number {
  return Math.max(revision, ...(messages ?? []).map(({ design }) => (design?.designId === designId ? design.revision : 0)));
}

function Surface({ played, target, name, picksGoTo }: { played: PlayedDesign; target: CanvasTarget; name: string; picksGoTo: string | null }) {
  const { play, design, now, problem } = played;
  const isGone = problem === "gone";
  const surface = useRef<HTMLDivElement>(null);
  const drawing = useRef<HTMLCanvasElement>(null);
  const { renderer, boxesRead, failed, retry } = useRenderer(drawing);
  const canvas = useCanvasView(surface);
  const { view } = canvas;
  const boxes = useMemo(() => new Map(design && renderer ? renderer.screens(design) : []), [design, renderer, boxesRead]);
  const lookedAt = useRef<CanvasTarget | null>(null);

  useLayoutEffect(() => {
    if (!boxes.size || lookedAt.current === target) return;
    const named = target.screensToShowFirst.flatMap(({ id }) => boxes.get(id) ?? []);
    const first = named.length ? named : [...boxes.values()];
    if (lookedAt.current) canvas.fitAll(first);
    else canvas.showAtOnce(first);
    lookedAt.current = target;
  });
  useLayoutEffect(() => {
    if (design && renderer && view) renderer.draw(design, view);
  }, [design, renderer, view]);
  useEffect(() => {
    if (target.returnFocusTo) surface.current?.focus({ preventScroll: true });
  }, [target]);

  const fitAll = () => canvas.fitAll([...boxes.values()]);
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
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
        className={cn("absolute inset-0 touch-none select-none overflow-hidden focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus", ENDS_SOFTLY, isGone && "opacity-0", canvas.dragging ? "cursor-grabbing" : "cursor-grab")}
      >
        <canvas ref={drawing} aria-hidden="true" className="block size-full" />
        {picksGoTo && play && renderer && view && !isGone && <CanvasPicks surface={surface} design={play.design} renderer={renderer} boxes={boxes} view={view} pointAt={canvas.pointAt} threadId={picksGoTo} />}
        {view && design && [...boxes].map(([id, box]) => {
          const screen = design.nodes[id]?.name;
          return screen && (
            <button
              key={id}
              type="button"
              data-canvas-screen={id}
              onClick={() => canvas.goTo(box)}
              onDoubleClick={(event) => event.stopPropagation()}
              aria-label={t("design.canvas.goTo", { name: screen })}
              title={screen}
              style={{ left: (box.x - view.x) * view.zoom, top: (box.y - view.y) * view.zoom, maxWidth: Math.max(24, box.w * view.zoom) }}
              className="absolute -translate-y-full cursor-pointer truncate rounded pb-1.5 text-[13px] leading-[18px] text-ink-secondary hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            >
              {screen}
            </button>
          );
        })}
        {view && renderer && <WorkerCursors live={played} now={now} view={view} renderer={renderer} withNames />}
      </div>
      <CanvasCover canDraw={Boolean(design && renderer) || failed || problem !== null} />
      {boxes.size > 0 && <GoneScreens target={target} screens={boxes} />}
      {failed && <Says title={t("design.canvas.undrawable")} onRetry={retry} />}
      {design && renderer && !boxes.size && <Says title={t("design.canvas.empty")} />}
      {view && boxes.size > 0 && (
        <div className={cn("absolute bottom-4 right-3.5 flex h-9 items-center gap-0.5 rounded-full px-1 touch:h-11", ELEVATED_FLOAT, ENDS_SOFTLY, isGone ? "pointer-events-none opacity-0" : "animate-fade-in")}>
          <button type="button" onClick={canvas.zoomOut} aria-label={t("design.canvas.zoomOut")} title={t("design.canvas.zoomOut")} className={ZOOM_BUTTON}><Icon name="minus" size={14} /></button>
          <button type="button" data-canvas-fit onClick={fitAll} aria-label={t("design.canvas.fitAll", { percent: Math.round(view.zoom * 100) })} title={t("design.canvas.fitAllShort")} className={cn(ZOOM_BUTTON, "min-w-[46px] tabular-nums")}>{Math.round(view.zoom * 100)}%</button>
          <button type="button" onClick={canvas.zoomIn} aria-label={t("design.canvas.zoomIn")} title={t("design.canvas.zoomIn")} className={ZOOM_BUTTON}><Icon name="plus" size={14} /></button>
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
