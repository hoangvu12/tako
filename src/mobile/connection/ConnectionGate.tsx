import { Fragment, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence } from "motion/react";
import { MascotLoader } from "@/components/MascotLoader";
import { readSessionState } from "@/lib/session";
import { resetSessionEnded, useSessionEnded } from "@/lib/session-ended";
import { THEME_SKINS } from "@/lib/skins";
import { parseMobilePairingLink, type MobileConnectionRecord } from "../../../shared/mobile-link";
import { SecretsLocked, usePlatform, waitForFront } from "../platform";
import { installTransport, type PhoneTransport } from "../transport/transport";
import { connectToWorkspace, createConnectionStore, openLastRoute, PlaceGoneError } from "./connections";
import { LINK_DEADLINE_MS, linkDeadline, PairError, parseTypedPairing, relaySecrets, type TypedPairing } from "./pair";
import { ActiveConnection } from "./active";
import { TranscriptShelfScope } from "@/state/transcript-scope";
import { dropSavedStart, forgetTranscriptShelf, preloadSavedStart, settledOrLate } from "@/state/transcript-cache";
import { dropBootReads } from "@/state/boot-reads";
import { savedSelection, type SavedChatList } from "@/state/saved-chat-list";
import { readLastConversation } from "@/lib/last-conversation";
import { readOpenChat } from "../open-chat-restore";
import { contentComing } from "../first-content";
import { reportPresence } from "./presence";
import { registerPushForConnection } from "./push";
import { Unreachable } from "./Unreachable";
import { markCloudAsleep, noteCloudPageActivity, onCloudGone } from "@/lib/cloud-power";
import { liveEventsHeardAt, retryLiveEventsNow } from "@/lib/live-events";
import { phoneOffline } from "../network";
import { workspaceAnsweredAt } from "./reachability";
import { sameRoute, watchRoute } from "./route-watch";
import { learnRoutes } from "./learn-routes";

const loadSuccess = () => import("../onboarding/Success");
const Success = lazy(() => loadSuccess().then((module) => ({ default: module.Success })));
const Onboarding = lazy(() => {
  void loadSuccess();
  return import("../onboarding/Onboarding").then((module) => ({ default: module.Onboarding }));
});

type GateState = { kind: "loading" } | { kind: "pair"; reason?: "revoked" } | { kind: "ready"; id: string }
  | { kind: "offline"; record: MobileConnectionRecord; others: MobileConnectionRecord[]; attempts: number; trying: boolean; gone?: true; refused?: true };

/** A first connect that failed after the computer accepted the pairing: only a refused token undoes it. */
export function pairedButUnreachable(error: unknown): boolean {
  return !(error instanceof PairError && error.code === "refused");
}

/** The saved place to open when the one in use refused this phone: the last used of those not refused yet. */
export function fallbackPlace(others: readonly MobileConnectionRecord[], refused: ReadonlySet<string>): MobileConnectionRecord | null {
  return [...others].filter((record) => !refused.has(record.id)).sort((a, b) => (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0))[0] ?? null;
}

/** How long the app waits for the device's saved chats before it draws without them. */
const SAVED_START_WAIT_MS = 200;
/** The saved chat the app opens on: the one open when it closed, else the last one opened. */
const opensOnFor = (place: string) => (list: SavedChatList) => savedSelection(list, readOpenChat(place) ?? readLastConversation());

