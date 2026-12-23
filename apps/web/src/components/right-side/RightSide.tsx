import { useEffect, useRef, useState } from "react";
import { Reorder } from "motion/react";
import { cn } from "@/lib/cn";
import { escapeIsUnclaimed, leaveCaretInComposer } from "@/lib/composer-focus";
import { stepIndex } from "@/lib/tab-step";
import { t } from "@/lib/i18n";
import { emptyRightSide, frontTab, NEW_PAGE, openTabs, sideExpanded } from "@/state/right-side";
import { useStore, type Bot } from "@/state/store";
import { ChevronRight, Maximize2, Minimize2, Plus, X } from "../../icons";
import { BotAvatar } from "../Avatar";
import { DmFaces } from "../BotDm";
import { useCaptionChrome } from "../DesktopCapabilities";
import { RIGHT_SIDE_ID } from "../bot-panel/side-panel";
import { roundButtonCls } from "../ListRows";
import { NewPage } from "./NewPage";
import { kindOf, tabId, type SideTab } from "./tab-kinds";
import { useCloseTab } from "./use-close-tab";

export function RightSide({ bot, chatId }: { bot: Bot | undefined; chatId: string }) {
  const { state, dispatch } = useStore();
  const side = state.rightSide ?? emptyRightSide;
  const front = frontTab(side, chatId);
  const tabs = openTabs(side, chatId).filter((tab) => bot || tab.kind !== "bot");
  const expanded = sideExpanded(side, chatId);
  const onlyTheBot = tabs.length === 1 && front?.kind === "bot";
  const Draw = front && kindOf(front).Draw;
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
      {!onlyTheBot && <Strip tabs={tabs} front={front} bot={bot} expanded={expanded} />}
      <div role={onlyTheBot ? undefined : "tabpanel"} className="relative flex min-h-0 min-w-0 flex-1">
        {front && Draw ? <Draw key={tabId(front)} tab={front} bot={bot} /> : bot && <NewPage bot={bot} />}
      </div>
    </aside>
  );
}

