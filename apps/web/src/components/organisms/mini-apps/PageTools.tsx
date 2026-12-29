import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Crosshair, Info, X } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { addPointedChip } from "@/lib/pointed-chips";
import type { AppDocument, AppPayload } from "../../../../../../packages/shared/app";
import { pointMessage, readPointEvent } from "../../../../../../packages/shared/app-frame/point";
import { useAppPage } from "@/state/server-data/app-pages";
import { Window } from "@/components/molecules/Window";
import { AppInfo, AppStrip } from "./AppChrome";
import { AppFrame, type AppFrameHandle } from "./AppFrame";
import { TextButton } from "@/components/atoms/TextButton";
import { IconButton } from "@/components/atoms/IconButton";
import { Button } from "@/components/atoms/Button";

const FLASH_MS = 2_500;

export function pageVersions(app: AppPayload): { first: number; last: number } {
  const last = app.rev ?? 0;
  return { first: Math.max(0, last - (app.history?.length ?? 0)), last };
}

export function usePageVersion(app: AppPayload): { rev: number; first: number; last: number; latest: boolean; show(rev: number | null): void } {
  const { first, last } = pageVersions(app);
  const [viewing, setViewing] = useState<number | null>(null);
  useEffect(() => setViewing(null), [last]);
  const rev = viewing === null ? last : Math.min(last, Math.max(first, viewing));
  return { rev, first, last, latest: rev === last, show: (next) => setViewing(next === null || next >= last ? null : next) };
}

export function usePageUpdated(rev: number): boolean {
  const [isUpdated, setUpdated] = useState(false);
  const seen = useRef(rev);
  useEffect(() => {
    const grew = rev > seen.current;
    seen.current = rev;
    if (!grew) return undefined;
    setUpdated(true);
    const timer = setTimeout(() => setUpdated(false), FLASH_MS);
    return () => clearTimeout(timer);
  }, [rev]);
  return isUpdated;
}

/** Security: a pick counts only from that frame's own window and only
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

export function PageFullScreen({ payload, madeBy, newest, botId, threadId, close }: {
  payload: AppPayload;
  madeBy: string;
  newest: AppDocument;
  botId: string;
  threadId: string;
  close(): void;
}) {
  const { messageId } = newest;
  const version = usePageVersion(payload);
  const { page: asked, failure } = useAppPage({ threadId, messageId, source: "html", doc: payload.doc, ...(version.latest ? {} : { olderRev: version.rev }) });
  const [doc, setDoc] = useState(newest);
  useEffect(() => { if (asked) setDoc(asked); }, [asked]);
  const frame = useRef<AppFrameHandle | null>(null);
  const point = usePagePoint({ frame: () => frame.current?.iframe, threadId, appId: messageId, rev: doc.rev, title: payload.title, picked: close });
  const infoId = `${useId()}-info`;
  const [infoOpen, setInfoOpen] = useState(false);
  const label = version.latest ? t("chat.preview.version", { n: version.rev + 1 }) : t("chat.preview.versionOf", { n: version.rev + 1, count: version.last + 1 });
  return (
    <Window size="screen" aria-label={payload.title} data-page-fullscreen={messageId} onClose={close} onEscape={() => (point.pointing ? point.stop() : close())} className="bg-panel">
      <div className="flex flex-col gap-2 px-4 pb-3 pt-[max(0.75rem,var(--caption-top,0px))]">
        <div className="min-w-0">
          <div className="truncate text-lead font-semibold text-ink" title={payload.title}><bdi dir="auto">{payload.title}</bdi></div>
          <div dir="auto" className="truncate text-label text-ink-secondary">{madeBy}</div>
        </div>
        <div data-page-tools className="flex flex-wrap items-center gap-x-1.5 gap-y-2">
          <div className="flex items-center gap-0.5 text-label text-ink-secondary">
            <IconButton size="row" label={t("chat.preview.older")} disabled={version.rev <= version.first} onClick={() => version.show(version.rev - 1)}><ChevronLeft size={15} className="rtl:rotate-180" /></IconButton>
            <span data-page-version className="min-w-6 text-center tabular-nums">{label}</span>
            <IconButton size="row" label={t("chat.preview.newer")} disabled={version.latest} onClick={() => version.show(version.rev + 1)}><ChevronRight size={15} className="rtl:rotate-180" /></IconButton>
            {!version.latest && <TextButton look="accent" onClick={() => version.show(null)}>{t("chat.preview.latest")}</TextButton>}
          </div>
          <div className="ms-auto flex items-center gap-1">
            <Button size="row" look={point.pointing ? "primary" : "secondary"} icon={<Crosshair />} aria-pressed={point.pointing} onClick={point.toggle} title={t("chat.preview.pointHint")}>{t("chat.preview.point")}</Button>
            <IconButton size="row" label={t("app.info")} aria-expanded={infoOpen} aria-controls={infoId} onClick={() => setInfoOpen((open) => !open)}><Info size={15} /></IconButton>
            <IconButton size="row" onClick={close} data-autofocus="" label={t("chat.preview.exitFullScreen")}><X size={16} /></IconButton>
          </div>
        </div>
        {point.pointing && <div role="status" className="text-label text-ink-secondary">{t("chat.preview.pointHint")}</div>}
        {infoOpen && <AppInfo id={infoId} network={payload.network} bytes={payload.bytes} />}
        {failure && <AppStrip text={failure.offline ? t("app.strip.offline") : failure.error} />}
      </div>
      <div className={cn("relative min-h-0 flex-1 bg-app", point.pointing && "inset-ring-2 inset-ring-accent/60")}>
        <AppFrame key={doc.rev} doc={doc} botId={botId} threadId={threadId} title={payload.title} height={600} handle={frame}
          onHeight={() => {}} onProblem={() => {}} onTeardownRequested={close} fill />
      </div>
    </Window>
  );
}
