// EventSource hides SSE comment keepalives
import type { BotThreadsFrame, ServerFrame } from "../../../../packages/shared/wire";
import { asleepAnswer, BACKGROUND_HEADERS, cloudAsleep, markCloudAsleep, noteCloudAwake, onCloudPower, sleepingFrame } from "./cloud-power";
import { recordBotTextMessage, recordRuntimeEvent } from "./voice-latency-probe";
import { noteTurnEvent } from "@/state/turn-status"; import { noteContextEvent } from "@/state/live-context";
import { noteReplyEvent, noteReplyLanded, noteReplyMissed } from "@/state/live-reply";
import { saidOnACall } from "@/lib/hidden-chat-line";
import { onServerMachine } from "@/lib/server-machine";

export const LIVE_EVENTS_PATH = "/api/events";
export const LIVE_EVENTS_STALE_MS = 40_000;
export const LIVE_EVENTS_RETRY_MIN_MS = 500;
export const LIVE_EVENTS_RETRY_MAX_MS = 10_000;
const LIVE_EVENTS_FRESH_LOSS_MS = 60_000;
const LIVE_EVENTS_FRESH_LOSS_RETRY_MAX_MS = 2_000;
export const LIVE_EVENTS_RESUME_SILENT_MS = 15_000;
/** A WKWebView fetch made just after a resume or a network change can stay pending with no answer and no error. */
export const LIVE_EVENTS_OPEN_MS = 8_000;
export const LIVE_EVENTS_KICK_AFTER_MS = 3_000;
export const LIVE_EVENTS_PING_OVERDUE_MS = 18_000;
export const LIVE_EVENTS_ANSWER_WAIT_MS = 5_000;

export interface LiveFrame {
  kind: string;
  cursor?: string;
  resumed?: boolean;
  event?: unknown;
}

interface LiveMessageEvent {
  data: string;
  lastEventId?: string;
}

export interface LiveEventSourceLike {
  onopen: (() => void) | null;
  onerror: (() => void) | null;
  onmessage: ((event: LiveMessageEvent) => void) | null;
  close: () => void;
}

interface ListenerTarget {
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener: (type: string, listener: () => void) => void;
}

export interface LiveEventsPlatform {
  createEventSource: (url: string) => LiveEventSourceLike;
  windowTarget?: ListenerTarget;
  documentTarget?: ListenerTarget;
  isVisible: () => boolean;
  isOnline: () => boolean;
  now: () => number;
  random?: () => number;
  cloudAnswers?: () => Promise<boolean>;
}

export const CLOUD_AWAKE_CHECK_MS = 30_000;

export interface LiveEventsHandlers {
  onFrame: (frame: LiveFrame) => void;
  onSnapshotRequired: () => Promise<boolean>;
  onOpen?: () => void;
  onError?: () => void;
  changedThreads?: boolean;
  since?: string | null;
  staleMs?: number;
  retryMinMs?: number;
  retryMaxMs?: number;
}

export function liveEventsUrl(options?: { since?: string | null; screens?: boolean; changedThreads?: boolean }): string {
  const params = new URLSearchParams();
  if (options?.since) params.set("since", options.since);
  if (options?.screens === false) params.set("screens", "off");
  if (options?.changedThreads) params.set("threads", "changed");
  const query = params.toString();
  return query ? `${LIVE_EVENTS_PATH}?${query}` : LIVE_EVENTS_PATH;
}

export type PageFrame = ServerFrame | BotThreadsFrame;

export interface LiveFrameListener {
  onFrame: (frame: PageFrame) => void;
  onMissedFrames?: () => void;
  screens?: boolean;
}

const liveFrameListeners = new Set<LiveFrameListener>();
const screenWishListeners = new Set<() => void>();
const retryListeners = new Set<(redial: boolean) => void>();
const openListeners = new Set<() => void>();
let lastLiveAt: number | null = null;

export function liveEventsHeardAt(): number | null {
  return lastLiveAt;
}

