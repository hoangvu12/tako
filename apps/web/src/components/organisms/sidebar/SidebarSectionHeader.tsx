import { MoreHorizontal } from "@/icons";
import { memo, useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from "react";

import { cn } from "@/lib/cn";
import { BareField } from "@/components/atoms/BareField";
import { Pressable } from "@/components/atoms/Pressable";
import { Icon } from "@/components/atoms/icons/Icon";
import { t } from "@/lib/i18n";
import {
  sidebarAttentionLabel,
  type SidebarSectionAttention,
} from "@/lib/sidebar-attention";
import { createMenuController, MenuContextTrigger, MenuTrigger } from "@/components/molecules/Menu";
import type { SectionNaming } from "./use-section-naming";

export const sectionMenu = createMenuController<string>();

const LINE_BOX = "flex h-[30px] min-w-0 flex-1 items-center gap-1.5 rounded-[6px] px-2 pb-1.5 pt-2 text-[13px] leading-[18px]";

export interface SectionHeaderProps {
  locale: string;
  id: string;
  name: string;
  collapsed?: boolean;
  count?: number;
  attention?: SidebarSectionAttention | null;
  hasMenu?: boolean;
  reorderable?: boolean;
  dragging?: boolean;
  dropInto?: boolean;
  naming?: SectionNaming;
  onToggle?: (id: string) => void;
  onMove?: (id: string, direction: -1 | 1) => void;
  onDragStart?: (id: string, event: DragEvent<HTMLElement>) => void;
  onDragEnd?: () => void;
}

export const SidebarSectionHeader = memo(function SidebarSectionHeader({
  id, name, collapsed = false, count, attention, hasMenu = false, reorderable: canReorder = false, dragging = false, dropInto = false, naming,
  onToggle, onMove, onDragStart, onDragEnd,
}: SectionHeaderProps) {
  const reorderable = canReorder && !naming;
  const attentionLabel = attention ? sidebarAttentionLabel(attention) : "";
  const onHeaderKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const step = !reorderable || !event.altKey ? null : event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : null;
    if (!step) return;
    event.preventDefault();
    onMove?.(id, step);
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
    <MenuContextTrigger
      controller={sectionMenu}
      payload={id}
      disabled={!hasMenu || Boolean(naming) || dragging}
      data-section={name}
      data-sidebar-section-line=""
      data-section-drop={dropInto ? "" : undefined}
      tabIndex={hasMenu ? -1 : undefined}
      draggable={reorderable || undefined}
      onDragStart={reorderable ? (event) => onDragStart?.(id, event) : undefined}
      onDragEnd={reorderable ? onDragEnd : undefined}
      className={cn("group/section relative flex h-[30px] shrink-0 items-stretch rounded-[6px]", dragging && "opacity-40", dropMark)}
    >
      {naming ? <div className={LINE_BOX}><SectionNameField {...naming} /></div> : onToggle ? (
        <Pressable
          onClick={() => onToggle(id)}
          onKeyDown={onHeaderKeyDown}
          aria-expanded={!collapsed}
          aria-keyshortcuts={reorderable ? "Alt+ArrowUp Alt+ArrowDown" : undefined}
          className={cn(LINE_BOX, "text-left hover:bg-ink/[0.06] active:bg-ink/[0.06]", reorderable && "cursor-grab active:cursor-grabbing")}
        >
          <span className="min-w-0 flex-1 truncate text-[12px] leading-4 tracking-[0.015em] text-ink-secondary">{name}</span>
          {collapsed && <SectionAttention attention={attention} label={attentionLabel} />}
          {tail}
        </Pressable>
      ) : (
        <div className={LINE_BOX}>
          <span className="min-w-0 flex-1 truncate text-[12px] leading-4 tracking-[0.015em] text-ink-secondary">{name}</span>
          {attentionLabel && <span className="sr-only">{attentionLabel}</span>}
          {tail}
        </div>
      )}
      {hasMenu && !naming && (
        <MenuTrigger
          controller={sectionMenu}
          payload={id}
          aria-label={t("sidebar.bot.actions", { name })}
          title={t("sidebar.bot.actions", { name })}
          className="absolute inset-y-0 right-1 my-auto flex h-[18px] w-[22px] shrink-0 items-center justify-center rounded-[5px] bg-[color-mix(in_srgb,var(--color-raised)_75%,var(--color-panel))] pointer-events-none text-ink-tertiary opacity-0 transition-opacity hover:bg-raised hover:text-ink focus-visible:opacity-100 section-focus-seen:pointer-events-auto section-focus-seen:opacity-100 touch:pointer-events-auto touch:static touch:bg-transparent touch:opacity-100"
        >
          <MoreHorizontal size={15} aria-hidden="true" />
        </MenuTrigger>
      )}
    </MenuContextTrigger>
  );
});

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
    <BareField
      ref={field}
      data-section-name-field=""
      value={draft}
      maxLength={60}
      aria-label={label}
      onValueChange={setDraft}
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
      className="h-4 flex-1 p-0 text-[12px] leading-4 tracking-[0.015em] text-ink-secondary touch:text-[12px]"
    />
  );
}

function SectionAttention({ attention, label }: { attention?: SidebarSectionAttention | null; label: string }) {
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
