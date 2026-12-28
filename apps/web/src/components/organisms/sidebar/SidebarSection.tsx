import { memo } from "react";

import { Pressable } from "@/components/atoms/Pressable";
import { Fold } from "@/components/molecules/Fold";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { sidebarSectionAttention } from "@/lib/sidebar-attention";
import { PINNED_SECTION_ID, type SectionDropPlace } from "@/lib/sidebar-layout";
import type { AppState, Bot } from "@/state/store";
import { useStorePart } from "@/state/store-part";
import { sameContent, sameFields } from "./same";
import { sectionHeading, sectionLabel } from "./section-label";
import { sidebarBotActivityTasks } from "./SidebarBotActivity";
import { SidebarBotRow, type RowPlace } from "./SidebarBotRow";
import type { OrderedSection } from "./sidebar-order";
import { SidebarSectionHeader, type SectionHeaderProps } from "./SidebarSectionHeader";
import type { SectionActions } from "./use-sidebar-sections";

export interface RowsPlace extends Pick<RowPlace, "rail" | "drag" | "stepsByKey" | "locale"> {
  mainBot: string | null;
  onlyTabStop: string | null;
  lifted: string | null;
}

interface SectionProps extends RowsPlace, Pick<SectionHeaderProps, "hasMenu" | "reorderable" | "dragging" | "dropInto" | "naming"> {
  section: OrderedSection;
  headless: boolean;
  startsWithLine: boolean;
  collapsed: boolean;
  animated: boolean;
  foldable: boolean;
  dropMark: SectionDropPlace | null;
  dropList?: string;
  actions: SectionActions;
}

const RAIL_PINS_AS_TALL_AS_ONE_ROW_OF_TILES = "min-h-[116px]";

export function RailSectionMark({ name, line, folded }: { name: string; line: boolean; folded?: number }) {
  return (
    <div data-sidebar-rail-mark="" title={name} className="flex h-[30px] shrink-0 items-center justify-center">
      {folded !== undefined
        ? <span className="text-[12px] tabular-nums leading-4 tracking-[0.015em] text-ink-secondary">{folded}</span>
        : line && <span aria-hidden="true" data-sidebar-rail-separator="" className="h-px w-8 bg-hairline/70" />}
    </div>
  );
}

const DropLine = () => <div className="mx-2 h-0.5 rounded-full bg-accent" />;

const botsIn = (state: AppState, ids: readonly string[]): Bot[] => ids.flatMap((id) => state.bots.find((bot) => bot.id === id) ?? []);

const queuedIn = (state: AppState, ids: readonly string[]): string[] => botsIn(state, ids).flatMap((bot) =>
  sidebarBotActivityTasks(bot, state.pendingQueued).filter((task) => task.queued).map((task) => `${bot.name}: ${task.title}`));

function QueuedInside({ id, queued, rail, onOpen }: { id: string; queued: readonly string[]; rail: boolean; onOpen: (id: string) => void }) {
  const list = `${t("task.queued")} · ${queued.join(", ")}`;
  return (
    <Pressable onClick={() => onOpen(id)} title={list} aria-label={`${t("sidebar.section.expand", { name: sectionLabel(id) })} · ${list}`}
      className={cn("mb-1 inline-flex h-7 items-center rounded-full bg-raised/50 text-[13px] font-medium leading-4 text-ink-secondary hover:text-ink", rail ? "self-center px-2.5" : "mx-3 self-start px-3")}>
      {rail ? queued.length : `${t("task.queued")} · ${queued.length}`}
    </Pressable>
  );
}

export const SidebarSection = memo(function SidebarSection({
  section: { id, chiefs, bots }, headless, startsWithLine, collapsed, animated, foldable, dropMark, dropList, actions,
  hasMenu, reorderable, dragging, dropInto, naming,
  rail, mainBot, onlyTabStop, drag, stepsByKey, lifted, locale,
}: SectionProps) {
  const count = chiefs.length + bots.length;
  const attention = useStorePart((state) => (collapsed && !rail ? sidebarSectionAttention(botsIn(state, [...chiefs, ...bots])) : null), sameContent);
  const queued = useStorePart((state) => (collapsed ? queuedIn(state, [...chiefs, ...bots]) : []), sameContent);
  const railPins = rail && id === PINNED_SECTION_ID;
  const row = (botId: string) => ({ botId, rail, main: botId === mainBot, skippedByTab: onlyTabStop !== null && botId !== onlyTabStop, locale });
  return (
    <div
      data-sidebar-section-id={id}
      onDragOver={(event) => actions.dragOver(id, event)}
      onDrop={actions.drop}
      data-bot-drop-list={dropList}
      className={cn("flex flex-col gap-1", railPins && RAIL_PINS_AS_TALL_AS_ONE_ROW_OF_TILES)}
    >
      {dropMark === "before" && <DropLine />}
      {rail && !headless && !railPins && <RailSectionMark name={sectionHeading(id)} line={startsWithLine} folded={collapsed ? count : undefined} />}
      {!rail && !headless && (
        <SidebarSectionHeader
          id={id}
          name={sectionHeading(id)}
          count={count}
          hasMenu={hasMenu}
          collapsed={collapsed}
          attention={attention}
          reorderable={reorderable}
          dragging={dragging}
          dropInto={dropInto}
          naming={naming}
          onToggle={foldable ? actions.toggle : undefined}
          onMove={actions.move}
          onDragStart={actions.dragStart}
          onDragEnd={actions.dragEnd}
          locale={locale}
        />
      )}
      {queued.length > 0 && <QueuedInside id={id} queued={queued} rail={rail} onOpen={actions.toggle} />}
      <Fold open={!collapsed} animate={animated}>
        <div className={cn("flex min-w-0 flex-col", !railPins && "gap-1")}>
          {chiefs.map((botId) => <SidebarBotRow key={botId} {...row(botId)} />)}
          {bots.map((botId) => <SidebarBotRow key={botId} {...row(botId)} drag={drag} stepsByKey={stepsByKey} lifted={botId === lifted} />)}
        </div>
      </Fold>
      {dropMark === "after" && <DropLine />}
    </div>
  );
}, ({ section: sectionBefore, ...before }, { section, ...after }) => sameContent(sectionBefore, section) && sameFields(before, after));