export function onLiveEventsOpen(listener: () => void): () => void {
  openListeners.add(listener);
  return () => { openListeners.delete(listener); };
}

export function retryLiveEventsNow(options: { redial?: boolean } = {}): void {
  for (const retry of retryListeners) retry(options.redial === true);
}
const screensWanted = () => [...liveFrameListeners].some((listener) => listener.screens);

export function listenLiveFrames(listener: LiveFrameListener): () => void {
  const before = screensWanted();
  liveFrameListeners.add(listener);
  if (screensWanted() !== before) for (const changed of screenWishListeners) changed();
  return () => {
    const wanted = screensWanted();
    liveFrameListeners.delete(listener);
    if (screensWanted() !== wanted) for (const changed of screenWishListeners) changed();
  };
}

export function withoutScreenPixels(frame: PageFrame): PageFrame {
  if (frame.kind !== "screen") return frame;
  const { png: _png, ...rest } = frame;
  return { ...rest, png: "" };
}

export function publishLiveFrame(frame: PageFrame): void {
  for (const listener of liveFrameListeners) listener.onFrame(frame);
}

export function publishMissedFrames(): void {
  for (const listener of liveFrameListeners) listener.onMissedFrames?.();
}

export function isLivePing(frame: Pick<LiveFrame, "kind">): boolean {
  return frame.kind === "ping";
}

export function shouldReconnectLiveEvents(
  lastHeardAt: number,
  now: number,
  staleMs = LIVE_EVENTS_STALE_MS,
): boolean {
  return now < lastHeardAt || now - lastHeardAt >= staleMs;
}

function parseLiveFrame(data: string): LiveFrame | null {
  let value: unknown;
  try {
    value = JSON.parse(data);
  } catch {
    return null;
  }
  if (!value || Array.isArray(value) || Object(value) !== value) return null;
  const candidate = value as {
    kind?: unknown;
    cursor?: unknown;
    resumed?: unknown;
    event?: unknown;
  };
  if (candidate.kind !== String(candidate.kind)) return null;
  if (candidate.cursor !== undefined && candidate.cursor !== String(candidate.cursor)) return null;
  if (candidate.resumed !== undefined && candidate.resumed !== Boolean(candidate.resumed)) return null;
  return candidate as LiveFrame;
}

const cursorSeq = (cursor = "") => Number(cursor.split(":")[1]);

function tapLiveFrame(frame: ServerFrame, replayed: boolean): void {
  if (frame.kind === "runtime") {
    noteTurnEvent(frame.event);
    noteReplyEvent(frame.event);
    noteContextEvent(frame.event);
    recordRuntimeEvent(frame.event);
  } else if (frame.kind === "message" && frame.message?.role === "bot" && frame.message?.kind === "text" && !saidOnACall(frame.message)) {
    noteReplyLanded(frame.threadId, frame.message.id);
    if (replayed) noteReplyMissed(frame.message.id);
    recordBotTextMessage(frame.message, frame.threadId);
  }
}

function browserPlatform(overrides: Partial<LiveEventsPlatform>): LiveEventsPlatform | null {
  const NativeEventSource = globalThis.EventSource;
  const createEventSource =
    overrides.createEventSource ??
    (!NativeEventSource
      ? undefined
      : (url: string) => {
          const native = new NativeEventSource(url);
          const adapter: LiveEventSourceLike = {
            onopen: null,
            onerror: null,
            onmessage: null,
            close: () => native.close(),
          };
          native.onopen = () => adapter.onopen?.();
          native.onerror = () => adapter.onerror?.();
          native.onmessage = (event) => adapter.onmessage?.(event);
          return adapter;
        });
  if (!createEventSource) return null;

  const browserWindow = globalThis.window;
  const browserDocument = globalThis.document;
  return {
    createEventSource,
    windowTarget:
      overrides.windowTarget ??
      (browserWindow
        ? {
            addEventListener: (type, listener) => browserWindow.addEventListener(type, listener),
            removeEventListener: (type, listener) => browserWindow.removeEventListener(type, listener),
          }
        : undefined),
    documentTarget:
      overrides.documentTarget ??
      (browserDocument
        ? {
            addEventListener: (type, listener) => browserDocument.addEventListener(type, listener),
            removeEventListener: (type, listener) => browserDocument.removeEventListener(type, listener),
          }
        : undefined),
    isVisible:
      overrides.isVisible ?? (() => !browserDocument || browserDocument.visibilityState === "visible"),
    isOnline: overrides.isOnline ?? (() => onServerMachine() || globalThis.navigator?.onLine !== false),
    now: overrides.now ?? Date.now,
    random: overrides.random,
    cloudAnswers: overrides.cloudAnswers ?? (() => fetch("/api/health", { cache: "no-store", headers: BACKGROUND_HEADERS, signal: AbortSignal.timeout(LIVE_EVENTS_ANSWER_WAIT_MS) })
      .then((response) => { void response.body?.cancel().catch(() => {}); return response.ok && !asleepAnswer(response); }, () => false)),
  };
}

