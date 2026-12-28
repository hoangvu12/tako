import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ChevronLeft, ChevronRight, Clipboard, Keyboard, Maximize, Minimize, Monitor, RefreshCw, Send, X, type GlyphIcon } from "@/icons";
import { cn } from "@/lib/cn";
import type RFB from "@novnc/novnc";
import { connectDesktop, DesktopUnreachable, typeOnDesktop } from "@/lib/desktop-connection";
import { t } from "@/lib/i18n";
import { Button } from "@/components/atoms/Button";
import { IconButton } from "@/components/atoms/IconButton";
import { TextArea } from "@/components/atoms/TextArea";
import { useHeldMenuMotion, useMenuMotion } from "@/components/molecules/MenuMotion";
import { Notice } from "@/components/molecules/Notice";

function subscribeLocation(listener: () => void) {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
}
const locationHash = () => location.hash;

export function DesktopViewer() {
  const screen = useRef<HTMLDivElement>(null);
  const rfb = useRef<RFB | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [connection, setConnection] = useState<"connecting" | "connected" | "disconnected" | "invalid">("connecting");
  const connected = connection === "connected";
  const status = t(`desktopViewer.${connection}`);
  const [panel, setPanel] = useState<"keyboard" | "clipboard" | null>(null);
  const [expanded, setExpanded] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [controlError, setControlError] = useState("");
  const [clipboard, setClipboard] = useState("");
  const panelMotion = useHeldMenuMotion(panel);
  const handleMotion = useMenuMotion(!expanded);
  const keyboardPanel = panelMotion.value === "keyboard";
  const panelRef = useRef(panel);
  panelRef.current = panel;
  const [text, setText] = useState("");
  const hash = useSyncExternalStore(subscribeLocation, locationHash);
  const params = new URLSearchParams(hash.slice(1));
  const target = params.get("target");
  const threadId = params.get("threadId");

  useEffect(() => {
    setClipboard("");
    setText("");
    setPanel(null);
  }, [target, threadId]);

  useEffect(() => {
    const controller = new AbortController();
    let client: RFB | undefined;
    const oldTitle = document.title;
    document.title = t("desktopViewer.title");
    setConnection("connecting");
    void connectDesktop(screen.current!, target ?? "", {
      threadId,
      signal: controller.signal,
      events: { connected: () => setConnection("connected"), disconnected: () => setConnection("disconnected"), clipboard: setClipboard },
    }).then((connected) => {
      if (controller.signal.aborted) return connected.disconnect();
      client = connected;
      rfb.current = connected;
      connected.focusOnClick = panelRef.current === null;
    }, (error: unknown) => {
      if (!controller.signal.aborted) setConnection(error instanceof DesktopUnreachable && error.invalid ? "invalid" : "disconnected");
    });
    const disconnect = () => {
      controller.abort();
      client?.disconnect();
    };
    const restore = (event: PageTransitionEvent) => { if (event.persisted) setAttempt(value => value + 1); };
    window.addEventListener("pagehide", disconnect);
    window.addEventListener("pageshow", restore);
    return () => {
      disconnect();
      if (rfb.current === client) rfb.current = null;
      window.removeEventListener("pagehide", disconnect);
      window.removeEventListener("pageshow", restore);
      document.title = oldTitle;
    };
  }, [target, threadId, attempt]);

  useEffect(() => {
    if (rfb.current) {
      rfb.current.focusOnClick = panel === null;
    }
  }, [panel]);

  useEffect(() => {
    const update = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);

  const toggleFullscreen = async () => {
    setControlError("");
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      setControlError(t("desktopViewer.fullscreenFailed"));
    }
  };
  const closePanel = () => {
    setPanel(null);
    if (panel) document.getElementById(panel)?.focus();
  };
  const focusSoon = (id: string) => requestAnimationFrame(() => document.getElementById(id)?.focus());
  const togglePanel = (next: "keyboard" | "clipboard") => setPanel(value => value === next ? null : next);
  const slide = "transition-[width,translate,opacity] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none";

  return (
    <div data-desktop-viewer="" className="relative flex h-dvh overflow-hidden bg-app text-sm text-ink" style={{ paddingLeft: "env(safe-area-inset-left)", paddingRight: "env(safe-area-inset-right)" }}>
      <aside aria-label={t("desktopViewer.controls")} aria-hidden={!expanded} inert={!expanded} className={cn("z-10 flex shrink-0 items-center justify-center py-3", slide, expanded ? "w-[72px]" : "w-0")}>
        <div className={cn("flex max-h-full w-14 shrink-0 flex-col items-center gap-1 overflow-y-auto rounded-2xl border border-transparent bg-panel p-1 shadow-xl", slide, expanded ? "translate-x-0 opacity-100" : "-translate-x-12 opacity-0")}>
          <div className="relative flex h-11 w-11 shrink-0 items-center justify-center text-ink-secondary" title={status}>
            <Monitor size={20} aria-hidden="true" />
            <span className={cn("absolute right-2 bottom-2 size-2 rounded-full ring-2 ring-panel", connected ? "bg-success" : "bg-warning")} />
          </div>
          <div className="my-1 h-px w-7 shrink-0 bg-hairline" />
          <ViewerTool id="keyboard" label={t("desktopViewer.keyboard")} icon={Keyboard} disabled={!connected} active={panel === "keyboard"} expanded={panel === "keyboard"} onClick={() => togglePanel("keyboard")} />
          <ViewerTool id="clipboard" label={t("desktopViewer.clipboard")} icon={Clipboard} disabled={!connected} active={panel === "clipboard"} expanded={panel === "clipboard"} onClick={() => togglePanel("clipboard")} />
          {document.fullscreenEnabled && <ViewerTool id="fullscreen" label={t(fullscreen ? "desktopViewer.exitFullscreen" : "desktopViewer.fullscreen")} icon={fullscreen ? Minimize : Maximize} onClick={() => { void toggleFullscreen(); }} />}
          <div className="my-1 h-px w-7 shrink-0 bg-hairline" />
          <ViewerTool id="retry" label={t("desktopViewer.reconnect")} icon={RefreshCw} onClick={() => { setClipboard(""); setAttempt(value => value + 1); }} />
          <ViewerTool id="hide-controls" label={t("desktopViewer.hideControls")} icon={ChevronLeft} onClick={() => { setExpanded(false); setPanel(null); focusSoon("show-controls"); }} />
        </div>
      </aside>
      {handleMotion.shown && <div {...handleMotion.exitProps} className={cn("absolute left-0 top-1/2 z-10 -translate-y-1/2 rounded-r-2xl border border-l-0 border-transparent bg-panel p-1 shadow-xl", handleMotion.className)}>
        <ViewerTool id="show-controls" label={t("desktopViewer.showControls")} icon={ChevronRight} onClick={() => { setExpanded(true); focusSoon("hide-controls"); }} />
      </div>}

      <main className={cn("relative flex min-w-0 flex-1 items-center justify-center overflow-hidden bg-inset", !fullscreen && "my-2 mr-2 rounded-2xl border border-transparent", !fullscreen && !expanded && "ml-2")}>
        <div id="screen" ref={screen} role="application" aria-label={t("desktopViewer.title")} className={cn("overflow-hidden", fullscreen ? "h-full w-full" : "h-[95%] w-[95%]")} />
        <div id="status" className={connected ? "sr-only" : "pointer-events-none absolute inset-x-3 top-3 flex justify-center"}>
          <Notice tone={connected || connection === "connecting" ? "info" : "danger"} isWorking={connection === "connecting"}>{status}</Notice>
        </div>
        {controlError && <div className="absolute inset-x-3 bottom-3 flex justify-center"><Notice tone="danger" onDismiss={() => setControlError("")}>{controlError}</Notice></div>}
      </main>

      <a id="viewer-notice" href="/novnc-NOTICE.txt" target="_blank" rel="license noopener noreferrer" title={t("desktopViewer.notice")} aria-label={t("desktopViewer.notice")} className="absolute bottom-2 right-2 z-10 flex min-h-6 w-11 items-center justify-center rounded-lg bg-app/80 text-[10px] text-ink-secondary hover:text-ink hover:underline" style={{ marginRight: "env(safe-area-inset-right)", marginBottom: "env(safe-area-inset-bottom)" }}>noVNC</a>

      {panelMotion.shown && <section {...panelMotion.exitProps} aria-label={t(keyboardPanel ? "desktopViewer.keyboard" : "desktopViewer.clipboard")} onKeyDown={event => {
        if (event.key === "Escape") { event.stopPropagation(); closePanel(); }
      }} className={cn("absolute left-[72px] top-1/2 z-20 max-h-[calc(100dvh-24px)] w-[min(320px,calc(100%-84px))] -translate-y-1/2 overflow-y-auto rounded-2xl border border-transparent bg-panel p-4 shadow-2xl", panelMotion.className)} style={{ marginLeft: "env(safe-area-inset-left)" }}>
        <div className="mb-3 flex items-center justify-between gap-2">
          <h1 className="font-medium">{t(keyboardPanel ? "desktopViewer.keyboard" : "desktopViewer.clipboard")}</h1>
          <IconButton label={t("desktopViewer.closePanel")} onClick={closePanel}><X size={16} /></IconButton>
        </div>
        <form onSubmit={event => {
          event.preventDefault();
          if (!rfb.current || !connected || !keyboardPanel) return;
          typeOnDesktop(rfb.current, text);
          setText("");
        }}>
          <label className="mb-2 block text-xs leading-relaxed text-ink-secondary" htmlFor={keyboardPanel ? "text" : "clipboard-text"}>{t(keyboardPanel ? "desktopViewer.text" : "desktopViewer.clipboardHint")}</label>
          <TextArea id={keyboardPanel ? "text" : "clipboard-text"} size="card" rows={4} maxLength={keyboardPanel ? 4096 : 65536} autoComplete="off" autoCapitalize="off" spellCheck={false} value={keyboardPanel ? text : clipboard} disabled={!keyboardPanel && !connected} onValueChange={value => {
            if (keyboardPanel) setText(value);
            else {
              setClipboard(value);
              if (connected) rfb.current?.clipboardPasteFrom(value);
            }
          }} />
          {keyboardPanel && <Button id="send" type="submit" look="primary" size="card" icon={<Send />} disabled={!connected || !text} className="mt-3 w-full">{t("desktopViewer.send")}</Button>}
        </form>
        {keyboardPanel && <div className="mt-4 grid grid-cols-2 gap-2 border-t border-transparent pt-4">
          <Button size="card" disabled={!connected} onClick={() => rfb.current?.sendKey(0xff09, "Tab")}>{t("desktopViewer.keyTab")}</Button>
          <Button size="card" disabled={!connected} onClick={() => rfb.current?.sendKey(0xff1b, "Escape")}>{t("desktopViewer.keyEscape")}</Button>
          <span className="col-span-2 grid"><Button id="ctrl-alt-del" size="card" disabled={!connected} onClick={() => rfb.current?.sendCtrlAltDel()}>{t("desktopViewer.keyCtrlAltDel")}</Button></span>
        </div>}
      </section>}
    </div>
  );
}

function ViewerTool({ id, label, icon: Icon, disabled, active, expanded, onClick }: {
  id?: string; label: string; icon: GlyphIcon; disabled?: boolean; active?: boolean; expanded?: boolean; onClick: () => void;
}) {
  return <IconButton id={id} size="large" label={label} pressed={active} aria-expanded={expanded} disabled={disabled} onClick={onClick}><Icon size={19} strokeWidth={1.75} /></IconButton>;
}
