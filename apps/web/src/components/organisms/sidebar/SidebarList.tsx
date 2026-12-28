import { Fragment, memo, useState, type FocusEvent, type KeyboardEvent, type RefObject } from "react";

import { GlassScroller } from "@/components/molecules/GlassScrollFrame";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { BOTS_SECTION_ID, mainBotLeads, PINNED_SECTION_ID, userSectionName } from "@/lib/sidebar-layout";
import { useOpenRowReveal } from "@/lib/sidebar-reveal";
import { PHONE_LAYOUT, useMediaQuery } from "@/lib/use-media-query";
import { useStorePart } from "@/state/store-part";
import { MIN_QUERY, SearchResults } from "./SearchResults";
import { createFaceFill, RowFaces } from "./sidebar-face-fill";
import { useActivityReorder } from "./sidebar-motion";
import { NEW_DEPARTMENT, type OrderedSection } from "./sidebar-order";
import { SidebarArchivedSection } from "./SidebarArchived";
import { SidebarBotRow } from "./SidebarBotRow";
import { SidebarEmpty } from "./SidebarEmpty";
import { SidebarMoreUnreads } from "./SidebarMoreUnreads";
import { PhoneHero } from "./SidebarPhoneHero";
import { RailSectionMark, SidebarSection, type RowsPlace } from "./SidebarSection";
import { SidebarSectionHeader } from "./SidebarSectionHeader";
import { SidebarSectionMenu } from "./SidebarSectionMenu";
import { useSectionNaming } from "./use-section-naming";
import { useSidebarBotDrag } from "./use-sidebar-bot-drag";
import { useSidebarOrder } from "./use-sidebar-order";
import { useSidebarSections } from "./use-sidebar-sections";
import { useSidebarShape } from "./use-sidebar-shape";

const ROW_STEPS = ["ArrowDown", "ArrowUp", "Home", "End"];

function walkRows(event: KeyboardEvent<HTMLDivElement>) {
  if (event.altKey || event.metaKey || event.ctrlKey || !ROW_STEPS.includes(event.key)) return;
  const from = event.target;
  if (!(from instanceof HTMLElement) || !from.matches("[data-sidebar-bot-row]")) return;
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-sidebar-bot-row][role=button]")];
  const at = rows.indexOf(from);
  const next = event.key === "Home" ? 0 : event.key === "End" ? rows.length - 1 : Math.max(0, Math.min(rows.length - 1, at + (event.key === "ArrowDown" ? 1 : -1)));
  event.preventDefault();
  rows[next]?.focus();
}

const dropListOf = (id: string) => (id === BOTS_SECTION_ID ? "" : userSectionName(id));

const dropLists = (sections: readonly OrderedSection[]) => new Map([
  ["", sections.find(({ id }) => id === BOTS_SECTION_ID)?.bots ?? []],
  ...sections.flatMap(({ id, bots }): [string, readonly string[]][] => {
    const name = userSectionName(id);
    return name === null || name === NEW_DEPARTMENT ? [] : [[name, bots]];
  }),
]);

function SharedListNote() {
  const shared = useStorePart((state) => state.sharedList);
  return shared && <p data-sidebar-shared-list={shared} role="status" className="m-0 px-3 py-1 text-[12px] leading-4 text-ink-secondary">{t(`sidebar.sharedList.${shared}`)}</p>;
}

function NeedsYou({ botIds, line, rows: { rail, mainBot, onlyTabStop, locale } }: { botIds: readonly string[]; line: boolean; rows: RowsPlace }) {
  return (
    <div data-sidebar-needs-you="" className="flex flex-col gap-1">
      {rail ? <RailSectionMark name={t("needsYou.title")} line={line} /> : <SidebarSectionHeader id="builtin:needs-you" name={t("needsYou.title")} locale={locale} />}
      {botIds.map((botId) => <SidebarBotRow key={botId} botId={botId} rail={rail} main={botId === mainBot} skippedByTab={onlyTabStop !== null && botId !== onlyTabStop} locale={locale} />)}
    </div>
  );
}

