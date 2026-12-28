import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { resolveAddressBarInput } from "@/lib/browser-address";
import { createBrowserControl, type BrowserControl } from "@/lib/browser-control";
import type { PreviewStreamControl, PreviewStreamInput } from "@/lib/browser-stream-client";
import { createLiveStreamClient, type LiveResume, type LiveStreamClient } from "@/lib/browser-stream-v1";
import { t } from "@/lib/i18n";
import { blankPage } from "@/lib/local-browser";
import { friendlyError } from "@/lib/plain-error";
import { answerSignIn } from "@/lib/sign-in";
import { useAnswerFailed } from "@/lib/use-answer-failed";
import { systemDialogs } from "@/lib/system-dialog";
import { hasOwnComputer } from "@/lib/place";
import { api, useStore, type Bot } from "@/state/store";
import { Pressable } from "@/components/atoms/Pressable";
import { StreamSurface, type StreamSurfaceHandle, type SurfaceConnect } from "@/components/organisms/computers/StreamSurface";
import { START_PAGE } from "@/components/organisms/computers/LocalBrowserLive";
import { type BrowserNav, type StripTab } from "@/components/organisms/computers/browser-strip";
import { BROWSER_HELD_ELSEWHERE } from "../../../../packages/shared/browser-held";
import { usePlatform } from "./platform";
import { ScreenTrackpad } from "./ScreenTrackpad";
import { PhoneTakeoverShell } from "./takeover/PhoneTakeoverShell";
import { browserRemoteInput } from "./takeover/browser-remote-input";
import { usePhoneClipboard } from "./takeover/use-phone-clipboard";
import { browserMenuItems } from "./takeover/browser-menu";

const NO_NAV: BrowserNav = { url: "", loading: false, canGoBack: false, canGoForward: false };
const DESKTOP_VIEWPORT = { width: 1280, height: 800 } as const;
function tabsOf(value: unknown): StripTab[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((tab) => tab && typeof tab === "object" && typeof tab.tabId === "string"
    ? [{ tabId: tab.tabId, title: typeof tab.title === "string" ? tab.title : "", url: typeof tab.url === "string" ? tab.url : "", active: tab.active === true }]
    : []);
}

const landscapeQuery = () => typeof matchMedia === "function" ? matchMedia("(orientation: landscape)") : null;
const subscribeLandscape = (listener: () => void) => {
  const query = landscapeQuery();
  query?.addEventListener("change", listener);
  return () => query?.removeEventListener("change", listener);
};
const isLandscape = () => landscapeQuery()?.matches ?? false;

export function opensBrowserTakeoverDirectly(
  bot: Pick<Bot, "id" | "browser" | "vpsAlias" | "threadId" | "tasks">,
  state: { config?: { vps?: { configured?: boolean } } | null; computerControl?: Record<string, { help?: { place?: string } | null } | undefined> },
): boolean {
  if (bot.browser === false) return false;
  const helpBrowser = state.computerControl?.[bot.id]?.help?.place === "browser";
  return !hasOwnComputer(bot, state.config) || helpBrowser;
}

