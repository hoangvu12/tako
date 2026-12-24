import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type RefObject } from "react";

/** Scrolls the sidebar just enough to show the row of the open bot. Returns whether that row is drawn. */
export function revealSidebarRow(root: ParentNode | null | undefined, id: string | null | undefined): boolean {
  if (!root || !id) return false;
  const row = [...root.querySelectorAll<HTMLElement>("[data-sidebar-bot-row]")]
    .find((element) => element.dataset.sidebarBotRow === id);
  row?.scrollIntoView({ block: "nearest" });
  return row !== undefined;
}

export function revealOncePerOpenedChat(): (root: ParentNode | null | undefined, id: string | null | undefined, pressedRow?: string | null) => void {
  let revealed: string | null = null;
  return (root, id, pressedRow) => {
    const open = id ?? null;
    if (open === revealed) return;
    const openedByItsOwnRow = open === pressedRow;
    if (!open || openedByItsOwnRow || revealSidebarRow(root, open)) revealed = open;
  };
}

export function useOpenRowReveal(sidebar: RefObject<HTMLElement | null>, openRowId: string | null, rowCount: number) {
  const [revealOpenRow] = useState(revealOncePerOpenedChat);
  const pressedRow = useRef<string | null>(null);
  useEffect(() => {
    revealOpenRow(sidebar.current, openRowId, pressedRow.current);
    pressedRow.current = null;
  }, [revealOpenRow, sidebar, openRowId, rowCount]);
  return (event: MouseEvent | KeyboardEvent) => {
    if ("key" in event && event.key !== "Enter" && event.key !== " ") return;
    const row = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-sidebar-bot-row]") : null;
    pressedRow.current = row?.dataset.sidebarBotRow ?? null;
  };
}