function Strip({ tabs, front, bot, expanded }: { tabs: SideTab[]; front: SideTab | undefined; bot: Bot | undefined; expanded: boolean }) {
  const { dispatch } = useStore();
  const { dragProps, noDragStyle } = useCaptionChrome();
  const list = useRef<HTMLDivElement>(null);
  const frontId = front && tabId(front);
  const own = tabs.filter((tab) => tab.kind !== "bot" && kindOf(tab).belongsTo === "bot");
  const apps = tabs.filter((tab) => kindOf(tab).belongsTo === "app");
  useEffect(() => {
    const strip = list.current!;
    const keepFrontInView = new ResizeObserver(() => {
      const pill = strip.querySelector("[aria-selected=true]")?.parentElement?.getBoundingClientRect();
      if (!pill) return;
      const { left, right } = strip.getBoundingClientRect();
      strip.scrollLeft += Math.min(0, pill.left - left) + Math.max(0, pill.right - right);
    });
    for (const sized of [strip, ...strip.children]) keepFrontInView.observe(sized);
    return () => keepFrontInView.disconnect();
  }, [frontId]);
  return (
    <div {...dragProps} data-side-strip className="flex h-[60px] shrink-0 items-center gap-1 p-3">
      <div
        ref={list}
        role="tablist"
        aria-label={t("side.tabs")}
        style={noDragStyle}
        className="flex min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none]"
        onKeyDown={(event) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          event.preventDefault();
          const next = tabs[stepIndex(tabs.findIndex((tab) => tabId(tab) === frontId), event.key === "ArrowRight" ? 1 : -1, tabs.length)]!;
          dispatch({ type: "frontTab", id: tabId(next) });
          [...event.currentTarget.querySelectorAll<HTMLElement>("[role=tab]")][tabs.indexOf(next)]?.focus();
        }}
      >
        {tabs.filter((tab) => tab.kind === "bot").map((tab) => <Pill key="bot" tab={tab} bot={bot} isFront={frontId === tabId(tab)} />)}
        <MovablePills tabs={own} bot={bot} frontId={frontId} />
        <MovablePills tabs={apps} bot={bot} frontId={frontId} />
      </div>
      {bot && <PlusButton isFront={!front} />}
      {front && kindOf(front).expands(front) && (
        <button type="button" data-side-expand aria-pressed={expanded} aria-label={t(expanded ? "side.collapse" : "side.expand")} title={t(expanded ? "side.collapse" : "side.expand")}
          onClick={() => dispatch({ type: "expandSide", expanded: !expanded })} style={noDragStyle} className={cn(roundButtonCls, "ms-auto max-md:hidden")}>
          {expanded ? <Minimize2 size={14} aria-hidden="true" /> : <Maximize2 size={14} aria-hidden="true" />}
        </button>
      )}
      <button type="button" data-side-hide aria-label={t("side.hide")} title={t("side.hide")} onClick={() => dispatch({ type: "closeSide" })} style={noDragStyle} className={cn(roundButtonCls, "ms-auto md:hidden")}>
        <ChevronRight size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

function MovablePills({ tabs, bot, frontId }: { tabs: SideTab[]; bot: Bot | undefined; frontId: string | undefined }) {
  const { dispatch } = useStore();
  const [dragging, setDragging] = useState(false);
  const group = useRef<HTMLDivElement>(null);
  if (!tabs.length) return null;
  return (
    <Reorder.Group ref={group} as="div" role="presentation" axis="x" values={tabs.map(tabId)} onReorder={(ids) => dispatch({ type: "orderTabs", ids })} className="flex items-center gap-1">
      {tabs.map((tab) => (
        <Reorder.Item as="div" role="presentation" key={tabId(tab)} value={tabId(tab)} dragConstraints={group} dragElastic={0} onDragStart={() => setDragging(true)} onDragEnd={() => setDragging(false)}
          transition={dragging ? undefined : { layout: { duration: 0 } }} className="shrink-0">
          <Pill tab={tab} bot={bot} isFront={frontId === tabId(tab)} />
        </Reorder.Item>
      ))}
    </Reorder.Group>
  );
}

function Pill({ tab, bot, isFront }: { tab: SideTab; bot: Bot | undefined; isFront: boolean }) {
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
  return (
    <div
      role="presentation"
      data-side-tab={tab.kind}
      onMouseDown={leaveCaretInComposer}
      onAuxClick={(event) => { if (event.button === 1 && closes) close(); }}
      className={cn("flex h-9 shrink-0 items-center rounded-full text-[14px] leading-5", isFront ? "bg-ink/[0.1] text-ink" : "text-ink-secondary hover:bg-ink/[0.05] hover:text-ink")}
    >
      <button
        type="button"
        role="tab"
        aria-selected={isFront}
        tabIndex={isFront ? 0 : -1}
        title={title}
        onPointerDown={(event) => { if (event.button === 0) bringToFront(); }}
        onClick={bringToFront}
        className={cn("flex h-9 min-w-0 cursor-pointer items-center gap-2 rounded-full ps-3 focus-visible:outline-none focus-visible:inset-ring-2 focus-visible:inset-ring-focus", isFront && closes ? "pe-1" : "pe-3.5")}
      >
        {Icon === "two-faces" ? tab.kind === "dm" && <DmFaces botId={tab.botId} withBotId={tab.withBotId} size={20} />
          : typeof Icon !== "string" ? <Icon size={16} aria-hidden="true" className="shrink-0" /> : face && <BotAvatar bot={face} state="idle" size={20} animated={false} />}
        <span dir="auto" className="max-w-[180px] truncate">{title}</span>
      </button>
      {isFront && closes && (
        <button type="button" data-side-close aria-label={t("side.closeTab", { name: title })} title={t("side.closeTab", { name: title })} onClick={close}
          className="me-1.5 flex size-6 cursor-pointer items-center justify-center rounded-full text-ink-secondary hover:bg-ink/[0.08] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
          <X size={14} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export function PlusButton({ isFront = false }: { isFront?: boolean }) {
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
