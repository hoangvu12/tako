import { useEffect, useLayoutEffect, useRef, useState, type DragEvent, type RefObject } from "react";
import { pushSyncedPrefsSoon } from "@/lib/synced-prefs";
import { t } from "@/lib/i18n";
import {
  collapsedSidebarSections,
  mergeSectionOrder,
  moveSection,
  orderedSidebarSections,
  placeSection,
  sameSectionOrder,
  sidebarLayoutInteractive,
  sidebarSectionCollapsed,
  simpleOrderedSections,
  userSectionId,
  type SectionDropPlace,
} from "@/lib/sidebar-layout";
import {
  loadCollapsedSections,
  loadSectionOrder,
  loadSimpleSectionOrder,
  saveCollapsedSections,
  SIDEBAR_SECTION_ORDER_KEY,
  SIMPLE_SIDEBAR_SECTION_ORDER_KEY,
  saveSectionOrder,
  saveSimpleSectionOrder,
  toggleCollapsedSection,
} from "@/lib/sidebar-preferences";
import { sameContent } from "./same";
import { sectionLabel } from "./section-label";

const SECTION_DRAG_TYPE = "application/x-tako-sidebar-section";

export interface SectionActions {
  toggle: (id: string) => void;
  move: (id: string, direction: -1 | 1) => void;
  dragStart: (id: string, event: DragEvent<HTMLElement>) => void;
  dragEnd: () => void;
  dragOver: (id: string, event: DragEvent<HTMLElement>) => void;
  drop: (event: DragEvent<HTMLElement>) => void;
}

export function useSidebarSections({ present, rail, query, sidebarRef }: {
  present: readonly string[];
  rail: boolean;
  query: string;
  sidebarRef: RefObject<HTMLElement | null>;
}) {
  const [collapsedIds, setCollapsedIds] = useState<string[]>(() => loadCollapsedSections());
  const [savedOrder, setSavedOrder] = useState<string[]>(() => loadSectionOrder());
  const [simpleOrder, setSimpleOrder] = useState<string[]>(() => loadSimpleSectionOrder());
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; place: SectionDropPlace } | null>(null);
  const [announcement, announce] = useState("");
  const interactive = sidebarLayoutInteractive(rail ? "icons" : "comfortable", query);
  const sectionIds = rail ? collapsedSidebarSections([...present], savedOrder, simpleOrder) : simpleOrderedSections(orderedSidebarSections([...present], savedOrder), simpleOrder);
  const latest = useRef({ interactive, sectionIds, simpleOrder });
  useLayoutEffect(() => { latest.current = { interactive, sectionIds, simpleOrder }; });
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key === null || event.key === SIDEBAR_SECTION_ORDER_KEY) setSavedOrder(loadSectionOrder());
      if (event.key === null || event.key === SIMPLE_SIDEBAR_SECTION_ORDER_KEY) setSimpleOrder(loadSimpleSectionOrder());
    };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, []);

  const [actions] = useState((): SectionActions => {
    let dragged: { id: string; over: { id: string; place: SectionDropPlace } | null } | null = null;
    const reorder = (id: string, next: string[]) => {
      const { interactive, sectionIds, simpleOrder } = latest.current;
      if (sameSectionOrder(next, sectionIds)) return;
      const merged = mergeSectionOrder(simpleOrder, next);
      if (interactive && !sameSectionOrder(merged, simpleOrder)) {
        setSimpleOrder(merged);
        saveSimpleSectionOrder(merged);
        pushSyncedPrefsSoon([SIMPLE_SIDEBAR_SECTION_ORDER_KEY]);
      }
      const position = next.indexOf(id);
      if (position >= 0) announce(t("sidebar.section.moved", { name: sectionLabel(id), position: position + 1, count: next.length }));
    };
    const dragEnd = () => {
      dragged = null;
      setDraggingId(null);
      setDropTarget(null);
    };
    return {
      toggle: (id) => {
        if (!latest.current.interactive) return;
        setCollapsedIds((current) => { const next = toggleCollapsedSection(current, id); saveCollapsedSections(next); return next; });
      },
      move: (id, direction) => reorder(id, moveSection(latest.current.sectionIds, id, direction)),
      dragStart: (id, event) => {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData(SECTION_DRAG_TYPE, id);
        event.dataTransfer.setData("text/plain", id);
        dragged = { id, over: null };
        setDraggingId(id);
      },
      dragEnd,
      dragOver: (id, event) => {
        if (!latest.current.interactive || !dragged) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        const rect = event.currentTarget.getBoundingClientRect();
        const over = { id, place: event.clientY < rect.top + rect.height / 2 ? "before" as const : "after" as const };
        dragged.over = over;
        setDropTarget((current) => (sameContent(current, over) ? current : over));
      },
      drop: (event) => {
        event.preventDefault();
        if (dragged?.over) reorder(dragged.id, placeSection(latest.current.sectionIds, dragged.id, dragged.over.id, dragged.over.place));
        dragEnd();
      },
    };
  });

  const focusHeader = (name: string) => requestAnimationFrame(() => {
    const header = [...(sidebarRef.current?.querySelectorAll<HTMLElement>("[data-section]") ?? [])].find((element) => element.dataset.section === name);
    (header?.querySelector<HTMLElement>("button") ?? header ?? sidebarRef.current)?.focus();
  });

  return {
    interactive,
    sectionIds,
    actions,
    draggingId,
    announcement,
    announce,
    focusHeader,
    isCollapsed: (id: string) => sidebarSectionCollapsed(id, collapsedIds, query),
    dropMarkAt: (id: string) => (dropTarget?.id === id && draggingId !== id ? dropTarget.place : null),
    renamed: (from: string, to: string) => {
      const replace = (ids: string[]) => [...new Set(ids.map((id) => (id === userSectionId(from) ? userSectionId(to) : id)))];
      setCollapsedIds((current) => { const next = replace(current); saveCollapsedSections(next); return next; });
      setSavedOrder((current) => { const next = replace(current); saveSectionOrder(next); return next; });
      setSimpleOrder((current) => { const next = replace(current); saveSimpleSectionOrder(next); return next; });
      focusHeader(to);
    },
  };
}
