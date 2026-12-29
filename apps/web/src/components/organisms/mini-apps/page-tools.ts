import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { addPointedChip } from "@/lib/pointed-chips";
import type { AppPayload } from "../../../../../../packages/shared/app";
import { pointMessage, readPointEvent } from "../../../../../../packages/shared/app-frame/point";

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

/** Security: a pick counts only from that frame's own window and only
 * while the person has Point on, so a page cannot fill the composer by itself. */
export function usePagePoint(args: { frame(): HTMLIFrameElement | null | undefined; threadId: string; appId: string; rev: number; title: string; picked(): void }) {
  const [pointing, setPointing] = useState(false);
  const on = useRef(false);
  on.current = pointing;
  const latest = useRef(args);
  latest.current = args;
  const armed = useRef<Window | null>(null);
  const set = useCallback((next: boolean) => {
    on.current = next;
    setPointing(next);
    if (next) armed.current = latest.current.frame()?.contentWindow ?? null;
    armed.current?.postMessage(pointMessage(next), "*");
  }, []);
  useLayoutEffect(() => () => { if (on.current) set(false); }, [args.rev, set]);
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
