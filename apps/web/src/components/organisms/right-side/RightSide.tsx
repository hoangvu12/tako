import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Reorder } from "motion/react";
import { cn } from "@/lib/cn";
import { escapeIsUnclaimed, leaveCaretInComposer } from "@/lib/composer-focus";
import { stepIndex } from "@/lib/tab-step";
import { t } from "@/lib/i18n";
import { PHONE_LAYOUT, useMediaQuery } from "@/lib/use-media-query";
import { emptyRightSide, frontTab, NEW_PAGE, openTabs, sideExpanded } from "@/state/right-side";
import { useStore, type Bot } from "@/state/store";
import { ChevronRight, Loader2, Maximize2, Minimize2, PanelRight, Plus, X } from "@/icons";
import { BotAvatar } from "@/components/atoms/Avatar";
import { DmFaces } from "@/components/organisms/chat/BotDm";
import { useCaptionChrome } from "@/components/organisms/app-frame/DesktopCapabilities";
import { PanelPlaceholder } from "@/components/organisms/bot-panel/PanelPlaceholder";
import { PanelShareMenu } from "@/components/organisms/bot-panel/PanelShareMenu";
import { RIGHT_SIDE_ID } from "./side-panel";
import { BotSettingsDialog } from "@/components/organisms/app-frame/lazy-screens";
import { roundButtonCls } from "@/components/molecules/ListRows";
import { OnBotDevice } from "@/components/organisms/app-frame/OnBotDevice";
import { LiveViewStop } from "./LiveViewStop";
import { NewPage } from "./NewPage";
import { kindOf, tabId, type SideTab } from "./tab-kinds";
import { useCloseTab } from "./use-close-tab";

export function RightSide({ bot, loading = false, chatId }: { bot: Bot | undefined; loading?: boolean; chatId: string }) {
  const { state, dispatch } = useStore();
  const side = state.rightSide ?? emptyRightSide;
  const front = frontTab(side, chatId);
  const tabs = loading ? [] : openTabs(side, chatId).filter((tab) => bot || tab.kind !== "bot");
  const expanded = sideExpanded(side, chatId);
  const Draw = front && front.kind !== "bot" ? kindOf(front).Draw : undefined;
  useEffect(() => {
    if (!expanded) return;
    const onKey = (event: KeyboardEvent) => {
      const { target } = event;
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || !(target instanceof Element)) return;
      if (!escapeIsUnclaimed(target, target === document.body)) return;
      event.preventDefault();
      dispatch({ type: "expandSide", expanded: false });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded, dispatch]);
  return (
    <aside id={RIGHT_SIDE_ID} aria-label={t("side.label")} className="flex h-full w-full min-w-0 flex-col bg-app text-ink">
      <Strip tabs={tabs} front={front} bot={bot} loading={loading} chatId={chatId} expanded={expanded} />
      <div role="tabpanel" className="relative flex min-h-0 min-w-0 flex-1">
        {front?.kind === "bot" ? bot ? <div className="flex h-full w-full"><BotSettingsDialog key={bot.id} bot={bot} /></div> : <PanelPlaceholder />
          : front && Draw ? <Draw key={tabId(front)} tab={front} bot={bot} /> : bot && <NewPage bot={bot} />}
      </div>
    </aside>
  );
}

