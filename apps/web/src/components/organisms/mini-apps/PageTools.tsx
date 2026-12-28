import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Crosshair, Maximize2, X } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { addPointedChip } from "@/lib/pointed-chips";
import type { AppDocument, AppPayload } from "../../../../../../packages/shared/app";
import { pointMessage, readPointEvent } from "../../../../../../packages/shared/app-frame/point";
import { AppFrame, type AppFrameHandle } from "./AppFrame";
import { TextButton } from "@/components/atoms/TextButton";
import { IconButton } from "@/components/atoms/IconButton";
import { Button } from "@/components/atoms/Button";

export const PAGE_HEIGHT = { start: 520, cap: 560 } as const;
const FLASH_MS = 2_500;

export function pageVersions(app: AppPayload): { first: number; last: number } {
  const last = app.rev ?? 0;
  return { first: Math.max(0, last - (app.history?.length ?? 0)), last };
}

export function usePageVersion(app: AppPayload): { rev: number; first: number; last: number; latest: boolean; flash: boolean; show(rev: number | null): void } {
  const { first, last } = pageVersions(app);
  const [viewing, setViewing] = useState<number | null>(null);
  const [flash, setFlash] = useState(false);
  const seen = useRef(last);
  useEffect(() => {
    const grew = last > seen.current;
    seen.current = last;
    if (!grew) return undefined;
    setViewing(null);
    setFlash(true);
    const timer = setTimeout(() => setFlash(false), FLASH_MS);
    return () => clearTimeout(timer);
  }, [last]);
  const rev = viewing === null ? last : Math.min(last, Math.max(first, viewing));
  return { rev, first, last, latest: rev === last, flash, show: (next) => setViewing(next === null || next >= last ? null : next) };
}

/** Point mode on whichever frame shows the page. Security: a pick counts only from that frame's own window and only
 * while the person has Point on, so a page cannot fill the composer by itself. */
export function usePagePoint(args: { frame(): HTMLIFrameElement | null | undefined; threadId: string; appId: string; rev: number; title: string; picked(): void }) {
  const [pointing, setPointing] = useState(false);
  const on = useRef(false);
  on.current = pointing;
  const latest = useRef(args);
  latest.current = args;
  const say = useCallback((next: boolean) => latest.current.frame()?.contentWindow?.postMessage(pointMessage(next), "*"), []);
  const set = useCallback((next: boolean) => {
    on.current = next;
    setPointing(next);
    say(next);
  }, [say]);
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const heard = readPointEvent({ source: event.source, data: event.data }, latest.current.frame()?.contentWindow ?? null);
      if (!heard || !on.current) return;
      on.current = false;
      setPointing(false);
      if (heard.kind === "ended") return;
      const { threadId, appId, rev, title, picked } = latest.current;
      addPointedChip(threadId, { appId, rev, title, ...heard.part });
      picked();
      requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>("[data-tour=\"composer\"] textarea")?.focus());
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !on.current) return;
      event.preventDefault();
      set(false);
    };
    window.addEventListener("message", onMessage);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("message", onMessage);
      window.removeEventListener("keydown", onKey);
    };
  }, []);
  return { pointing, toggle: () => set(!on.current), stop: () => { if (on.current) set(false); } };
}

export interface PageToolsProps {
  version: ReturnType<typeof usePageVersion>;
  point: ReturnType<typeof usePagePoint>;
  ready: boolean;
  fullScreen: { open: boolean; toggle(): void };
}

export function PageToolbar({ version, point, ready, fullScreen, className }: PageToolsProps & { className?: string }) {
  const label = version.latest ? t("chat.preview.version", { n: version.rev + 1 }) : t("chat.preview.versionOf", { n: version.rev + 1, count: version.last + 1 });
  return (
    <div data-page-tools className={cn("flex flex-wrap items-center gap-x-1.5 gap-y-2", className)}>
      <div className="flex items-center gap-0.5 text-label text-ink-secondary">
        <IconButton size="row" label={t("chat.preview.older")} disabled={version.rev <= version.first} onClick={() => version.show(version.rev - 1)}><ChevronLeft size={15} className="rtl:rotate-180" /></IconButton>
        <span data-page-version className="min-w-6 text-center tabular-nums">{label}</span>
        <IconButton size="row" label={t("chat.preview.newer")} disabled={version.latest} onClick={() => version.show(version.rev + 1)}><ChevronRight size={15} className="rtl:rotate-180" /></IconButton>
        {!version.latest && <TextButton look="accent" onClick={() => version.show(null)}>{t("chat.preview.latest")}</TextButton>}
        {version.flash && <span role="status" data-page-updated className="ms-1 rounded-full bg-accent/15 px-2 py-px font-medium text-accent-text">{t("chat.preview.updated")}</span>}
      </div>
      <div className="ms-auto flex items-center gap-1">
        <Button size="row" look={point.pointing ? "primary" : "secondary"} icon={<Crosshair />} aria-pressed={point.pointing} onClick={point.toggle} disabled={!ready} title={t("chat.preview.pointHint")}>{t("chat.preview.point")}</Button>
        <IconButton size="row" onClick={fullScreen.toggle} pressed={fullScreen.open}
          label={fullScreen.open ? t("chat.preview.exitFullScreen") : t("chat.preview.fullScreen")}>
          {fullScreen.open ? <X size={16} /> : <Maximize2 size={14} />}
        </IconButton>
      </div>
    </div>
  );
}

export function PageNotes({ point, className }: Pick<PageToolsProps, "point"> & { className?: string }) {
  return point.pointing ? <div className={cn("flex flex-col gap-2", className)}><div role="status" className="px-1 text-label text-ink-secondary">{t("chat.preview.pointHint")}</div></div> : null;
}

export function PageFullScreen(props: PageToolsProps & {
  title: string;
  doc: AppDocument;
  botId: string;
  threadId: string;
  handle: MutableRefObject<AppFrameHandle | null>;
  close(): void;
}) {
  const { point, close } = props;
  const closer = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      if (point.pointing) point.stop();
      else close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [point, close]);
  useEffect(() => { closer.current?.querySelector<HTMLButtonElement>("[aria-pressed=true]")?.focus(); }, []);
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={props.title} data-page-fullscreen={props.doc.messageId}
      className="fixed inset-0 z-50 flex flex-col bg-panel">
      <div ref={closer} className="flex flex-col gap-2 border-b border-transparent px-4 pb-3 pt-[max(0.75rem,var(--caption-top,0px))]">
        <div className="truncate text-lead font-semibold text-ink" title={props.title}><bdi dir="auto">{props.title}</bdi></div>
        <PageToolbar {...props} />
        <PageNotes point={point} />
      </div>
      <div className={cn("relative min-h-0 flex-1 bg-app", point.pointing && "inset-ring-2 inset-ring-accent/60")}>
        <AppFrame doc={props.doc} botId={props.botId} threadId={props.threadId} title={props.title} height={600} handle={props.handle}
          onHeight={() => {}} onProblem={() => {}} onTeardownRequested={close} fill />
      </div>
    </div>,
    document.body,
  );
}
