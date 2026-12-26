import type { Bot, BotAnnouncement } from "./store";

export type BotUpdatePatch = Partial<
  Pick<
    Bot,
    | "name"
    | "title"
    | "description"
    | "soul"
    | "notifications"
    | "autoStartVps"
    | "color"
    | "mascotExpression"
    | "mascotFaceColor"
    | "avatarUrl"
    | "avatarCrop"
    | "avatarZoom"
    | "avatarFocusX"
    | "avatarFocusY"
    | "autoApprove"
    | "approvalMode"
    | "outbound"
    | "emailReview"
    | "speakReplies"
    | "replyStyle"
    | "voice"
    | "voiceNotes"
    | "voiceSpeed"
    | "voiceLanguage"
    | "xResearch"
    | "pinned"
    | "hidden"
    | "sidebarHidden"
    | "welcomed"
    | "section"
    | "pinnedMessageId"
    | "chiefOfStaff"
    | "approvePeerComms"
    | "composio"
    | "browser"
    | "browserProfile"
    | "cacheKeepWarm"
    | "mcpServers"
    | "mcpServersOff"
    | "modelSelection"
  >
> & {
  computer?: Bot["computer"] | null;
  connectorTools?: Bot["connectorTools"] | null;
  connectorScopes?: Bot["connectorScopes"] | null;
  peers?: string[] | null;
  fallback?: Bot["fallback"] | null;
  applyToAllThreads?: boolean;
  keepThreadModels?: boolean;
  threadId?: string;
  mainThreadChoice?: string | null;
};

export type BotStatePatch = Omit<
  BotUpdatePatch,
  "computer" | "connectorTools" | "connectorScopes" | "peers" | "fallback" | "applyToAllThreads" | "keepThreadModels" | "threadId" | "mainThreadChoice"
> & {
  mainThreadId?: string;
  peers?: string[];
  fallback?: Bot["fallback"];
  computer?: Bot["computer"];
  connectorTools?: Bot["connectorTools"];
  connectorScopes?: Bot["connectorScopes"];
};

interface BotPatchQueueEntry {
  botId: string;
  fallback: BotAnnouncement;
  pending: BotUpdatePatch;
  inFlight: BotUpdatePatch;
  sentLeaving: BotUpdatePatch;
  timer: ReturnType<typeof setTimeout> | null;
  running: boolean;
  controller: AbortController | null;
  cancelled: boolean;
  idleWaiters: Array<(bot: BotAnnouncement | null) => void>;
}

export interface BotPatchQueueOptions {
  send: (
    botId: string,
    patch: BotUpdatePatch,
    signal: AbortSignal,
    current: BotAnnouncement,
    leaving: boolean,
  ) => Promise<BotAnnouncement>;
  reconcile: (botId: string, signal: AbortSignal) => Promise<BotAnnouncement | null>;
  onAuthoritative: (bot: BotAnnouncement, optimisticOverlay: BotStatePatch) => void;
  onError: (error: Error) => void;
}

export interface BotPatchQueue {
  enqueue: (botId: string, patch: BotUpdatePatch, fallback: BotAnnouncement) => void;
  flush: (botId: string) => Promise<BotAnnouncement | null>;
  flushAll: () => void;
  overlayFor: (botId: string) => BotStatePatch;
  cancel: (botId: string) => void;
  /** Undo a dispose: StrictMode's dev mount probe runs the cleanup once against the same memoized queue. */
  revive: () => void;
  dispose: () => void;
}

const hasFields = (patch: BotUpdatePatch): boolean => Object.keys(patch).length > 0;
const isAbortError = (error: unknown): boolean =>
  Boolean(error && typeof error === "object" && (error as { name?: unknown }).name === "AbortError");

