import { use, useEffect, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from "react";

import { IconButton } from "@/components/atoms/IconButton";
import { IconTab, IconTabList } from "@/components/atoms/IconTabs";
import { InstanceProviderMark } from "@/components/atoms/icons/ProviderIcons";
import { InDrawer } from "@/components/molecules/Window";
import { Plus, Star } from "@/icons";
import { cn } from "@/lib/cn";
import { dropAi, stepAi } from "@/lib/ai-order";
import { t } from "@/lib/i18n";
import { STARRED_TAB, type PickerAiTab } from "@/lib/model-picker-tabs";
import type { MenuGroup } from "@/lib/simple-model-menu";
import type { PickerFirstTab } from "./ModelPickerFace";

const AI_DRAG_TYPE = "application/x-tako-ai";
const DROP_LINES = "data-ai-dragging:opacity-40"
  + " before:pointer-events-none before:absolute before:inset-y-1 before:-start-[2px] before:w-0.5 before:rounded-full before:bg-accent before:opacity-0 data-[ai-drop=before]:before:opacity-100"
  + " after:pointer-events-none after:absolute after:inset-y-1 after:-end-[2px] after:w-0.5 after:rounded-full after:bg-accent after:opacity-0 data-[ai-drop=after]:after:opacity-100";

const FADED_WHERE_IT_GOES_ON = "scroll-px-9 [--fade-left:0px] [--fade-right:0px] data-more-left:[--fade-left:24px] data-more-right:[--fade-right:24px]"
  + " [mask-image:linear-gradient(to_right,transparent,#000_var(--fade-left),#000_calc(100%-var(--fade-right)),transparent)]";

const clearDrag = (from: Element) => {
  for (const element of from.closest("[role=tablist]")?.querySelectorAll<HTMLElement>("[data-ai-drop], [data-ai-dragging]") ?? []) {
    delete element.dataset.aiDrop;
    delete element.dataset.aiDragging;
  }
};
const isAltStep = (event: KeyboardEvent) => event.altKey && (event.key === "ArrowLeft" || event.key === "ArrowRight");
const staysOnThePage = (event: KeyboardEvent) => { if (isAltStep(event)) event.preventDefault(); };
const sideOf = (event: DragEvent<HTMLElement>) => {
  const rect = event.currentTarget.getBoundingClientRect();
  const isFirstHalf = event.clientX < rect.left + rect.width / 2;
  return isFirstHalf === (getComputedStyle(event.currentTarget).direction !== "rtl") ? "before" as const : "after" as const;
};

export function PickerTabStrip({ tabs, firstTab, shown, accountOf, onReorder, onMore, onPress }: {
  tabs: readonly PickerAiTab[];
  firstTab?: PickerFirstTab;
  shown: string;
  accountOf: (tab: PickerAiTab) => MenuGroup;
  onReorder?: (instanceIds: string[]) => void;
  onMore?: () => void;
  onPress: () => void;
}) {
  const iconSize = use(InDrawer) ? 20 : 16;
  const strip = useRef<HTMLDivElement>(null);
  const status = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    strip.current?.querySelector<HTMLElement>("[aria-selected=true]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [shown]);
  const [goesOn, setGoesOn] = useState({ left: false, right: false });
  const measure = () => {
    const box = strip.current!.getBoundingClientRect();
    const shownTabs = [...strip.current!.children].map((one) => one.getBoundingClientRect());
    const left = shownTabs.some((one) => one.left < box.left - 1), right = shownTabs.some((one) => one.right > box.right + 1);
    setGoesOn((was) => (was.left === left && was.right === right ? was : { left, right }));
  };
  useEffect(measure);
  const ids = tabs.map((one) => one.id);
  const canReorder = Boolean(onReorder) && ids.length > 1;
  const move = (moving: string, next: string[]) => {
    if (!onReorder || next.every((id, index) => id === ids[index])) return;
    onReorder(next.flatMap((id) => tabs.find((one) => one.id === id)!.accounts.map((account) => account.instance.instanceId)));
    status.current!.textContent = t("sidebar.section.moved", { name: accountOf(tabs.find((one) => one.id === moving)!).provider, position: next.indexOf(moving) + 1, count: next.length });
  };
  const stepWithAlt = (id: string) => (event: KeyboardEvent<HTMLElement>) => {
    if (!isAltStep(event)) return;
    event.preventDefault();
    event.stopPropagation();
    const isForward = (event.key === "ArrowRight") === (getComputedStyle(event.currentTarget).direction !== "rtl");
    move(id, stepAi(ids, id, isForward ? 1 : -1));
  };
  const moves = (id: string) => !canReorder ? {} : {
    draggable: true,
    "aria-keyshortcuts": "Alt+ArrowLeft Alt+ArrowRight",
    onKeyDown: stepWithAlt(id),
    onDragStart: (event: DragEvent<HTMLElement>) => {
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData(AI_DRAG_TYPE, id);
      event.currentTarget.dataset.aiDragging = "";
    },
    onDragEnd: (event: DragEvent<HTMLElement>) => clearDrag(event.currentTarget),
    onDragOver: (event: DragEvent<HTMLElement>) => {
      if (!event.dataTransfer.types.includes(AI_DRAG_TYPE)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      if (!event.currentTarget.hasAttribute("data-ai-dragging")) event.currentTarget.dataset.aiDrop = sideOf(event);
    },
    onDragLeave: (event: DragEvent<HTMLElement>) => { delete event.currentTarget.dataset.aiDrop; },
    onDrop: (event: DragEvent<HTMLElement>) => {
      const moving = event.dataTransfer.getData(AI_DRAG_TYPE);
      if (!moving) return;
      event.preventDefault();
      const place = sideOf(event);
      clearDrag(event.currentTarget);
      if (moving !== id) move(moving, dropAi(ids, moving, id, place));
    },
  };
  const tab = (id: string, label: string, mark: ReactNode, more: object = {}) => (
    <IconTab key={id} value={id} data-picker-tab={id} label={label} onClick={onPress} onKeyDown={staysOnThePage} className={DROP_LINES} {...more}>{mark}</IconTab>
  );
  const providers = tabs.map((one) => accountOf(one).provider);
  return (
    <div className="flex h-10 shrink-0 items-center gap-0.5 px-1.5 pt-1.5 touch:h-[46px] drawer:h-auto drawer:px-4 drawer:pb-2 drawer:pt-0">
      <IconTabList label={t("model.picker.tabs")} className="flex-1">
        {tab(STARRED_TAB, t("model.picker.starred"), <Star size={iconSize} fill={shown === STARRED_TAB ? "currentColor" : "none"} aria-hidden="true" />)}
        <div ref={strip} role="presentation" data-more-left={goesOn.left || undefined} data-more-right={goesOn.right || undefined} onScroll={measure}
          className={cn("flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] drawer:gap-1", FADED_WHERE_IT_GOES_ON)}>
          {firstTab && tab(firstTab.id, firstTab.label, firstTab.mark)}
          {tabs.map((one) => {
            const { provider, label, instance } = accountOf(one);
            const isShared = providers.filter((name) => name === provider).length > 1;
            return tab(one.id, isShared ? label : provider, <InstanceProviderMark instance={instance} size={iconSize} />, moves(one.id));
          })}
        </div>
      </IconTabList>
      {onMore && <IconButton square size="row" className="drawer:me-1.5" data-picker-more="" label={t("model.picker.connectTab")} onClick={onMore}><Plus size={16} aria-hidden="true" /></IconButton>}
      {canReorder && <span ref={status} role="status" className="sr-only" />}
    </div>
  );
}
