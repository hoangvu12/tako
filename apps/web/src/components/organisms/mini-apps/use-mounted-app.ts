import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { t } from "@/lib/i18n";
import { useAppPage } from "@/state/server-data/app-pages";
import { useStore } from "@/state/store";
import { appBlockedText, type AppDocument, type AppPayload } from "../../../../../../packages/shared/app";
import type { AppFrameHandle, AppFrameProblem } from "./AppFrame";
import { APP_POOL_LIMITS, useAppPoolSlot, type AppPool } from "./app-pool";
import { useAppHeight } from "./use-app-height";

function useAutoMount(botId: string, threadId: string, messageId: string): boolean {
  const { state } = useStore();
  const bot = state?.bots?.find((candidate) => candidate.id === botId);
  const messages = bot && bot.threadId === threadId ? bot.messages : undefined;
  const newest = useMemo(() => {
    if (!messages) return null;
    const ids = messages.filter((message) => message.app).map((message) => message.id);
    return new Set(ids.slice(-APP_POOL_LIMITS.autoMountNewest));
  }, [messages]);
  return !newest || newest.has(messageId) || !messages?.some((message) => message.id === messageId);
}

export function useMountedApp<Start extends number | undefined>({ botId, threadId, messageId, payload, start, keepsOldUntilDrawn = false, pool }: {
  botId: string;
  threadId: string;
  messageId: string;
  payload: AppPayload;
  start: Start;
  keepsOldUntilDrawn?: boolean;
  pool?: AppPool;
}) {
  const { dispatch } = useStore();
  const row = useRef<HTMLDivElement | null>(null);
  const frame = useRef<AppFrameHandle | null>(null);
  const [height, onHeight] = useAppHeight(messageId, row, payload, start);
  const [isClosed, setClosed] = useState(false);
  const [mounted, setMounted] = useState<{ key: number; doc: AppDocument } | null>(null);
  const [isReloading, setReloading] = useState(false);
  const [problem, onProblem] = useState<AppFrameProblem | null>(null);
  const isHere = useRef(true);
  useEffect(() => {
    isHere.current = true;
    return () => { isHere.current = false; };
  }, []);

  const auto = useAutoMount(botId, threadId, messageId) && !isClosed && Boolean(payload.doc);
  const evict = useCallback(async () => {
    await frame.current?.teardown();
    frame.current = null;
  }, []);
  const slot = useAppPoolSlot({ key: `${threadId}:${messageId}`, target: row, auto, evict, ...(pool ? { pool } : {}) });

  const { page: newest, failure, askAgain } = useAppPage(slot.live && payload.doc
    ? { threadId, messageId, source: payload.source, doc: payload.doc } : null);
  useEffect(() => {
    if (!slot.live) setMounted(null);
    if (!slot.live || !newest || isReloading) return;
    let isWanted = true;
    void (async () => {
      if (frame.current && !keepsOldUntilDrawn) await evict();
      if (!isWanted) return;
      onProblem(null);
      setMounted((last) => ({ key: (last?.key ?? 0) + 1, doc: newest }));
    })();
    return () => { isWanted = false; };
  }, [slot.live, newest, isReloading, evict]);

  const { live, open, close } = slot;
  const reload = useCallback(() => {
    onProblem(null);
    setClosed(false);
    if (!live) return open();
    setReloading(true);
    void askAgain().finally(() => setReloading(false));
  }, [live, open, askAgain]);

  const onTeardownRequested = useCallback(() => {
    void evict().then(() => {
      if (!isHere.current) return;
      setClosed(true);
      close();
    });
  }, [evict, close]);

  const current = live && payload.doc ? mounted : null;
  const serverName = payload.mcp?.serverTitle || payload.mcp?.server;
  const signIn = { label: t("app.strip.signInAction"), onClick: () => dispatch({ type: "togglePlugins", open: true, surface: "mcp" }) };
  const offline = { text: t("app.strip.offline"), action: { label: t("app.strip.retry"), onClick: reload } };
  const trouble = ((): { text: string; action?: { label: string; onClick(): void } } | null => {
    if (problem?.kind === "sign-in") return { text: t("app.strip.signIn", { server: serverName || problem.server }), action: signIn };
    if (problem?.kind === "offline") return offline;
    if (problem?.kind === "blocked") return { text: problem.text || appBlockedText(problem.reason, serverName) };
    if (failure) return failure.offline ? offline : { text: failure.error };
    const blocked = current?.doc.blocked;
    if (blocked) return blocked.reason === "signed-out" ? { text: blocked.text, action: signIn } : { text: blocked.text };
    return payload.blocked ? { text: appBlockedText(payload.blocked, serverName) } : null;
  })();
  const isUnavailable = !payload.doc || Boolean(!current && failure && !failure.offline);
  const state = isClosed ? "collapsed" : current ? "live" : isUnavailable ? "unavailable" : live ? "loading" : "idle";

  return { row, frame, height, onHeight, onProblem, onTeardownRequested, current, state, opensByItself: auto, failure, isReloading, reload, trouble } as const;
}