const stateOverlay = (patch: BotUpdatePatch): BotStatePatch => {
  const {
    applyToAllThreads: _allThreads,
    keepThreadModels: _keepThreadModels,
    threadId: _threadId,
    mainThreadChoice,
    computer,
    connectorTools,
    connectorScopes,
    peers,
    fallback,
    ...fields
  } = patch;
  const normalized: BotStatePatch = { ...fields };
  if (computer !== undefined) normalized.computer = computer ?? undefined;
  if (connectorTools !== undefined) normalized.connectorTools = connectorTools ?? undefined;
  if (connectorScopes !== undefined) normalized.connectorScopes = connectorScopes ?? undefined;
  if (peers !== undefined) normalized.peers = peers ?? undefined;
  if (fallback !== undefined) normalized.fallback = fallback ?? undefined;
  if (typeof mainThreadChoice === "string") normalized.mainThreadId = mainThreadChoice;
  return normalized;
};

export function createBotPatchQueue(options: BotPatchQueueOptions): BotPatchQueue {
  const entries = new Map<string, BotPatchQueueEntry>();
  let disposed = false;

  const settleIfIdle = (entry: BotPatchQueueEntry) => {
    if (entry.running || entry.timer !== null || hasFields(entry.pending) || hasFields(entry.sentLeaving)) return;
    entries.delete(entry.botId);
    for (const resolve of entry.idleWaiters.splice(0)) resolve(entry.fallback);
  };

  const drain = async (entry: BotPatchQueueEntry, leaving = false): Promise<void> => {
    if (disposed || entry.running || entry.timer !== null || hasFields(entry.sentLeaving) || !hasFields(entry.pending)) return;
    entry.running = true;
    const patch = entry.pending;
    entry.pending = {};
    entry.inFlight = patch;
    const controller = new AbortController();
    entry.controller = controller;

    try {
      const bot = await options.send(entry.botId, patch, controller.signal, entry.fallback, leaving);
      if (disposed || entry.cancelled) return;
      entry.fallback = bot;
      options.onAuthoritative(bot, stateOverlay({ ...entry.sentLeaving, ...entry.pending }));
    } catch (caught) {
      if (!disposed && !entry.cancelled) {
        const supersededApproval = controller.signal.aborted &&
          Object.hasOwn(entry.pending, "approvalMode") &&
          isAbortError(caught);
        if (supersededApproval) {
          const { approvalMode: _mode, applyToAllThreads: _all, ...unsaved } = patch;
          entry.pending = { ...unsaved, ...entry.sentLeaving, ...entry.pending };
          return;
        }
        // A lost HTTP response may still have committed and broadcast: re-read before rolling back.
        entry.inFlight = {};
        let bot: BotAnnouncement | null = entry.fallback;
        try {
          bot = await options.reconcile(entry.botId, controller.signal);
          if (bot) entry.fallback = bot;
        } catch {
        }
        if (disposed || entry.cancelled) return;
        if (bot) options.onAuthoritative(bot, stateOverlay({ ...entry.sentLeaving, ...entry.pending }));
        options.onError(caught instanceof Error ? caught : new Error(String(caught)));
      }
    } finally {
      entry.controller = null;
      entry.inFlight = {};
      entry.running = false;
      if (!disposed && !entry.cancelled) {
        if (hasFields(entry.pending) && entry.timer === null) void drain(entry);
        settleIfIdle(entry);
      }
    }
  };

  const sendLeaving = async (entry: BotPatchQueueEntry): Promise<void> => {
    const patch = { ...entry.sentLeaving, ...entry.pending };
    entry.pending = {};
    entry.sentLeaving = patch;
    const bot = await options.send(entry.botId, patch, new AbortController().signal, entry.fallback, true).catch(() => null);
    if (disposed || entry.cancelled || entry.sentLeaving !== patch) return;
    entry.sentLeaving = {};
    const olderSaveMayLandLast = entry.running;
    if (!bot || olderSaveMayLandLast) entry.pending = { ...patch, ...entry.pending };
    else {
      entry.fallback = bot;
      options.onAuthoritative(bot, stateOverlay(entry.pending));
    }
    void drain(entry);
    settleIfIdle(entry);
  };

  const schedule = (entry: BotPatchQueueEntry) => {
    if (entry.timer !== null) clearTimeout(entry.timer);
    entry.timer = setTimeout(() => {
      entry.timer = null;
      void drain(entry);
    }, 400);
  };

  return {
    enqueue(botId, patch, fallback) {
      if (disposed || !hasFields(patch)) return;
      const entry = entries.get(botId) ?? {
        botId,
        fallback,
        pending: {},
        inFlight: {},
        sentLeaving: {},
        timer: null,
        running: false,
        controller: null,
        cancelled: false,
        idleWaiters: [],
      };
      entries.set(botId, entry);
      entry.pending = { ...entry.pending, ...patch };
      if (Object.hasOwn(patch, "approvalMode") && !Object.hasOwn(patch, "applyToAllThreads")) delete entry.pending.applyToAllThreads;
      // A private Full/Custom grant cannot be cancelled once it crosses the Electron bridge.
      const inFlightMode = entry.inFlight.approvalMode;
      if (
        entry.running &&
        (inFlightMode === "full" || inFlightMode === "custom") &&
        Object.hasOwn(patch, "approvalMode") &&
        patch.approvalMode !== inFlightMode
      ) {
        entry.controller?.abort();
      }
      // Execution-boundary edits skip the debounce: work must never start under stale permissions or revoked tools.
      const immediate = Object.hasOwn(patch, "approvalMode") ||
        Object.hasOwn(patch, "modelSelection") ||
        Object.hasOwn(patch, "connectorTools");
      if (immediate) {
        if (entry.timer !== null) clearTimeout(entry.timer);
        entry.timer = null;
        void drain(entry);
      } else {
        schedule(entry);
      }
    },

    flush(botId) {
      const entry = entries.get(botId);
      if (!entry) return Promise.resolve(null);
      if (entry.timer !== null) {
        clearTimeout(entry.timer);
        entry.timer = null;
      }
      const idle = new Promise<BotAnnouncement | null>((resolve) => entry.idleWaiters.push(resolve));
      void drain(entry);
      settleIfIdle(entry);
      return idle;
    },

    flushAll() {
      for (const entry of entries.values()) {
        if (entry.timer !== null) clearTimeout(entry.timer);
        entry.timer = null;
        if (!hasFields(entry.pending)) continue;
        if (entry.running || hasFields(entry.sentLeaving)) void sendLeaving(entry);
        else void drain(entry, true);
      }
    },

    overlayFor(botId) {
      const entry = entries.get(botId);
      return entry ? stateOverlay({ ...entry.inFlight, ...entry.sentLeaving, ...entry.pending }) : {};
    },

    cancel(botId) {
      const entry = entries.get(botId);
      if (!entry) return;
      entry.cancelled = true;
      if (entry.timer !== null) clearTimeout(entry.timer);
      entry.controller?.abort();
      entries.delete(botId);
      for (const resolve of entry.idleWaiters.splice(0)) resolve(null);
    },

    revive() {
      disposed = false;
    },

    dispose() {
      disposed = true;
      for (const entry of entries.values()) {
        entry.cancelled = true;
        if (entry.timer !== null) clearTimeout(entry.timer);
        entry.controller?.abort();
        for (const resolve of entry.idleWaiters.splice(0)) resolve(null);
      }
      entries.clear();
    },
  };
}

/** Browsers cancel an ordinary request when the page reloads; a keepalive one still arrives, if its body is under 64 KiB. */
export const keepaliveFits = (body: string) => new TextEncoder().encode(body).length < 60_000;

export function flushWhenLeaving(queue: Pick<BotPatchQueue, "flushAll">, target: Pick<Window, "addEventListener" | "removeEventListener">): () => void {
  const leaving = () => queue.flushAll();
  target.addEventListener("pagehide", leaving);
  target.addEventListener("beforeunload", leaving);
  return () => {
    target.removeEventListener("pagehide", leaving);
    target.removeEventListener("beforeunload", leaving);
  };
}