export function openLiveEvents(
  handlers: LiveEventsHandlers,
  platformOverrides: Partial<LiveEventsPlatform> = {},
): () => void {
  const platform = browserPlatform(platformOverrides);
  if (!platform) {
    handlers.onError?.();
    return () => {};
  }

  const staleMs = handlers.staleMs ?? LIVE_EVENTS_STALE_MS;
  const retryMinMs = Math.max(1, handlers.retryMinMs ?? LIVE_EVENTS_RETRY_MIN_MS);
  const retryMaxMs = Math.max(retryMinMs, handlers.retryMaxMs ?? LIVE_EVENTS_RETRY_MAX_MS);
  const staleCheckMs = Math.min(10_000, Math.max(250, staleMs / 2));

  let stopped = false;
  let source: LiveEventSourceLike | null = null;
  let sourceScreens = screensWanted();
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let retryAttempt = 0;
  let lostAt: number | null = null;
  let helloTimer: ReturnType<typeof setTimeout> | null = null;
  let unansweredDials = 0;
  let dialedAt = 0;
  let heardHello = false;
  let wasLive = false;
  let cursor: string | null = handlers.since ?? null;
  let lastHeardAt = platform.now();
  let hiddenAt: number | null = platform.isVisible() ? null : platform.now();
  let snapshotGeneration = 0;
  let pendingSnapshot: {
    generation: number;
    source: LiveEventSourceLike;
    boundaryCursor: string | null;
    newestFrameCursor: string | null;
  } | null = null;

  const clearRetry = () => {
    if (retryTimer === null) return;
    clearTimeout(retryTimer);
    retryTimer = null;
  };

  const clearHelloWait = () => {
    if (helloTimer === null) return;
    clearTimeout(helloTimer);
    helloTimer = null;
  };

  let pingWatch: ReturnType<typeof setTimeout> | null = null;
  let askingPlace = false;
  const clearPingWatch = () => {
    if (pingWatch === null) return;
    clearTimeout(pingWatch);
    pingWatch = null;
  };
  let pingOverdue: () => void;
  const watchPing = () => {
    if (stopped || pingWatch !== null || !source || !heardHello) return;
    pingWatch = setTimeout(() => {
      pingWatch = null;
      pingOverdue();
    }, Math.max(0, lastHeardAt + LIVE_EVENTS_PING_OVERDUE_MS - platform.now()));
  };

  const closeSource = () => {
    const current = source;
    source = null;
    clearHelloWait();
    clearPingWatch();
    if (!current) return;
    if (pendingSnapshot?.source === current) {
      snapshotGeneration += 1;
      pendingSnapshot = null;
    }
    current.onopen = null;
    current.onerror = null;
    current.onmessage = null;
    current.close();
  };

  const mayReconnectUnprompted = () => platform.isOnline() && platform.isVisible() && !cloudAsleep();

  let connect: () => void;
  const scheduleReconnect = () => {
    lostAt ??= platform.now();
    if (stopped || retryTimer !== null || !mayReconnectUnprompted()) return;
    const exponent = Math.min(retryAttempt, 20);
    const longestMs = Math.abs(platform.now() - lostAt) < LIVE_EVENTS_FRESH_LOSS_MS ? Math.min(retryMaxMs, LIVE_EVENTS_FRESH_LOSS_RETRY_MAX_MS) : retryMaxMs;
    const delay = Math.round(Math.min(longestMs, retryMinMs * 2 ** exponent) * (0.5 + (platform.random ?? Math.random)() / 2));
    retryAttempt += 1;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (!platform.isVisible()) return;
      connect();
    }, delay);
  };

  const connectionLost = (current: LiveEventSourceLike) => {
    if (stopped || source !== current) return;
    closeSource();
    handlers.onError?.();
    scheduleReconnect();
  };

  connect = () => {
    if (stopped || source || !platform.isOnline() || cloudAsleep()) return;
    let current: LiveEventSourceLike;
    try {
      sourceScreens = screensWanted();
      current = platform.createEventSource(liveEventsUrl({ since: cursor, screens: sourceScreens, changedThreads: handlers.changedThreads }));
    } catch {
      handlers.onError?.();
      scheduleReconnect();
      return;
    }

    source = current;
    lastHeardAt = dialedAt = platform.now();
    heardHello = false;
    let replayedUpTo = 0;
    helloTimer = setTimeout(() => {
      helloTimer = null;
      unansweredDials += 1;
      connectionLost(current);
    }, Math.min(staleMs, LIVE_EVENTS_OPEN_MS * 2 ** Math.min(unansweredDials, 4)));
    current.onopen = () => {
      if (stopped || source !== current) return;
      lastHeardAt = platform.now();
      handlers.onOpen?.();
      lastLiveAt = Date.now();
      for (const listener of openListeners) listener();
    };
    current.onerror = () => connectionLost(current);
    current.onmessage = (event) => {
      if (stopped || source !== current) return;
      lastHeardAt = platform.now();
      lastLiveAt = Date.now();
      if (!heardHello) {
        heardHello = true;
        unansweredDials = 0;
        clearHelloWait();
      }
      watchPing();

      const frame = parseLiveFrame(event.data);
      if (!frame) return;

      if (isLivePing(frame)) {
        retryAttempt = 0;
        lostAt = null;
        return;
      }

      if (frame.kind === "hello") {
        retryAttempt = 0;
        lostAt = null;
        if (frame.resumed && wasLive) replayedUpTo = cursorSeq(frame.cursor);
        wasLive = true;
        if (frame.resumed === false) {
          const generation = ++snapshotGeneration;
          pendingSnapshot = {
            generation,
            source: current,
            boundaryCursor: frame.cursor || null,
            newestFrameCursor: null,
          };
          void (async () => {
            let loaded = false;
            try {
              loaded = await handlers.onSnapshotRequired();
            } catch {
              loaded = false;
            }
            const pending = pendingSnapshot;
            if (
              stopped ||
              source !== current ||
              !pending ||
              pending.generation !== generation
            ) {
              return;
            }
            if (!loaded) {
              pendingSnapshot = null;
              connectionLost(current);
              return;
            }
            cursor = pending.newestFrameCursor ?? pending.boundaryCursor;
            pendingSnapshot = null;
            onScreenWish();
          })();
        }
      } else if (event.lastEventId) {
        if (pendingSnapshot?.source === current) {
          pendingSnapshot.newestFrameCursor = event.lastEventId;
        } else {
          cursor = event.lastEventId;
        }
      }

      if (sleepingFrame(frame as LiveFrame & { state?: unknown })) {
        clearRetry();
        closeSource();
        markCloudAsleep();
        return;
      }

      if (frame.kind !== "hello") {
        tapLiveFrame(frame as ServerFrame, cursorSeq(event.lastEventId) <= replayedUpTo);
        handlers.onFrame(frame);
      }
    };
  };

  pingOverdue = () => {
    const current = source;
    if (stopped || !current || !heardHello) return;
    if (platform.now() - lastHeardAt < LIVE_EVENTS_PING_OVERDUE_MS) { watchPing(); return; }
    if (askingPlace || !platform.cloudAnswers || !mayReconnectUnprompted()) return;
    askingPlace = true;
    void platform.cloudAnswers().then((answers) => answers, () => false).then((answers) => {
      askingPlace = false;
      if (answers && !stopped && source === current && platform.now() - lastHeardAt >= LIVE_EVENTS_PING_OVERDUE_MS) reconnectNow(true);
    });
  };

  const reconnectNow = (reportDisconnect: boolean) => {
    if (stopped || !platform.isOnline()) return;
    clearRetry();
    if (source) {
      closeSource();
      if (reportDisconnect) handlers.onError?.();
    }
    connect();
  };

  const recover = () => {
    if (stopped || !mayReconnectUnprompted()) return;
    if (!source || shouldReconnectLiveEvents(lastHeardAt, platform.now(), staleMs)) {
      reconnectNow(source !== null);
    }
  };
  const onOnline = () => recover();
  const onFocus = () => {
    if (platform.isVisible()) recover();
  };
  const onVisibilityChange = () => {
    if (!platform.isVisible()) { hiddenAt ??= platform.now(); return; }
    const silentSince = hiddenAt;
    hiddenAt = null;
    if (source && silentSince !== null && lastHeardAt <= silentSince && platform.now() - silentSince >= LIVE_EVENTS_RESUME_SILENT_MS
      && platform.isOnline() && !cloudAsleep()) reconnectNow(true);
    else recover();
  };

  // a page frozen in the back/forward cache keeps its open stream, one of the browser's six connections to this host
  const onPageHide = () => { clearRetry(); closeSource(); };
  const onPageShow = () => recover();

  const onScreenWish = () => queueMicrotask(() => {
    if (source && cursor && !pendingSnapshot && screensWanted() !== sourceScreens) reconnectNow(false);
  });
  screenWishListeners.add(onScreenWish);
  const onRetryNow = (redial: boolean) => {
    if (stopped || !platform.isOnline() || cloudAsleep()) return;
    retryAttempt = 0;
    if (redial) reconnectNow(false);
    else if (!source || shouldReconnectLiveEvents(lastHeardAt, platform.now(), staleMs)
      || (!heardHello && platform.now() - dialedAt >= LIVE_EVENTS_KICK_AFTER_MS)) reconnectNow(source !== null);
  };
  retryListeners.add(onRetryNow);
  connect();
  const staleTimer = setInterval(recover, staleCheckMs);
  const stopPower = onCloudPower((asleep) => { if (!asleep) reconnectNow(false); });
  let checking = false;
  const awakeCheck = setInterval(() => {
    if (stopped || checking || !cloudAsleep() || !platform.isVisible() || !platform.isOnline() || !platform.cloudAnswers) return;
    checking = true;
    void platform.cloudAnswers().then((up) => { if (up && !stopped) noteCloudAwake(); }, () => {}).finally(() => { checking = false; });
  }, CLOUD_AWAKE_CHECK_MS);
  platform.windowTarget?.addEventListener("online", onOnline);
  platform.windowTarget?.addEventListener("focus", onFocus);
  platform.windowTarget?.addEventListener("pagehide", onPageHide);
  platform.windowTarget?.addEventListener("pageshow", onPageShow);
  platform.documentTarget?.addEventListener("visibilitychange", onVisibilityChange);

  return () => {
    if (stopped) return;
    stopped = true;
    screenWishListeners.delete(onScreenWish);
    retryListeners.delete(onRetryNow);
    stopPower();
    clearInterval(staleTimer);
    clearInterval(awakeCheck);
    clearRetry();
    closeSource();
    platform.windowTarget?.removeEventListener("online", onOnline);
    platform.windowTarget?.removeEventListener("focus", onFocus);
    platform.windowTarget?.removeEventListener("pagehide", onPageHide);
    platform.windowTarget?.removeEventListener("pageshow", onPageShow);
    platform.documentTarget?.removeEventListener("visibilitychange", onVisibilityChange);
  };
}
