import { forwardRef, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { ArrowLeft, ArrowRight, Globe, Keyboard, Lock, Maximize, Plus, RotateCw, X } from "@/icons";

import { readableAddress } from "@/lib/browser-address";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { blankPage, pageTitle, siteOf, tabLetter } from "@/lib/local-browser";
import { siteIconUrl } from "@/lib/site-icon";
import { systemDialogs } from "@/lib/system-dialog";
import type { Bot } from "@/state/store";
import { BareField } from "@/components/atoms/BareField";
import { IconButton } from "@/components/atoms/IconButton";
import { Pressable } from "@/components/atoms/Pressable";
import { Spinner } from "@/components/atoms/Spinner";
import { BotAvatar } from "@/components/atoms/Avatar";
import { Button } from "@/components/atoms/Button";
import { Popover } from "@/components/molecules/Popover";

export interface BrowserNav {
  url: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
}

export interface StripTab {
  tabId: string;
  title: string;
  url: string;
  active: boolean;
}

export const FRAME_TONE = "bg-[color-mix(in_srgb,var(--color-composer),var(--color-ink)_6%)]";
const SLIDE = "cubic-bezier(0.2, 0, 0, 1)";

export const TAB_WIDTH = { narrow: 84, wide: 160 } as const;
export const TAB_GAP = 2;

const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export function tabName(tab: { title: string; url: string }): string {
  return blankPage(tab.url) ? t("browser.panel.newTab") : pageTitle(tab.title, tab.url) || siteOf(tab.url) || t("browser.panel.newTab");
}

export function SiteMark({ title, url }: { title: string; url: string }) {
  const icon = siteIconUrl(siteOf(url));
  const [loaded, setLoaded] = useState<string | null>(null);
  const shown = icon !== null && loaded === icon;
  if (blankPage(url)) return <Globe size={16} aria-hidden="true" className="shrink-0 text-ink/40" />;
  return (
    <span aria-hidden="true" className={cn("relative flex size-4 shrink-0 items-center justify-center overflow-hidden rounded-[4px] text-[10px] font-medium leading-none text-ink-secondary", !shown && "bg-ink/[0.08]")}>
      {!shown && tabLetter(title, url)}
      {icon && <img src={icon} alt="" draggable={false} onLoad={(event) => { if (event.currentTarget.naturalWidth > 1) setLoaded(icon); }}
        className={cn("absolute inset-0 size-full object-contain", !shown && "invisible")} />}
    </span>
  );
}

function useTabMotion(box: RefObject<HTMLDivElement | null>, order: string) {
  const lefts = useRef<Map<string, number> | null>(null);
  useLayoutEffect(() => {
    const strip = box.current;
    if (!strip) return;
    const items = [...strip.querySelectorAll<HTMLElement>("[data-local-browser-tab-item]")];
    const before = lefts.current;
    const now = new Map(items.map((item) => [item.dataset.localBrowserTabItem!, item.offsetLeft]));
    lefts.current = now;
    if (!before || reduced() || typeof Element.prototype.animate !== "function") return;
    for (const item of items) {
      const id = item.dataset.localBrowserTabItem!;
      const was = before.get(id);
      if (was === undefined) item.animate([{ opacity: 0, transform: "scale(0.94)" }, { opacity: 1, transform: "none" }], { duration: 200, easing: "ease-out" });
      else if (was !== now.get(id)) item.animate([{ transform: `translateX(${was - now.get(id)!}px)` }, { transform: "none" }], { duration: 220, easing: SLIDE });
    }
  }, [box, order]);
}

export function TabStrip({ bot, tabs, selected, wide, ready, onSelect, onClose, onNew }: {
  bot: Pick<Bot, "name">; tabs: readonly StripTab[]; selected: string | null; wide: boolean; ready: boolean;
  onSelect: (tab: StripTab) => void; onClose: (tab: StripTab) => void; onNew: () => void;
}) {
  const box = useRef<HTMLDivElement | null>(null);
  const width = wide ? TAB_WIDTH.wide : TAB_WIDTH.narrow;
  const index = tabs.findIndex((tab) => tab.tabId === selected);
  useTabMotion(box, `${tabs.map((tab) => tab.tabId).join("\n")}:${width}`);

  useEffect(() => {
    const strip = box.current;
    if (!strip) return;
    const edges = () => {
      strip.toggleAttribute("data-more-start", strip.scrollLeft > 1);
      strip.toggleAttribute("data-more-end", strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1);
    };
    edges();
    strip.addEventListener("scroll", edges, { passive: true });
    const watch = new ResizeObserver(edges);
    watch.observe(strip);
    return () => { strip.removeEventListener("scroll", edges); watch.disconnect(); };
  }, [tabs.length, width]);

  useEffect(() => {
    const strip = box.current;
    const tab = index < 0 ? null : strip?.querySelector<HTMLElement>(`[data-local-browser-tab-item="${CSS.escape(selected ?? "")}"]`);
    if (!strip || !tab) return;
    const left = tab.offsetLeft - 20, right = tab.offsetLeft + tab.offsetWidth + 20;
    const target = left < strip.scrollLeft ? left : right > strip.scrollLeft + strip.clientWidth ? right - strip.clientWidth : null;
    if (target !== null) strip.scrollTo({ left: Math.max(0, target), behavior: reduced() ? "auto" : "smooth" });
  }, [index, selected, tabs.length, width]);

  return (
    <div ref={box} role="tablist" aria-label={t("localBrowser.tabs", { name: bot.name })} data-local-browser-strip=""
      onWheel={(event) => { if (event.deltaY && !event.deltaX && box.current) box.current.scrollLeft += event.deltaY; }}
      className="browser-strip relative flex h-10 shrink-0 items-center overflow-x-auto overflow-y-hidden p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      style={{ gap: TAB_GAP }}>
      {index >= 0 && (
        <span aria-hidden="true" data-local-browser-highlight=""
          className="pointer-events-none absolute left-1 top-1 h-8 rounded-[10px] bg-composer transition-transform duration-200 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none"
          style={{ width, transform: `translateX(${index * (width + TAB_GAP)}px)` }} />
      )}
      {tabs.map((tab) => {
        const chosen = tab.tabId === selected;
        const name = tabName(tab);
        return (
          <div key={tab.tabId} role="presentation" data-local-browser-tab-item={tab.tabId} className="group/tab relative shrink-0" style={{ width }}>
            <Pressable role="tab" aria-selected={chosen} data-local-browser-tab={tab.tabId} title={name}
              disabled={!ready} onClick={() => { if (!chosen) onSelect(tab); }}
              className={cn("flex h-8 w-full cursor-pointer items-center gap-1.5 rounded-[10px] px-2 text-left text-[13px] leading-[18px] disabled:cursor-default",
                "transition-[background-color,color] duration-[120ms] ease-[ease] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus",
                chosen ? "text-ink" : "text-ink-secondary [@media(hover:hover)]:hover:bg-ink/[0.05] [@media(hover:hover)]:hover:text-ink")}>
              <span className="relative flex shrink-0">
                <SiteMark title={tab.title} url={tab.url} />
              </span>
              <span dir="auto" className="min-w-0 flex-1 truncate group-hover/tab:pe-5 group-focus-within/tab:pe-5 touch:pe-5">{name}</span>
            </Pressable>
            {ready && (
              <span className="absolute right-1 top-1 opacity-0 transition-opacity duration-[120ms] focus-within:opacity-100 group-hover/tab:opacity-100 group-focus-within/tab:opacity-100 touch:opacity-100">
                <IconButton square size="tight" data-local-browser-tab-close={tab.tabId} label={t("browser.panel.closeTab", { title: name })} onClick={() => onClose(tab)}><X size={11} /></IconButton>
              </span>
            )}
          </div>
        );
      })}
      <IconButton data-local-browser-action="new-tab" label={t("browser.panel.newTab")} disabled={!ready} onClick={onNew}><Plus size={16} /></IconButton>
    </div>
  );
}

export function addressText(url: string): string {
  if (blankPage(url)) return "";
  return readableAddress(url).replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/$/, "");
}

