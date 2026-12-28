import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { resolveAddressBarInput } from "@/lib/browser-address";
import { createBrowserControl, type BrowserControl } from "@/lib/browser-control";
import type { PreviewStreamControl, PreviewStreamInput } from "@/lib/browser-stream-client";
import { createLiveStreamClient, type LiveResume, type LiveStreamClient } from "@/lib/browser-stream-v1";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { phoneApp } from "@/lib/store-app";
import {
  blankPage, browserHeadline, keepView, keptKey, keptView, localBrowserFixture, shownPagePicture,
} from "@/lib/local-browser";
import { closeLocalBrowser } from "@/state/server-data/local-browser";
import { usePageVisible } from "@/lib/page-visible";
import { withBrowserScope } from "@/lib/team-browser";
import { api, useStore, type Bot } from "@/state/store";
import { BROWSER_HELD_ELSEWHERE } from "../../../../../../packages/shared/browser-held";
import type { ComputerInUse } from "../../../../../../packages/shared/computer-use";
import { BotPointer } from "./BotPointer";
import { StreamSurface, type StreamSurfaceHandle, type SurfaceConnect } from "./StreamSurface";
import { Pressable } from "@/components/atoms/Pressable";
import { Spinner } from "@/components/atoms/Spinner";
import { Problem } from "@/components/molecules/Problem";
import { SignInBanner } from "@/components/organisms/message-cards/SignInRequestCard";
import { COMPUTER_SCREEN_ASPECT } from "./ComputerScreenMascot";
import { fixtureInput, fixtureTabs, tabsOf } from "./local-browser-tabs";
import { BrowserHeader, BrowserToolbar, FRAME_TONE, TabStrip, type BrowserNav, type StripTab } from "./browser-strip";

const NO_NAV: BrowserNav = { url: "", loading: false, canGoBack: false, canGoForward: false };
export const START_PAGE = "https://www.google.com/";
const MORPH_MS = 350;
const MORPH_EASE = "cubic-bezier(0.32, 0.72, 0, 1)";
const PERSON_ECHO_MS = 2_500;

const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const canAnimate = () => typeof Element !== "undefined" && typeof Element.prototype.animate === "function";

function FixturePage({ tab }: { tab: StripTab | null }) {
  const image = localBrowserFixture()?.tabs?.find((one) => one.url === tab?.url)?.image;
  return image ? <img src={image} alt="" className="absolute inset-0 size-full object-cover object-top" /> : null;
}

export interface MorphFrom { top: number; left: number; width: number; height: number }