function Strip({ tabs, front, bot, loading, chatId, expanded }: { tabs: SideTab[]; front: SideTab | undefined; bot: Bot | undefined; loading: boolean; chatId: string; expanded: boolean }) {
  const { dispatch } = useStore();
  const { dragProps, noDragStyle } = useCaptionChrome();
  const phoneWidth = useMediaQuery(PHONE_LAYOUT);
  const hideLabel = t(phoneWidth ? "side.hide" : "botPanel.closePanel");
  const list = useRef<HTMLDivElement>(null);
  const frontId = front && tabId(front);
  const tabStopId = frontId ?? (tabs[0] && tabId(tabs[0]));
  const own = tabs.filter((tab) => tab.kind !== "bot" && kindOf(tab).belongsTo === "bot");
  const apps = tabs.filter((tab) => kindOf(tab).belongsTo === "app");
  useEffect(() => {
    const strip = list.current!;
    const keepFrontInView = new ResizeObserver(() => {
      const pill = strip.querySelector("[aria-selected=true]")?.parentElement?.getBoundingClientRect();
      if (!pill) return;
      const { left, right } = strip.getBoundingClientRect();
      strip.scrollLeft += Math.min(pill.left - left, Math.max(0, pill.right - right));
    });
    for (const sized of [strip, ...strip.children]) keepFrontInView.observe(sized);
    return () => keepFrontInView.disconnect();
  }, [frontId]);
  const whatTakesRoom = [frontId, bot?.name, ...tabs.map((tab) => `${tabId(tab)} ${kindOf(tab).title(tab, bot)}`)].join("\n");
  useLayoutEffect(() => {
    const strip = list.current!;
    const tablist = strip.parentElement!;
    const overflowsWith = (named: "all" | "front" | "none") => {
      tablist.dataset.tabsNamed = named;
      return strip.scrollWidth > strip.clientWidth;
    };
    const nameAsManyAsFit = () => { if (overflowsWith("all") && overflowsWith("front")) overflowsWith("none"); };
    nameAsManyAsFit();
    const whenTheRowResizes = new ResizeObserver(nameAsManyAsFit);
    whenTheRowResizes.observe(tablist.parentElement!);
    return () => whenTheRowResizes.disconnect();
  }, [whatTakesRoom]);
  return (
    <div {...dragProps} data-side-strip className="@container flex h-[60px] shrink-0 items-center gap-1 p-3 pr-[var(--caption-room,0.75rem)]">
      <div
        role="tablist"
        aria-label={t("side.tabs")}
        style={noDragStyle}
        className="group/tabs flex min-w-0 items-center gap-1 not-data-[tabs-named=all]:flex-1"
        onKeyDown={(event) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          event.preventDefault();
          const next = tabs[stepIndex(tabs.findIndex((tab) => tabId(tab) === frontId), event.key === "ArrowRight" ? 1 : -1, tabs.length)]!;
          dispatch({ type: "frontTab", id: tabId(next) });
          [...event.currentTarget.querySelectorAll<HTMLElement>("[role=tab]")][tabs.indexOf(next)]?.focus();
        }}
      >
        {loading && <LoadingPill />}
        {tabs.filter((tab) => tab.kind === "bot").map((tab) => <Pill key="bot" tab={tab} bot={bot} isFront={frontId === tabId(tab)} isTabStop={tabStopId === tabId(tab)} />)}
        <div ref={list} role="presentation" className="flex min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none] empty:hidden group-not-data-[tabs-named=all]/tabs:flex-1">
          <MovablePills tabs={own} bot={bot} frontId={frontId} tabStopId={tabStopId} />
          <MovablePills tabs={apps} bot={bot} frontId={frontId} tabStopId={tabStopId} />
        </div>
      </div>
      {bot && <PlusButton isFront={!front} />}
      <div style={noDragStyle} className="ms-auto flex shrink-0 items-center gap-2">
        {(front?.kind === "browser" || front?.kind === "computer") && <LiveViewStop botId={front.botId} shows={front.kind} coversChat={expanded} />}
        <div className="flex w-9">
          {front?.kind === "bot" && bot && !bot.fromIndex && <OnBotDevice of={bot}><PanelShareMenu bot={bot} /></OnBotDevice>}
          {front && kindOf(front).expands(front) && (
            <button type="button" data-side-expand aria-pressed={expanded} aria-label={t(expanded ? "side.collapse" : "side.expand")} title={t(expanded ? "side.collapse" : "side.expand")}
              onClick={() => dispatch({ type: "expandSide", expanded: !expanded })} className={cn(roundButtonCls, "max-md:hidden")}>
              {expanded ? <Minimize2 size={14} aria-hidden="true" /> : <Maximize2 size={14} aria-hidden="true" />}
            </button>
          )}
        </div>
        <button type="button" data-side-hide aria-label={hideLabel} title={hideLabel} onClick={() => dispatch({ type: "closeSide", chatId })} className={roundButtonCls}>
          {phoneWidth ? <ChevronRight size={14} aria-hidden="true" /> : <PanelRight size={16} aria-hidden="true" />}
        </button>
      </div>
    </div>
  );
}

function LoadingPill() {
  return (
    <span aria-hidden="true" className="flex h-9 shrink-0 items-center gap-2 ps-3 pe-3.5 motion-safe:animate-pulse">
      <span className="size-5 rounded-full bg-ink/[0.06]" />
      <span className="h-3.5 w-12 rounded-md bg-ink/[0.06] @max-[416px]:hidden" />
    </span>
  );
}

function MovablePills({ tabs, bot, frontId, tabStopId }: { tabs: SideTab[]; bot: Bot | undefined; frontId: string | undefined; tabStopId: string | undefined }) {
  const { dispatch } = useStore();
  const [dragging, setDragging] = useState(false);
  const group = useRef<HTMLDivElement>(null);
  if (!tabs.length) return null;
  return (
    <Reorder.Group ref={group} as="div" role="presentation" axis="x" values={tabs.map(tabId)} onReorder={(ids) => dispatch({ type: "orderTabs", ids })}
      className={cn("flex shrink-0 items-center gap-1", tabs.some((tab) => tabId(tab) === frontId) && "group-data-[tabs-named=front]/tabs:min-w-0 group-data-[tabs-named=front]/tabs:shrink")}>
      {tabs.map((tab) => (
        <Reorder.Item as="div" role="presentation" key={tabId(tab)} value={tabId(tab)} dragConstraints={group} dragElastic={0} onDragStart={() => setDragging(true)} onDragEnd={() => setDragging(false)}
          transition={dragging ? undefined : { layout: { duration: 0 } }} className={cn("shrink-0", frontId === tabId(tab) && "group-data-[tabs-named=front]/tabs:min-w-24 group-data-[tabs-named=front]/tabs:shrink")}>
          <Pill tab={tab} bot={bot} isFront={frontId === tabId(tab)} isTabStop={tabStopId === tabId(tab)} />
        </Reorder.Item>
      ))}
    </Reorder.Group>
  );
}