export const BrowserToolbar = forwardRef<HTMLInputElement, {
  nav: BrowserNav; ready: boolean; onHistory: (delta: -1 | 1) => void; onReload: () => void; onAddress: (text: string) => void;
}>(function BrowserToolbar({ nav, ready, onHistory, onReload, onAddress }, ref) {
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState(false);
  const secure = nav.url.startsWith("https://");
  const text = editing ? draft : addressText(nav.url);
  return (
    <form data-local-browser-toolbar="" className="flex h-10 shrink-0 items-center gap-0.5 p-1" onSubmit={(event) => {
      event.preventDefault();
      onAddress(draft);
      (event.currentTarget.querySelector("input") as HTMLInputElement | null)?.blur();
    }}>
      <IconButton data-local-browser-action="back" disabled={!ready || !nav.canGoBack} label={t("browser.panel.back")} onClick={() => onHistory(-1)}><ArrowLeft size={16} /></IconButton>
      <IconButton data-local-browser-action="forward" disabled={!ready || !nav.canGoForward} label={t("browser.panel.forward")} onClick={() => onHistory(1)}><ArrowRight size={16} /></IconButton>
      <IconButton data-local-browser-action="reload" disabled={!ready} label={nav.loading ? t("browser.panel.loadingReload") : t("browser.panel.reload")} title={t("screenLoad.reload")} onClick={onReload}>
        {nav.loading ? <Spinner size="icon" /> : <RotateCw size={16} />}
      </IconButton>
      <label className="ms-0.5 flex h-8 min-w-0 flex-1 cursor-text items-center gap-1.5 rounded-[10px] bg-composer px-2.5">
        {secure && !editing && <Lock size={12} aria-hidden="true" className="shrink-0 text-ink/40" />}
        <BareField ref={ref} data-local-browser-address="" aria-label={t("browser.panel.address")} readOnly={!ready} spellCheck={false} autoComplete="off"
          dir={text ? "ltr" : undefined}
          value={text}
          placeholder={t("browser.panel.searchAddress")}
          onValueChange={setDraft}
          onFocus={(event) => { setDraft(blankPage(nav.url) ? "" : readableAddress(nav.url)); setEditing(true); const field = event.target; queueMicrotask(() => field.select()); }}
          onBlur={() => setEditing(false)}
          onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.currentTarget.blur(); } }}
          className="h-full flex-1 text-ellipsis text-label" />
      </label>
    </form>
  );
});

