import { MoreHorizontal } from "@/icons";
import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent } from "react";

import { cn } from "@/lib/cn";
import { Icon } from "@/components/atoms/icons/Icon";
import { GROK_FOCUS } from "@/components/atoms/SidebarSimpleTop";
import { t } from "@/lib/i18n";
import {
  sidebarAttentionLabel,
  type SidebarSectionAttention,
} from "@/lib/sidebar-attention";
import type { SectionNaming } from "./SidebarBotDrag";

const LINE_BOX = "flex h-[30px] min-w-0 flex-1 items-center gap-1.5 rounded-[6px] px-2 pb-1.5 pt-2 text-[13px] leading-[18px]";

export function SidebarSectionHeader({
  name,
  collapsed,
  attention,
  onToggle,
  reorderable: canReorder,
  dragging,
  onDragStart,
  onDragEnd,
  onMove,
  onContextMenu,
  onMenu,
  menuOpen = false,
  count,
  naming,
  dropInto = false,
}: {
  name: string;
  collapsed: boolean;
  attention?: SidebarSectionAttention;
  onToggle?: () => void;
  reorderable: boolean;
  dragging: boolean;
  onDragStart?: (event: DragEvent<HTMLElement>) => void;
  onDragEnd?: () => void;
  onMove?: (direction: -1 | 1) => void;
  onContextMenu?: (event: MouseEvent<HTMLDivElement>) => void;
  line?: boolean;
  onMenu?: (button: HTMLButtonElement) => void;
  menuOpen?: boolean;
  count?: number;
  naming?: SectionNaming;
  dropInto?: boolean;
}) {
  const reorderable = canReorder && !naming;
  const attentionLabel = attention ? sidebarAttentionLabel(attention) : "";
  const onHeaderKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!reorderable || !event.altKey) return;
    if (event.key === "ArrowUp") {
      event.preventDefault();
      onMove?.(-1);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      onMove?.(1);
    }
  };
  const dropMark = dropInto ? "bg-ink/[0.06]" : undefined;

  const tail = (
    <span aria-hidden="true" className="relative flex size-4 shrink-0 items-center justify-end">
      {count !== undefined && collapsed && <span className={cn("text-[12px] tabular-nums leading-4 tracking-[0.015em] text-ink-secondary transition-opacity duration-[120ms] ease-out", onToggle && "group-hover/section:opacity-0 group-focus-within/section:opacity-0 touch:opacity-0")}>{count}</span>}
      {onToggle && <span className={cn("absolute flex h-4 w-3 items-center justify-center text-ink-secondary opacity-0 transition-opacity duration-[120ms] ease-out group-hover/section:opacity-100 group-focus-within/section:opacity-100 touch:opacity-100", collapsed ? "-right-[3px]" : "-right-px rotate-90")}>
        <Icon name="chevron-right" size={12} />
      </span>}
    </span>
  );
  return (
    <div
      data-section={name}
      data-sidebar-section-line=""
      data-section-drop={dropInto ? "" : undefined}
      tabIndex={onContextMenu ? -1 : undefined}
      onContextMenu={naming ? undefined : onContextMenu}
      draggable={reorderable || undefined}
      onDragStart={reorderable ? onDragStart : undefined}
      onDragEnd={reorderable ? onDragEnd : undefined}
      className={cn("group/section relative flex h-[30px] shrink-0 items-stretch rounded-[6px]", dragging && "opacity-40", dropMark)}
    >
      {naming ? <div className={LINE_BOX}><SectionNameField {...naming} /></div> : onToggle ? (
        <button
          type="button"
          onClick={onToggle}
          onKeyDown={onHeaderKeyDown}
          aria-expanded={!collapsed}
          aria-keyshortcuts={reorderable ? "Alt+ArrowUp Alt+ArrowDown" : undefined}
          className={cn(LINE_BOX, "text-left hover:bg-ink/[0.06] active:bg-ink/[0.06]", GROK_FOCUS, reorderable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer")}
        >
          <span className="min-w-0 flex-1 truncate text-[12px] leading-4 tracking-[0.015em] text-ink-secondary">{name}</span>
          {collapsed && <SectionAttention attention={attention} label={attentionLabel} />}
          {tail}
        </button>
      ) : (
        <div className={LINE_BOX}>
          <span className="min-w-0 flex-1 truncate text-[12px] leading-4 tracking-[0.015em] text-ink-secondary">{name}</span>
          {attentionLabel && <span className="sr-only">{attentionLabel}</span>}
          {tail}
        </div>
      )}
      {onMenu && !naming && (
        <button
          type="button"
          aria-label={t("sidebar.bot.actions", { name })}
          title={t("sidebar.bot.actions", { name })}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={(event) => onMenu(event.currentTarget)}
          className="absolute inset-y-0 right-1 my-auto flex h-[18px] w-[22px] shrink-0 items-center justify-center rounded-[5px] bg-[color-mix(in_srgb,var(--color-raised)_75%,var(--color-panel))] pointer-events-none text-ink-tertiary opacity-0 transition-opacity hover:bg-raised hover:text-ink focus-visible:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus section-focus-seen:pointer-events-auto section-focus-seen:opacity-100 touch:pointer-events-auto touch:static touch:bg-transparent touch:opacity-100"
        >
          <MoreHorizontal size={15} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

function SectionNameField({ value, label, onCommit, onCancel }: SectionNaming) {
  const [draft, setDraft] = useState(value);
  const field = useRef<HTMLInputElement>(null);
  const settled = useRef(false);
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);
  const settle = (save: boolean) => {
    if (settled.current) return;
    settled.current = true;
    if (save) onCommit(draft);
    else onCancel();
  };
  return (
    <input
      ref={field}
      data-section-name-field=""
      value={draft}
      maxLength={60}
      aria-label={label}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => settle(true)}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing) {
          event.preventDefault();
          settle(true);
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          settle(false);
        }
      }}
      className="h-4 min-w-0 flex-1 bg-transparent p-0 text-[12px] leading-4 tracking-[0.015em] text-ink-secondary outline-none"
    />
  );
}

function SectionAttention({ attention, label }: { attention?: SidebarSectionAttention; label: string }) {
  return (
    <>
      {attention && attention.waiting > 0 && (
        <span
          aria-hidden="true"
          className="min-w-4 rounded-full bg-warning/15 px-1 text-center text-[9px] font-semibold leading-4 text-warning"
        >
          {attention.waiting}
        </span>
      )}
      {attention && attention.unread > 0 && (
        <span
          aria-hidden="true"
          className="min-w-4 rounded-full bg-accent/15 px-1 text-center text-[9px] font-semibold leading-4 text-accent"
        >
          {attention.unread}
        </span>
      )}
      {attention && attention.working > 0 && (
        <span
          aria-hidden="true"
          className="flex size-4 items-center justify-center"
        >
          <span className="size-1.5 animate-pulse rounded-full bg-success" />
        </span>
      )}
      {label && <span className="sr-only">{label}</span>}
    </>
  );
}