export function LocalBrowserLive({ bot, from, wide, started = false, signIn = null, computerInUse, lastViewHadNoPicture = false, onClosed, onEnded }: {
  bot: Bot; from?: MorphFrom | null; wide: boolean;
  computerInUse?: ComputerInUse;
  lastViewHadNoPicture?: boolean;
  started?: boolean;
  signIn?: { url: string; site: string; nonce: number } | null;
  onClosed?: () => void;
  onEnded: (hadPicture: boolean, refusal?: string) => void;
}) {
  const { state, dispatch } = useStore();
  const scopedThread = computerInUse && bot.threadId;
  const key = keptKey(bot.id, bot.threadId);
  const fixture = localBrowserFixture();
  const [connected, setConnected] = useState(false);
  const [painted, setPainted] = useState(false);
  const [wasLive, setWasLive] = useState(false);
  const [page, setPage] = useState<{ width: number; height: number } | null>(null);
  const [tabs, setTabs] = useState<readonly StripTab[]>(() => fixtureTabs() ?? (from ? [] : keptView(key).tabs ?? []));
  const [heard, setHeard] = useState(false);
  const opening = useRef<{ quiet: boolean; done: boolean }>({ quiet: false, done: !started });
  const [nav, setNav] = useState<BrowserNav>(NO_NAV);
  const [picked, setPicked] = useState<string | null>(null);
  const [closingTabs, setClosingTabs] = useState<ReadonlySet<string>>(() => new Set());
  const [frame] = useState(() => keptView(key).frame ?? null);
  const [error, setError] = useState("");
  const [closing, setClosing] = useState(false);
  const [actedAt, setActedAt] = useState<number | null>(null);
  const phone = phoneApp();
  const interactive = wide || phone;
  const pageVisible = usePageVisible();
  const signInHelp = state.computerControl?.[bot.id]?.help?.place === "browser" ? state.computerControl[bot.id]!.help! : null;
  const signInOpen = Boolean(signInHelp);
  const surfaceRef = useRef<StreamSurfaceHandle | null>(null);
  const clientRef = useRef<LiveStreamClient | null>(null);
  const browserControl = useRef<BrowserControl | null>(null);
  const controlRef = useRef<PreviewStreamControl | null>(null);
  const sectionRef = useRef<HTMLElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const pageRef = useRef<HTMLDivElement | null>(null);
  const insideRef = useRef<HTMLDivElement | null>(null);
  const resume = useRef<LiveResume & { key: string }>({ key: "", viewer: "" });
  const keepNow = useRef(false);
  keepNow.current = signInOpen || Boolean(signIn);
  const signInHandled = useRef(0);
  const signInUrl = useRef<string | null>(null);
  const personAt = useRef(0);
  const connectedAt = useRef(0);
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const latest = useRef({ onClosed, onEnded, painted });
  latest.current = { onClosed, onEnded, painted };

  useEffect(() => () => { browserControl.current?.close(); }, []);

  const connect = useCallback<SurfaceConnect>((size, events) => {
    const scope: Record<string, string> = scopedThread ? { threadId: scopedThread } : {};
    const together = { ...scope, together: "1" };
    const resumeKey = `${bot.id}\n${bot.browserProfile ?? ""}${scopedThread ? `\n${scopedThread}` : ""}`;
    if (resume.current.key !== resumeKey) resume.current = { key: resumeKey, viewer: "" };
    return createLiveStreamClient(bot.id, events, (body, viewerId) => api(withBrowserScope(`/api/bots/${encodeURIComponent(bot.id)}/browser/action`, scope), {
      method: "POST", body: JSON.stringify({ ...body, viewerId }), timeoutMs: 120_000,
    }), resume.current, together, size);
  }, [bot.id, bot.browserProfile, scopedThread]);

  const send = useCallback((input: PreviewStreamInput) => {
    personAt.current = Date.now();
    if (fixture) { setTabs((current) => fixtureInput(current, input)); return true; }
    if (!browserControl.current) return false;
    if (controlRef.current?.controller === "another-viewer") { setError(BROWSER_HELD_ELSEWHERE); return false; }
    setError("");
    if (input.type === "dialog") return clientRef.current?.send(input) ?? false;
    browserControl.current.interact(input);
    return true;
  }, [fixture]);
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
        onTakeStatus: (status) => { if (status === "stale") surfaceRef.current?.showNotice(t("browser.control.stale", { name: bot.name })); },
        onError: setError,
        onHalted: () => setError(t("browser.input.tooSlow")),
      });
      created.keep(keepNow.current);
      browserControl.current = created;
    }
  }, [bot.name]);
  useEffect(() => { browserControl.current?.keep(signInOpen || Boolean(signIn)); }, [signInOpen, signIn]);
  useEffect(() => {
    if (!signIn || !connected || signInHandled.current === signIn.nonce) return;
    signInHandled.current = signIn.nonce;
    signInUrl.current = signIn.url;
    browserControl.current?.keep(true);
    browserControl.current?.takeControl();
  }, [signIn, connected]);
  useEffect(() => {
    const url = signInUrl.current;
    if (!url || !connected || !heard) return;
    signInUrl.current = null;
    const current = tabsRef.current.find((tab) => tab.active) ?? tabsRef.current[0];
    if (!current || blankPage(current.url)) send({ type: "navigate", url });
  }, [connected, heard, send, signIn]);
  const botActed = useCallback(() => {
    const now = Date.now();
    if (now - personAt.current < PERSON_ECHO_MS || now - connectedAt.current < PERSON_ECHO_MS) return;
    setActedAt(now);
  }, []);
  const onMessage = useCallback((message: Readonly<Record<string, unknown>>) => {
    if (message.type === "tabs") {
      const next = tabsOf(message.tabs);
      setTabs(next);
      setHeard(true);
      if (!opening.current.done && next.length > 0 && next.every((tab) => blankPage(tab.url)) && browserControl.current) {
        opening.current = { quiet: true, done: true };
        browserControl.current.interact({ type: "navigate", url: START_PAGE });
        setTimeout(() => { opening.current.quiet = false; }, 15_000);
      } else if (next.some((tab) => !blankPage(tab.url))) opening.current.done = true;
      keepView(key, { tabs: next });
      const active = next.find((tab) => tab.active);
      if (active) setNav((current) => ({ ...current, url: active.url }));
      setPicked((chosen) => (chosen === null || chosen === active?.tabId || !next.some((tab) => tab.tabId === chosen) ? null : chosen));
      setClosingTabs((hidden) => (hidden.size && [...hidden].some((id) => !next.some((tab) => tab.tabId === id)) ? new Set([...hidden].filter((id) => next.some((tab) => tab.tabId === id))) : hidden));
      botActed();
    } else if (message.type === "url" && typeof message.url === "string") {
      setNav((current) => ({ ...current, url: message.url as string }));
    } else if (message.type === "history") {
      setNav((current) => ({ ...current, canGoBack: message.canGoBack === true, canGoForward: message.canGoForward === true, loading: message.loading === true }));
    } else if (message.type === "asleep") {
      latest.current.onEnded(latest.current.painted);
    }
  }, [key, botActed]);

  useEffect(() => {
    if (picked === null) return;
    const timer = setTimeout(() => setPicked(null), 2_500);
    return () => clearTimeout(timer);
  }, [picked]);

  const keepPicture = useCallback(() => {
    const kept = shownPagePicture();
    if (kept) keepView(key, { frame: kept });
  }, [key]);
  useLayoutEffect(() => keepPicture, [keepPicture]);

  const openedFrom = useRef(from);
  useLayoutEffect(() => {
    const from = openedFrom.current;
    const section = sectionRef.current, box = frameRef.current, inside = insideRef.current;
    if (!from || !section || !box || !inside || !canAnimate()) return;
    if (reduced()) { section.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: "ease-out" }); return; }
    const rect = box.getBoundingClientRect();
    const dx = from.left - rect.left, dy = from.top - rect.top;
    const right = Math.max(0, rect.width - from.width), bottom = Math.max(0, rect.height - from.height);
    const radius = from.height / 2;
    box.animate([
      { transform: `translate(${dx}px, ${dy}px)`, clipPath: `inset(0 ${right}px ${bottom}px 0 round ${radius}px)` },
      { transform: "none", clipPath: "inset(0 0 0 0 round 16px)" },
    ], { duration: MORPH_MS, easing: MORPH_EASE });
    inside.animate([{ opacity: 0 }, { opacity: 0, offset: 0.3 }, { opacity: 1 }], { duration: MORPH_MS, easing: "ease-out" });
    section.querySelector<HTMLElement>("[data-local-browser-header]")?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, delay: 110, easing: "ease-out", fill: "backwards" });
  }, []);

  const shown = tabs.filter((tab) => !closingTabs.has(tab.tabId));
  const active = shown.find((tab) => tab.active) ?? shown[0] ?? null;
  const selected = picked ?? active?.tabId ?? null;
  const ready = fixture !== null || (connected && heard);
  const shownNav = fixture ? { url: shown.find((tab) => tab.tabId === selected)?.url ?? "", loading: false, canGoBack: true, canGoForward: false } : nav;
  const headline = browserHeadline({ busy: bot.busy === true, turnStartedAt: bot.turnStartedAt ?? undefined, actedAt, working: fixture?.working });
  const words = computerInUse ? t("computer.botUsing", { name: bot.name, computer: computerInUse.name })
    : headline === "browsing" ? t("localBrowser.browsing", { name: bot.name }) : t("localBrowser.open");
  const noAnswer = lastViewHadNoPicture && !wasLive;
  const lastFrame = noAnswer ? null : keptView(key).frame ?? frame;
  const connecting = <><Spinner />{t("browser.panel.connecting")}</>;

  const select = (tab: StripTab) => { setPicked(tab.tabId); if (!send({ type: "tabSelect", tabId: tab.tabId })) setPicked(null); };
  const closeTab = (tab: StripTab) => {
    if (fixture) { send({ type: "tabClose", tabId: tab.tabId }); return; }
    if (send({ type: "tabClose", tabId: tab.tabId })) setClosingTabs((hidden) => new Set(hidden).add(tab.tabId));
  };
  const openTab = () => dispatch({ type: "openTab", tab: { kind: "browser", botId: bot.id } });
  const closeBrowser = () => {
    if (fixture) { latest.current.onClosed?.(); return; }
    setClosing(true);
    setError("");
    closeLocalBrowser(bot.id, bot.threadId).then(() => latest.current.onClosed?.(), () => { setClosing(false); setError(t("localBrowser.closeFailed")); });
  };

  return (
    <section ref={sectionRef} data-local-browser="live" data-wide={wide || undefined} aria-label={t("localBrowser.label", { name: bot.name })} className="flex flex-col gap-1.5">
      {!wide && <BrowserHeader bot={bot} words={words} closing={closing} ready={ready} onExpand={openTab} onClose={onClosed && closeBrowser}
        onKeyboard={phone ? () => surfaceRef.current?.focusPage() : undefined} />}
      <div ref={frameRef} data-local-browser-frame="" className={cn("relative flex w-full flex-col overflow-hidden rounded-[16px] p-1", FRAME_TONE)}>
        <div ref={insideRef} className="flex min-w-0 flex-col">
          {interactive && <TabStrip bot={bot} tabs={shown} selected={selected} wide={wide} ready={ready} onSelect={select} onClose={closeTab} onNew={() => send({ type: "tabNew", url: START_PAGE })} />}
          <BrowserToolbar nav={shownNav} ready={ready}
            onHistory={(delta) => send({ type: "history", delta })}
            onReload={() => send({ type: "reload" })}
            onAddress={(text) => {
              const url = resolveAddressBarInput(text);
              if (url) send({ type: "navigate", url });
              else if (text.trim()) setError(t("browser.panel.enterAddress"));
            }} />
          <div ref={pageRef} data-local-browser-page="" style={computerInUse && { aspectRatio: String(page ? page.width / page.height : COMPUTER_SCREEN_ASPECT) }}
            className={cn("relative m-1 overflow-hidden rounded-[12px] bg-composer", computerInUse ? "max-h-[70dvh]" : phone ? "h-[46dvh] min-h-[300px] max-h-[480px]" : "aspect-[16/10]")}>
            {fixture ? <FixturePage tab={shown.find((tab) => tab.tabId === selected) ?? null} /> : pageVisible ? (
              <div data-local-browser-surface={painted ? "painted" : "waiting"} className={cn("absolute inset-0 flex flex-col transition-opacity duration-150 ease-out", !interactive && "pointer-events-none", !painted && "opacity-0")} inert={!interactive || undefined}>
                <StreamSurface
                  key={bot.browserProfile ?? ""}
                  ref={surfaceRef}
                  connect={connect}
                  input={send}
                  label={t("localBrowser.page", { name: bot.name })}
                  onClient={onClient}
                  onControl={onControl}
                  onMessage={onMessage}
                  quietNotice={() => { if (!opening.current.quiet) return false; opening.current.quiet = false; return true; }}
                  onFirstFrame={() => { setPainted(true); setWasLive(true); }}
                  onViewport={({ width, height }) => setPage((last) => (last?.width === width && last.height === height ? last : { width, height }))}
                  onConnectedChange={(next) => { setConnected(next); if (!next) { keepPicture(); setHeard(false); setPainted(false); } if (next) { connectedAt.current = Date.now(); setError(""); } }}
                  onGone={(refusal) => { setConnected(false); latest.current.onEnded(latest.current.painted, refusal); }}
                />
              </div>
            ) : null}
            {painted && page && <BotPointer host={pageRef} botId={bot.id} color={bot.color} surface="browser" surfaceWidth={page.width} />}
            {!fixture && !painted && lastFrame && (
              <img src={lastFrame} alt="" aria-hidden="true" data-local-browser-kept="" draggable={false} className="pointer-events-none absolute inset-0 size-full object-contain" />
            )}
            {!fixture && !painted && lastFrame && wasLive && (
              <p role="status" className="pointer-events-none absolute inset-x-0 bottom-3 m-0 mx-auto flex w-fit items-center gap-1.5 rounded-xl bg-card px-3 py-2 text-small text-ink shadow-lg transition-opacity delay-500 duration-150 starting:opacity-0">{connecting}</p>
            )}
            {!interactive && (
              <Pressable data-local-browser-action="open-page" aria-label={t("localBrowser.expand")} onClick={openTab}
                className="absolute inset-0 z-10 cursor-zoom-in focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus max-md:cursor-default" />
            )}
            {!fixture && !painted && !lastFrame && (
              <div className="absolute inset-0 flex items-center justify-center gap-1.5 text-small text-ink/[0.56]">
                {computerInUse && noAnswer ? t("deviceScreen.noAnswer", { name: computerInUse.name }) : connecting}
              </div>
            )}
          </div>
        </div>
      </div>
      {signInHelp && (
        <SignInBanner
          help={signInHelp}
          askerName={bot.name}
          onError={(message) => setError(message ?? "")}
          onSettled={phone ? () => dispatch?.({ type: "toggleSettings", open: false }) : undefined}
        />
      )}
      <Problem at="inline" className="ps-1">{error}</Problem>
    </section>
  );
}