export const BotLine = ({ bot, children }: { bot: Bot; children: ReactNode }) => (
  <span className="flex min-w-0 flex-1 items-center gap-2 ps-1">
    <span className="flex shrink-0"><BotAvatar bot={bot} size={16} animated={false} trackPointer={false} /></span>
    <span data-local-browser-status="" aria-live="polite" className="min-w-0 truncate text-[13px] leading-[18px] text-ink-secondary">{children}</span>
  </span>
);

export function BrowserHeader({ bot, words, closing, ready = true, onExpand, onClose, onKeyboard }: {
  bot: Bot; words: string; closing: boolean; ready?: boolean;
  onExpand: () => void; onClose?: () => void; onKeyboard?: () => void;
}) {
  return (
    <div data-local-browser-header="" className="flex h-8 items-center gap-1">
      <BotLine bot={bot}>{words}</BotLine>
      {onKeyboard && (
        <IconButton data-local-browser-action="keyboard" label={t("desktopViewer.keyboard")} disabled={!ready} onClick={onKeyboard}><Keyboard size={16} /></IconButton>
      )}
      <IconButton data-local-browser-action="expand" label={t("localBrowser.expand")} onClick={onExpand} className="max-md:hidden"><Maximize size={16} /></IconButton>
      {onClose && <CloseBrowser bot={bot} closing={closing} onClose={onClose} />}
    </div>
  );
}

function CloseBrowser({ bot, closing, onClose }: { bot: Bot; closing: boolean; onClose: () => void }) {
  const [asking, setAsking] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = (refocus: boolean) => {
    setAsking(false);
    if (refocus) trigger.current?.focus();
  };
  const askClose = () => {
    const dialogs = systemDialogs();
    if (dialogs) {
      void dialogs.alert({
        title: t("localBrowser.closeAsk"),
        message: t("localBrowser.closeBody", { name: bot.name }),
        confirmLabel: t("localBrowser.closeConfirm"),
        cancelLabel: t("localBrowser.cancel"),
      }).then((outcome) => { if (outcome === "confirm") onClose(); });
      return;
    }
    setAsking((on) => !on);
  };
  return (
    <>
      <IconButton ref={trigger} data-local-browser-action="close" aria-haspopup="dialog" aria-expanded={asking} label={t("localBrowser.close")} busy={closing} onClick={askClose}><X size={16} /></IconButton>
      <Popover open={asking} onClose={close} anchor={trigger} label={t("localBrowser.closeAsk")} initialFocus="[data-local-browser-action=close-cancel]" data-local-browser-confirm="" className="w-[248px] p-3">
        <p className="m-0 text-[13px] leading-[18px]">
          <span className="font-medium">{t("localBrowser.closeAsk")}</span>{" "}
          <span className="text-ink-secondary">{t("localBrowser.closeBody", { name: bot.name })}</span>
        </p>
        <div className="mt-3 flex justify-end gap-2">
          <Button data-local-browser-action="close-cancel" onClick={() => close(true)}>{t("localBrowser.cancel")}</Button>
          <Button look="primary" data-local-browser-action="close-confirm" onClick={() => { setAsking(false); onClose(); }}>{t("localBrowser.closeConfirm")}</Button>
        </div>
      </Popover>
    </>
  );
}