export function PhoneBrowserTakeover({ bot, signIn, onClose }: {
  bot: Bot;
  signIn: { url: string; site: string; nonce: number } | null;
  onClose: () => void;
}) {
  const { state } = useStore();
  const platform = usePlatform();
  const landscape = useSyncExternalStore(subscribeLandscape, isLandscape, () => false);
  const [attempt, setAttempt] = useState(0);
  const [connected, setConnected] = useState(false);
  const [painted, setPainted] = useState(false);
  const [tabs, setTabs] = useState<readonly StripTab[]>([]);
  const [heard, setHeard] = useState(false);
  const [nav, setNav] = useState<BrowserNav>(NO_NAV);
  const [error, setError] = useState("");
  const [gone, setGone] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);
  const [trackpadMode, setTrackpadMode] = useState(false);
  const [recenterNonce, setRecenterNonce] = useState(0);

  const screenRef = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<StreamSurfaceHandle | null>(null);
  const keyboardRef = useRef<HTMLInputElement>(null);
  const clientRef = useRef<LiveStreamClient | null>(null);
  const browserControl = useRef<BrowserControl | null>(null);
  const controlRef = useRef<PreviewStreamControl | null>(null);
  const resume = useRef<LiveResume & { key: string }>({ key: "", viewer: "" });
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const signInHandled = useRef(0);
  const signInUrl = useRef<string | null>(null);
  const openingDone = useRef(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const signInHelp = state.computerControl?.[bot.id]?.help?.place === "browser" ? state.computerControl[bot.id]!.help! : null;

  useEffect(() => {
    openingDone.current = false;
  }, [bot.id, bot.threadId, attempt]);

  const showToast = useCallback((message: string) => {
    clearTimeout(toastTimer.current);
    setToast(message);
    toastTimer.current = setTimeout(() => setToast(null), 1_800);
  }, []);

  useEffect(() => () => {
    clearTimeout(toastTimer.current);
    browserControl.current?.close();
  }, []);

  const connect = useCallback<SurfaceConnect>((size, events) => {
    const resumeKey = `${bot.id}\n${bot.browserProfile ?? ""}`;
    if (resume.current.key !== resumeKey) resume.current = { key: resumeKey, viewer: "" };
    return createLiveStreamClient(bot.id, events, (body, viewerId) => api(`/api/bots/${encodeURIComponent(bot.id)}/browser/action`, {
      method: "POST", body: JSON.stringify({ ...body, viewerId }), timeoutMs: 120_000,
    }), resume.current, { together: "1" }, size);
  }, [bot.id, bot.browserProfile]);

  const send = useCallback((input: PreviewStreamInput) => {
    if (!browserControl.current) return false;
    if (controlRef.current?.controller === "another-viewer") { setError(BROWSER_HELD_ELSEWHERE); return false; }
    setError("");
    if (input.type === "dialog") return clientRef.current?.send(input) ?? false;
    browserControl.current.interact(input);
    return true;
  }, []);

  const onControl = useCallback((next: PreviewStreamControl | null) => {
    controlRef.current = next;
    browserControl.current?.observe();
  }, []);

  const onClient = useCallback((client: LiveStreamClient | null) => {
    clientRef.current = client;
    browserControl.current?.close();
    browserControl.current = null;
    if (client) {
      const created = createBrowserControl({
        transport: client.transport,
        owned: () => controlRef.current?.controller === "you",
        mine: () => controlRef.current?.owned === true,
        onTakeStatus: (status) => { if (status === "stale") showToast(t("browser.control.stale", { name: bot.name })); },
        onError: setError,
        onHalted: () => setError(t("browser.input.tooSlow")),
      });
      created.keep(true);
      browserControl.current = created;
    }
  }, [bot.name, showToast]);

  useEffect(() => {
    if (!connected) return;
    browserControl.current?.keep(true);
    browserControl.current?.takeControl();
    if (!signIn || signInHandled.current === signIn.nonce) return;
    signInHandled.current = signIn.nonce;
    signInUrl.current = signIn.url;
  }, [signIn, connected]);

  useEffect(() => {
    const url = signInUrl.current;
    if (!url || !connected || !heard) return;
    signInUrl.current = null;
    openingDone.current = true;
    const current = tabsRef.current.find((tab) => tab.active) ?? tabsRef.current[0];
    if (!current || blankPage(current.url)) send({ type: "navigate", url });
  }, [connected, heard, send, signIn]);

  const onMessage = useCallback((message: Readonly<Record<string, unknown>>) => {
    if (message.type === "tabs") {
      const next = tabsOf(message.tabs);
      setTabs(next);
      setHeard(true);
      if (next.some((tab) => !blankPage(tab.url))) {
        openingDone.current = true;
      } else if (!openingDone.current && !signInUrl.current && !signIn?.url) {
        openingDone.current = true;
        if (next.length > 0) send({ type: "navigate", url: START_PAGE });
        else send({ type: "tabNew", url: START_PAGE });
      }
      const active = next.find((tab) => tab.active);
      if (active) setNav((current) => ({ ...current, url: active.url }));
    } else if (message.type === "url" && typeof message.url === "string") {
      setNav((current) => ({ ...current, url: message.url as string }));
    } else if (message.type === "history") {
      setNav((current) => ({ ...current, canGoBack: message.canGoBack === true, canGoForward: message.canGoForward === true }));
    } else if (message.type === "asleep") {
      setConnected(false);
      setPainted(false);
      setGone(true);
    }
  }, [send, signIn?.url]);

  const remoteInput = useMemo(() => browserRemoteInput(surfaceRef, send), [send]);

  const handleExit = useCallback(() => {
    if (!signInHelp) browserControl.current?.handBack();
    onClose();
  }, [signInHelp, onClose]);

  const answerFailed = useAnswerFailed();
  const handleDone = useCallback(async () => {
    if (finishing) return;
    setFinishing(true);
    setError("");
    try {
      if (signInHelp) {
        await answerSignIn(signInHelp, "done");
      } else {
        browserControl.current?.handBack();
      }
      onClose();
    } catch (cause) {
      const showInCard = () => setError(friendlyError(cause));
      if (signInHelp) answerFailed(signInHelp, showInCard);
      else showInCard();
    } finally {
      setFinishing(false);
    }
  }, [finishing, signInHelp, onClose, answerFailed]);

  const handleKeyboard = useCallback(() => {
    const input = keyboardRef.current;
    if (!input) {
      surfaceRef.current?.focusPage();
      return;
    }
    if (document.activeElement === input) {
      input.blur();
      platform.hideKeyboard?.();
    } else {
      input.focus({ preventScroll: true });
    }
  }, [platform]);

  const { paste, remoteCopied, copy } = usePhoneClipboard({ platform, send, showToast });

  const openUrlDialog = useCallback(async () => {
    const dialogs = systemDialogs();
    let raw: string | null = null;
    if (dialogs) {
      const result = await dialogs.form({
        title: t("desktopViewer.browser.openUrl"),
        requireChange: false,
        fields: [{
          id: "url",
          label: t("browser.panel.address"),
          placeholder: t("desktopViewer.browser.urlPlaceholder"),
          value: nav.url,
          kind: "url",
          autoFocus: true,
        }],
        saveLabel: t("computer.open"),
      });
      if (result.saved) raw = result.values.url ?? null;
    } else if (typeof window.prompt === "function") {
      raw = window.prompt(t("desktopViewer.browser.openUrl"), nav.url);
    }
    if (!raw?.trim()) return;
    const resolved = resolveAddressBarInput(raw);
    if (resolved) send({ type: "navigate", url: resolved });
    else setError(t("browser.panel.enterAddress"));
  }, [nav.url, send]);

  const extraMenuItems = useMemo(() => browserMenuItems({ nav, tabs, send, onOpenUrl: () => void openUrlDialog() }), [nav, tabs, send, openUrlDialog]);

  const frame = (
    <div className="relative size-full overflow-hidden bg-black">
      <div ref={screenRef} className="absolute inset-0 flex flex-col">
        <StreamSurface
          key={`${attempt}:${bot.browserProfile ?? ""}`}
          ref={surfaceRef}
          connect={connect}
          input={send}
          fixedViewport={DESKTOP_VIEWPORT}
          onClipboard={remoteCopied}
          suppressConnectingSpinner
          label={t("localBrowser.page", { name: bot.name })}
          onClient={onClient}
          onControl={onControl}
          onMessage={onMessage}
          onFirstFrame={() => setPainted(true)}
          onConnectedChange={(next) => {
            setConnected(next);
            if (!next) { setHeard(false); setPainted(false); }
            else { setError(""); setGone(false); }
          }}
          onGone={() => {
            setConnected(false);
            setPainted(false);
            setGone(true);
            setError(t("browser.panel.disconnected"));
          }}
        />
      </div>
      <ScreenTrackpad
        screen={screenRef}
        input={remoteInput}
        keyboard={keyboardRef}
        haptic={platform.haptic}
        label={t("localBrowser.page", { name: bot.name })}
        mode={trackpadMode ? "trackpad" : "direct"}
        recenterNonce={recenterNonce}
      />
    </div>
  );

  const shell = (
    <PhoneTakeoverShell
      label={t("localBrowser.label", { name: bot.name })}
      bot={bot}
      name={bot.name}
      platform={platform}
      landscape={landscape}
      onExit={handleExit}
      frame={gone ? null : frame}
      note={gone ? (
        <div className="flex flex-col items-center gap-3">
          <p className="max-w-[280px] text-lead leading-5 text-white/70">{error || t("desktopViewer.disconnected")}</p>
          <Pressable
            onClick={() => { setGone(false); setError(""); setAttempt((n) => n + 1); }}
            className="takeover-glass inline-flex h-11 cursor-pointer items-center rounded-full px-5 text-lead font-medium text-white"
          >
            {t("desktopViewer.reconnect")}
          </Pressable>
        </div>
      ) : null}
      connecting={!gone && !painted && !error}
      control={{ held: true, asked: Boolean(signInHelp || signIn), onDone: () => void handleDone(), busy: finishing }}
      watchHint={{ count: 0, shown: false }}
      alert={gone ? null : error || null}
      toast={toast}
      onKeyboard={handleKeyboard}
      trackpadMode={trackpadMode}
      onToggleTrackpad={() => setTrackpadMode((on) => !on)}
      onRecenterPointer={() => setRecenterNonce((n) => n + 1)}
      onPasteFromPhone={(text) => void paste(text)}
      onCopyToPhone={copy}
      extraMenuItems={extraMenuItems}
      aspect={DESKTOP_VIEWPORT.width / DESKTOP_VIEWPORT.height}
    />
  );

  return typeof document !== "undefined" ? createPortal(shell, document.body) : shell;
}