export const SidebarList = memo(function SidebarList({ query, onLanded, sidebarRef, locale }: {
  query: string;
  onLanded: () => void;
  sidebarRef: RefObject<HTMLElement | null>;
  locale: string;
}) {
  const phone = useMediaQuery(PHONE_LAYOUT, false);
  const shape = useSidebarShape();
  const wide = shape === "wide", rail = shape === "rail";
  const typed = query.trim();
  const [faceFill] = useState(createFaceFill);
  const [focusedRow, setFocusedRow] = useState<string | null>(null);
  const openBot = useStorePart((state) => (state.activeView === "chat" ? state.selectedId : null));
  const rowCount = useStorePart((state) => state.bots.length);
  const isLoaded = useStorePart((state) => state.hydrated === true);

  const naming = useSectionNaming({
    onNamed: (name) => sections.focusHeader(name),
    onRenamed: (from, to) => sections.renamed(from, to),
    onCancelled: () => sidebarRef.current?.focus(),
  });
  const order = useSidebarOrder({ shape, query, joiningNewSection: naming.joining });
  const sections = useSidebarSections({ present: order.sections.map(({ id }) => id), rail, query, sidebarRef });
  const botDrag = useSidebarBotDrag({
    enabled: sections.interactive && shape !== "phone",
    lists: dropLists(order.sections),
    ranks: order.recency && new Map(order.recency.map((botId, index) => [botId, index])),
    announce: sections.announce,
  });
  const notePressedRow = useOpenRowReveal(sidebarRef, openBot, rowCount);
  useActivityReorder(sidebarRef, !typed);

  const shownIds = order.mainBotAlone ? mainBotLeads(sections.sectionIds, { belowPinned: rail }) : sections.sectionIds;
  const leadingAt = rail && shownIds[0] === PINNED_SECTION_ID ? 1 : 0;
  const isHeadless = (id: string, index: number) => id === BOTS_SECTION_ID && index === leadingAt;
  const firstGroup = shownIds.findIndex((id, index) => id !== PINNED_SECTION_ID && !isHeadless(id, index));
  const needsYouAt = firstGroup < 0 ? shownIds.length : firstGroup;

  const tabStop = wide ? [focusedRow, openBot].find((id) => id && order.matching.includes(id)) ?? null : null;
  const tabStopIn = (botIds: readonly string[]) => tabStop && (botIds.includes(tabStop) ? tabStop : "");
  const rows: RowsPlace = { rail, mainBot: phone ? null : order.mainBot, onlyTabStop: tabStop, stepsByKey: order.recency === null, lifted: null, locale };
  const needsYou = order.needsYou.length > 0 && <NeedsYou botIds={order.needsYou} line={needsYouAt > 0} rows={rows} />;

  return (
    <>
      <RowFaces value={faceFill}>
        <GlassScroller scrollbar={!rail} className={cn("scroll-pt-6", shape === "phone" ? "scroll-pb-6 px-2" : "scroll-pb-12 px-3")}>
          <div className={cn("flex flex-col", shape === "phone" ? "gap-1 pb-2 pt-2" : "gap-2.5 pb-6 pt-1")} onClickCapture={notePressedRow} onKeyDownCapture={notePressedRow} onKeyDown={wide ? walkRows : undefined}
            onFocus={wide ? (event: FocusEvent<HTMLDivElement>) => { const id = event.target.dataset.sidebarBotRow; if (id) setFocusedRow(id); } : undefined}>
            {order.matching.length === 0 && typed && typed.length < MIN_QUERY && (
              <div className="px-3 py-6 text-center text-[13px] text-ink-secondary">{t("sidebar.noMatch", { query })}</div>
            )}
            {wide && <SidebarMoreUnreads edge="top" />}
            {!typed && !rail && <SharedListNote />}
            {order.hero && <PhoneHero botId={order.hero} />}
            {shownIds.map((id, index) => {
              const section = order.sections.find((one) => one.id === id)!;
              const name = userSectionName(id);
              const headless = isHeadless(id, index);
              const list = dropListOf(id);
              const dropList = botDrag.movable && list !== null && list !== NEW_DEPARTMENT ? list : undefined;
              return (
                <Fragment key={id}>
                  {index === needsYouAt && needsYou}
                  {!section.allNeedYou && (
                    <SidebarSection
                      {...rows}
                      section={section}
                      headless={headless}
                      startsWithLine={index > 0}
                      collapsed={!headless && sections.isCollapsed(id)}
                      animated={wide}
                      foldable={sections.interactive}
                      hasMenu={sections.interactive && (name !== null || (id === BOTS_SECTION_ID && shownIds.length > 1))}
                      reorderable={sections.interactive && shownIds.length > 1}
                      dragging={sections.draggingId === id}
                      dropMark={sections.dropMarkAt(id)}
                      dropList={dropList}
                      dropInto={botDrag.into !== null && name === botDrag.into}
                      naming={naming.fieldFor(name)}
                      actions={sections.actions}
                      drag={dropList === undefined ? undefined : botDrag.drag}
                      onlyTabStop={tabStopIn([...section.chiefs, ...section.bots])}
                      lifted={section.bots.includes(botDrag.lifted ?? "") ? botDrag.lifted : null}
                    />
                  )}
                </Fragment>
              );
            })}
            {needsYouAt === shownIds.length && needsYou}
            {order.isEmpty && isLoaded && !typed && !rail && <SidebarEmpty />}
            {wide && !typed && <SidebarArchivedSection locale={locale} />}
            <SearchResults query={query} onLanded={onLanded} />
            {wide && <SidebarMoreUnreads edge="bottom" />}
          </div>
        </GlassScroller>
      </RowFaces>
      <p className="sr-only" aria-live="polite" aria-atomic="true">{sections.announcement}</p>
      <SidebarSectionMenu order={shownIds} onMove={sections.actions.move} onRename={naming.startRename} sidebarRef={sidebarRef} />
    </>
  );
});