function Pill({ tab, bot, isFront, isTabStop }: { tab: SideTab; bot: Bot | undefined; isFront: boolean; isTabStop: boolean }) {
  const { state, dispatch } = useStore();
  const closeTab = useCloseTab();
  const id = tabId(tab);
  const kind = kindOf(tab);
  const Icon = kind.icon(tab);
  const title = kind.title(tab, bot);
  const face = "botId" in tab ? state.bots.find((one) => one.id === tab.botId) : bot;
  const bringToFront = () => { if (!isFront) dispatch({ type: "frontTab", id }); };
  const close = () => void closeTab(tab);
  const closes = tab.kind !== "bot";
  const isWorking = tab.kind === "helper" && face?.tasks?.some((task) => task.threadId === tab.threadId && task.busy);
  return (
    <div
      role="presentation"
      data-side-tab={tab.kind}
      data-front={isFront ? "" : undefined}
      onMouseDown={leaveCaretInComposer}
      onAuxClick={(event) => { if (event.button === 1 && closes) close(); }}
      className={cn("group/tab relative flex h-9 shrink-0 items-center rounded-full text-[14px] leading-5", isFront ? "bg-ink/[0.1] text-ink" : "text-ink-secondary hover:bg-ink/[0.05] hover:text-ink")}
    >
      <button
        type="button"
        role="tab"
        aria-selected={isFront}
        tabIndex={isTabStop ? 0 : -1}
        onPointerDown={(event) => { if (event.button === 0) bringToFront(); }}
        onClick={bringToFront}
        className={cn("flex h-9 min-w-0 cursor-pointer items-center gap-2 rounded-full ps-3 focus-visible:outline-none focus-visible:inset-ring-2 focus-visible:inset-ring-focus", closes ? "pe-7 icon-tab:w-9 icon-tab:justify-center icon-tab:px-0" : "pe-3.5")}
      >
        {Icon === "two-faces" ? tab.kind === "dm" && <DmFaces botId={tab.botId} withBotId={tab.withBotId} size={20} />
          : typeof Icon !== "string" ? <Icon size={16} aria-hidden="true" className="shrink-0" /> : face && <BotAvatar bot={face} state="idle" size={20} animated={false} />}
        <span dir="auto" data-tip-clipped={title} className={cn("truncate", closes ? "max-w-[min(180px,25cqw)] group-data-[tabs-named=front]/tabs:max-w-[180px] icon-tab:absolute icon-tab:inset-0 icon-tab:max-w-none icon-tab:px-4.5 icon-tab:opacity-0" : "max-w-[min(180px,18cqw)] @max-[416px]:absolute @max-[416px]:inset-0 @max-[416px]:max-w-none @max-[416px]:px-5 @max-[416px]:opacity-0")}>{title}</span>
      </button>
      {closes && (
        <button type="button" data-side-close tabIndex={isFront ? 0 : -1} aria-label={t("side.closeTab", { name: title })} title={t("side.closeTab", { name: title })} onClick={close}
          className={cn("peer pointer-events-none absolute end-1.5 flex size-5 cursor-pointer items-center justify-center rounded-full text-ink-secondary opacity-0 hover:bg-ink/[0.08] hover:text-ink group-hover/tab:pointer-events-auto group-hover/tab:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus touch:pointer-events-auto touch:opacity-100", isFront ? "icon-tab:inset-0 icon-tab:size-9 icon-tab:bg-raised icon-tab:hover:bg-raised" : "touch:hidden icon-tab:end-0 icon-tab:top-0 icon-tab:size-4 icon-tab:bg-raised icon-tab:hover:bg-raised")}>
          <X size={12} aria-hidden="true" />
        </button>
      )}
      {isWorking && (
        <span className={cn("pointer-events-none absolute end-2.5 icon-tab:end-0.5 icon-tab:bottom-0.5 text-success group-hover/tab:opacity-0 peer-focus-visible:opacity-0 touch:opacity-0", !isFront && "touch:opacity-100")}>
          <Loader2 size={12} role="img" aria-label={t("chat.activity.working")} className="motion-safe:animate-spin" />
        </span>
      )}
    </div>
  );
}

function PlusButton({ isFront }: { isFront: boolean }) {
  const { dispatch } = useStore();
  const { noDragStyle } = useCaptionChrome();
  return (
    <button type="button" data-side-plus aria-pressed={isFront} aria-label={t("side.new")} title={t("side.new")} onMouseDown={leaveCaretInComposer} style={noDragStyle}
      onClick={() => dispatch({ type: "frontTab", id: NEW_PAGE })}
      className={cn("flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus", isFront ? "bg-ink/[0.1] text-ink" : "text-ink-secondary hover:bg-ink/[0.05] hover:text-ink")}>
      <Plus size={16} aria-hidden="true" />
    </button>
  );
}