export function ConnectionGate({ children, forcePair }: { children: ReactNode; forcePair?: boolean }) {
  const platform = usePlatform();
  const store = useMemo(() => createConnectionStore(platform), [platform]);
  const [state, setState] = useState<GateState>({ kind: "loading" });
  const [incoming, setIncoming] = useState<{ payload: TypedPairing; sequence: number } | null>(null);
  const [celebrate, setCelebrate] = useState<{ name: string; sequence: number } | null>(null);
  const [entered, setEntered] = useState(false);
  const [adding, setAdding] = useState(0);
  useEffect(() => {
    const addPlace = () => setAdding((n) => n + 1);
    window.addEventListener("dusk:add-place", addPlace);
    return () => window.removeEventListener("dusk:add-place", addPlace);
  }, []);
  // the app never reads the shelf shared by every workspace again; it may still hold an unlinked one's chats
  useEffect(() => { if (platform.native) void forgetTranscriptShelf(null); }, [platform]);
  const sequence = useRef(0);
  const uninstall = useRef<(() => void) | null>(null);
  const route = useRef<PhoneTransport | null>(null);
  const cancelAttempt = useRef<(() => void) | null>(null);
  const refused = useRef(new Set<string>());
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    let stopped = false;
    const controller = new AbortController();
    // a retry keeps the unreachable screen up while it tries
    setState((s) => s.kind === "offline" ? { ...s, trying: true } : { kind: "loading" });
    let stopWaiting: (() => void) | undefined;
    // an early read of a place's saved chats that its app never mounts to take (refused, offline, a retry) is let go
    let preloaded: string | null | undefined;
    const stop = () => { stopped = true; stopWaiting?.(); controller.abort(); if (preloaded !== undefined) dropSavedStart(preloaded); };
    cancelAttempt.current = stop;
    const decide = async () => {
      if (forcePair) { setState({ kind: "pair" }); return; }
      let active: Awaited<ReturnType<typeof store.active>>;
      try { active = await store.active(); } catch (error) {
        if (!(error instanceof SecretsLocked)) throw error;
        // the place's token is there but unreadable while the phone is locked: wait, never fall to pairing
        if (!stopped) stopWaiting = waitForFront(platform, retry);
        return;
      }
      if (stopped) return;
      if (active) {
        // the page's own server is not this place: its early reads go unused. The place's saved chat list and open chat
        // are read from the device while its route opens, so the app's first frame can draw them
        dropBootReads();
        preloaded = active.record.id;
        const saved = preloadSavedStart(active.record.id, opensOnFor(active.record.id));
        // at launch the route that worked last time carries the app at once, and the session check runs beside it; a
        // retry (a refused request, Try again) always checks first, so a session that ended never mounts the app again
        const early = attempt === 0 ? (await Promise.all([openLastRoute(active.record, active.token, platform), settledOrLate(saved, SAVED_START_WAIT_MS)]))[0] : null;
        if (stopped) { if (early?.kind === "relay") early.channel.close(); return; }
        const ready = () => setState((s) => s.kind === "ready" && s.id === active.record.id ? s : { kind: "ready", id: active.record.id });
        if (early) {
          if (saved?.value) contentComing();
          uninstall.current = installTransport(early, retry);
          route.current = early;
          ready();
        }
        try {
          const transport = await connectToWorkspace(active.record, active.token, platform, controller.signal, early ?? undefined);
          if (stopped) { if (transport !== early && transport.kind === "relay") transport.channel.close(); return; }
          if (!early || !sameRoute(transport, early)) {
            uninstall.current?.();
            uninstall.current = installTransport(transport, retry);
            route.current = transport;
            if (early) retryLiveEventsNow({ redial: true });
          }
          if (transport.asleep) markCloudAsleep();
          ready();
          void store.touch(active.record.id).catch(() => {});
          void learnRoutes(active.record, transport, store.setRoutes, fetch, () => relaySecrets(platform, active.record.id));
        } catch (error) {
          if (stopped) return;
          dropSavedStart(active.record.id);
          if (early) { uninstall.current?.(); uninstall.current = null; route.current = null; }
          if (error instanceof PairError && error.code === "refused") {
            // a refusal is not a removal (a server starting up, a relay that lost its channels): the link stays, the phone
            // opens another saved place it has not seen refused, and only the person removes a link
            refused.current.add(active.record.id);
            const others = (await store.list().catch(() => [])).filter((record) => record.id !== active.record.id);
            const next = fallbackPlace(others, refused.current);
            if (next && await store.setActive(next.id).then(() => true, () => false)) { if (!stopped) retry(); return; }
            if (!stopped) setState((s) => ({ kind: "offline", record: active.record, others, attempts: s.kind === "offline" ? s.attempts + 1 : 1, trying: false, refused: true }));
          } else {
            // offline is not unpaired: keep the link and the other saved installations reachable
            const others = (await store.list().catch(() => [])).filter((record) => record.id !== active.record.id);
            const gone = error instanceof PlaceGoneError ? { gone: true as const } : {};
            if (!stopped) setState((s) => ({ kind: "offline", record: active.record, others, attempts: s.kind === "offline" ? s.attempts + 1 : 1, trying: false, ...gone }));
          }
        }
        return;
      }
      // a native app's own origin is its bundled files, never an installation: it always links one
      if (platform.native) { setState({ kind: "pair" }); return; }
      const session = await readSessionState();
      if (stopped) return;
      if (session.kind === "loopback" || session.kind === "session") {
        preloaded = null;
        await settledOrLate(preloadSavedStart(null, opensOnFor("same-origin")), SAVED_START_WAIT_MS);
        if (stopped) return;
        uninstall.current = installTransport({ kind: "same-origin", origin: window.location.origin });
        setState({ kind: "ready", id: "same-origin" });
      } else setState({ kind: "pair" });
    };
    void decide().catch(() => { if (!stopped) setState({ kind: "pair" }); });
    return () => { if (cancelAttempt.current === stop) cancelAttempt.current = null; stop(); uninstall.current?.(); uninstall.current = null; route.current = null; };
  }, [forcePair, platform, store, attempt, retry]);

  // a place with more than one route: when it goes quiet, the others are tried in the background and a working one
  // takes over without leaving the chat
  const readyId = state.kind === "ready" && state.id !== "same-origin" ? state.id : null;
  useEffect(() => {
    if (!readyId) return;
    const controller = new AbortController();
    const stop = watchRoute({
      heardAt: () => Math.max(liveEventsHeardAt() ?? 0, workspaceAnsweredAt() ?? 0) || null,
      online: () => !phoneOffline(),
      visible: () => document.visibilityState === "visible",
      onNetworkChange: platform.onNetworkChange && ((listener) => platform.onNetworkChange!(() => { retryLiveEventsNow({ redial: true }); listener(); })),
      rewalk: async () => {
        const active = await store.active();
        // a relay link already follows its tunnel from node to node, and a second one on the same channel would race it
        if (!active || active.record.id !== readyId || (active.record.via?.length ?? 0) < 2 || route.current?.kind !== "bearer" || controller.signal.aborted) return;
        const found = await connectToWorkspace(active.record, active.token, platform, controller.signal);
        const current = route.current;
        if (controller.signal.aborted || found.asleep || !current || sameRoute(found, current)) {
          if (found.kind === "relay") found.channel.close();
          return;
        }
        uninstall.current?.();
        uninstall.current = installTransport(found, retry);
        route.current = found;
        retryLiveEventsNow({ redial: true });
        void learnRoutes(active.record, found, store.setRoutes, fetch, () => relaySecrets(platform, active.record.id));
      },
    });
    return () => { controller.abort(); stop(); };
  }, [readyId, store, platform, retry]);

  // the place's edge said its dusk cloud was deleted: connecting again finds that out and shows it, final
  useEffect(() => (state.kind === "ready" ? onCloudGone(retry) : undefined), [state.kind, retry]);

  // the workspace stopped taking this phone's session (it was removed there): connecting again finds out which it is,
  // and a refused token leaves for pairing with the reason
  const ended = useSessionEnded();
  useEffect(() => {
    if (!ended || state.kind !== "ready" || state.id === "same-origin") return;
    resetSessionEnded();
    retry();
  }, [ended, state, retry]);

  useEffect(() => {
    if (state.kind === "ready" && platform.native) void registerPushForConnection(platform);
  }, [state, platform]);

  useEffect(() => (state.kind === "ready" && platform.native ? reportPresence(platform) : undefined), [state, platform]);
  // the app coming back is the person using it, also when the web view misses its visibilitychange
  useEffect(() => platform.onResume?.(() => noteCloudPageActivity()), [platform]);

  useEffect(() => {
    const receive = (url: string) => {
      const payload = parseMobilePairingLink(url);
      if (payload) setIncoming({ payload, sequence: ++sequence.current });
      return Boolean(payload);
    };
    const customLink = (event: Event) => {
      const detail: unknown = (event as CustomEvent).detail;
      if (typeof detail !== "string") return;
      const parsed = parseTypedPairing(detail);
      if (parsed && !("kind" in parsed)) setIncoming({ payload: parsed, sequence: ++sequence.current });
    };
    const stop = platform.onAppUrl?.(receive);
    window.addEventListener("dusk:pair-link", customLink);
    return () => { stop?.(); window.removeEventListener("dusk:pair-link", customLink); };
  }, [platform]);

  /** Linked: the app mounts on the new installation straight away, under the success moment, so Home is loaded by the
   * time the moment hands over. No reload. */
  const linked = useCallback(async (record: MobileConnectionRecord, token: string, name: string) => {
    await store.save(record, token);
    let transport: Awaited<ReturnType<typeof connectToWorkspace>>;
    try {
      transport = await linkDeadline(connectToWorkspace(record, token, platform, AbortSignal.timeout(LINK_DEADLINE_MS)));
    } catch (error) {
      if (!pairedButUnreachable(error)) { await store.remove(record.id); throw error; }
      // the pairing took: the computer already lists this phone, so the phone keeps the link and says it can't reach it
      // yet (with Try again) instead of a pairing error over a pairing that worked
      setIncoming(null);
      setAdding(0);
      setEntered(true);
      retry();
      return;
    }
    cancelAttempt.current?.();
    cancelAttempt.current = null;
    uninstall.current?.();
    uninstall.current = installTransport(transport, retry);
    route.current = transport;
    if (transport.asleep) markCloudAsleep();
    void learnRoutes(record, transport, store.setRoutes, fetch, () => relaySecrets(platform, record.id));
    resetSessionEnded();
    // the system's own notifications question, over the screen, right as the link is made
    if (platform.native) void registerPushForConnection(platform, { prompt: true });
    setIncoming(null);
    setAdding(0);
    setEntered(true);
    setCelebrate({ name, sequence: ++sequence.current });
    setState({ kind: "ready", id: record.id });
  }, [store, platform, retry]);
  const cancel = () => { ++sequence.current; setIncoming(null); };
  const switchTo = useCallback((id: string) => { void store.setActive(id).then(retry, retry); }, [store, retry]);
  const removeGone = useCallback((id: string, next: string | undefined) => {
    void store.remove(id).then(() => (next ? store.setActive(next) : undefined)).then(retry, retry);
  }, [store, retry]);

  const success = (
    <Suspense fallback={null}>
      <AnimatePresence>
        {celebrate && <Success key={celebrate.sequence} name={celebrate.name} onDone={() => { setCelebrate(null); platform.setStatusBar?.(document.documentElement.dataset.skin === THEME_SKINS.dark ? "light" : "dark"); }} />}
      </AnimatePresence>
    </Suspense>
  );
  const onboarding = state.kind !== "ready" || (forcePair && !entered);
  if (state.kind === "loading" && !incoming && !forcePair) return <div className="dusk-mobile flex size-full items-center justify-center bg-app"><MascotLoader naps={false} /></div>;
  if (state.kind === "offline" && !forcePair) {
    const addPlace = () => setAdding((n) => n + 1);
    if (!incoming && adding === 0) return <>{success}<Unreachable record={state.record} others={state.others} attempts={state.attempts} trying={state.trying} gone={state.gone === true} refused={state.refused === true} onRetry={retry} onSwitch={switchTo} onRemove={() => removeGone(state.record.id, state.others[0]?.id)}
      onLinkAgain={addPlace} onAddPlace={addPlace} /></>;
    return <>{success}<Suspense fallback={null}><Onboarding key={incoming ? `in-${incoming.sequence}` : `add-${adding}`} initial={incoming?.payload} startAtLink onLinked={linked} onCancel={() => { cancel(); setAdding(0); }} /></Suspense></>;
  }
  if (onboarding) {
    return <>{success}<Suspense fallback={null}><Onboarding key={incoming?.sequence ?? 0} initial={incoming?.payload} reason={state.kind === "pair" ? state.reason : null} onLinked={linked} onCancel={cancel} /></Suspense></>;
  }
  return (
    <>
      <ActiveConnection value={state.id}><TranscriptShelfScope value={state.id === "same-origin" ? null : state.id}><Fragment key={state.id}>{children}</Fragment></TranscriptShelfScope></ActiveConnection>
      {(incoming || adding > 0) && (
        <Suspense fallback={null}><div className="fixed inset-0 z-50">
          <Onboarding key={incoming ? `in-${incoming.sequence}` : `add-${adding}`} initial={incoming?.payload} startAtLink
            onLinked={linked} onCancel={() => { cancel(); setAdding(0); }} />
        </div></Suspense>
      )}
      {success}
    </>
  );
}
