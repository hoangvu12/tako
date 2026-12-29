import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import {
  createMenuController, Menu as MenuRoot, MenuCheckboxItem, MenuContent, MenuContextTrigger, MenuItem, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuSub, MenuSubContent, MenuSubTrigger, MenuTrigger,
  type MenuController,
} from "@ui-sdk/react/menu";
import { Icon } from "@/components/atoms/icons/Icon";
import { useOpenWhileOn } from "@/components/atoms/off";
import { cn } from "@/lib/cn";
import { usePhoneLayout } from "@/lib/use-media-query";
import { keepEscapeInside, POPUP_EDGE, POPUP_GAP, usePopupHome, useClosesOnBack } from "./popup";
import { HEADING, popupRow, SHEET } from "./popup-look";
import { submenuPatience } from "./submenu-patience";

export { createMenuController, MenuContextTrigger, MenuTrigger, type MenuController };

export interface MenuRow {
  key: string;
  label: string;
  icon?: ReactNode;
  note?: ReactNode;
  end?: ReactNode;
  dot?: "danger" | "accent";
  heading?: string;
  startsGroup?: boolean;
  checked?: boolean;
  toggles?: boolean;
  current?: boolean;
  danger?: boolean;
  disabled?: boolean;
  keepsOpen?: boolean;
  title?: string;
  submenu?: readonly MenuRow[];
  onSelect?: () => unknown;
}

const ROOM = "max-h-(--available-height)";
const NARROW = "min-w-[200px] max-w-[min(320px,calc(100vw-16px))]";
const WIDE = "min-w-[260px] max-w-[min(400px,calc(100vw-16px))]";

const isChoice = (row: MenuRow) => row.checked !== undefined && !row.toggles;

const rowCls = (row: MenuRow, dense: boolean) => cn(popupRow(dense), row.current && "bg-menu-active");

function RowFace({ row }: { row: MenuRow }) {
  return (
    <>
      {row.icon && (
        <span aria-hidden="true" className={cn("flex size-4 shrink-0 items-center justify-center [&_svg]:size-4", row.disabled && "opacity-45", row.current ? "text-accent" : row.danger ? "text-danger" : "text-ink-secondary")}>{row.icon}</span>
      )}
      <span className={cn("flex min-w-0 flex-1 flex-col", row.disabled && "opacity-45")}>
        <span dir="auto" data-tip-clipped={row.label} className={cn("truncate", row.danger && "text-danger")}>{row.label}</span>
        {row.note && <span dir="auto" className="text-pretty break-words text-small tracking-normal text-ink-secondary">{row.note}</span>}
      </span>
      {row.end && <span className="flex shrink-0 items-center ps-3 text-label tracking-normal tabular-nums text-ink-secondary">{row.end}</span>}
      {row.dot && <span className={cn("size-2 shrink-0 rounded-full", row.dot === "accent" ? "bg-accent" : "bg-danger")} />}
      {row.checked !== undefined && <span className="flex size-3.5 shrink-0">{row.checked && <Icon name="check" size={14} />}</span>}
      {row.submenu && <Icon name="chevron-right" size={14} className="-me-0.5 shrink-0 text-ink-secondary rtl:-scale-x-100" />}
    </>
  );
}

function Submenu({ row, rows, dense }: { row: MenuRow; rows: readonly MenuRow[]; dense: boolean }) {
  const [open, setOpen] = useState(false), phone = usePhoneLayout();
  const sheet = useRef<HTMLDivElement>(null);
  const [patience] = useState(() => submenuPatience(() => sheet.current, () => setOpen(false)));
  useEffect(() => {
    if (!open) return;
    document.addEventListener("pointermove", patience.moved, true);
    return () => {
      document.removeEventListener("pointermove", patience.moved, true);
      patience.stop();
    };
  }, [open, patience]);
  return (
    <MenuSub
      open={open}
      onOpenChange={(next, details) => {
        if (!next && details.reason === "submenu-switch" && patience.staysOpenFor(details.event)) details.cancel();
        else setOpen(next);
      }}
    >
      <MenuSubTrigger data-menu-key={row.key} title={row.title} disabled={row.disabled} className={rowCls(row, dense)} onPointerMove={(event) => patience.startsFrom({ x: event.clientX, y: event.clientY })}>
        <RowFace row={row} />
      </MenuSubTrigger>
      <MenuSubContent ref={sheet} aria-label={row.label} data-submenu={row.key} side={phone ? "bottom" : undefined} align={phone ? "end" : undefined} sideOffset={phone ? POPUP_GAP : 10} alignOffset={0} collisionPadding={POPUP_EDGE} onPointerEnter={patience.arrived} onKeyDown={keepEscapeInside} className={cn(SHEET, ROOM, NARROW)}>
        <MenuRows rows={rows} dense={dense} />
      </MenuSubContent>
    </MenuSub>
  );
}

function Row({ row, dense }: { row: MenuRow; dense: boolean }) {
  if (row.submenu) return <Submenu row={row} rows={row.submenu} dense={dense} />;
  const shared = { "data-menu-key": row.key, value: row.key, label: row.label, title: row.title, disabled: row.disabled, closeOnSelect: !row.keepsOpen, className: rowCls(row, dense) };
  if (row.toggles) return <MenuCheckboxItem {...shared} checked={row.checked === true} onCheckedChange={() => row.onSelect?.()}><RowFace row={row} /></MenuCheckboxItem>;
  if (row.checked === undefined) return <MenuItem {...shared} onSelect={() => row.onSelect?.()}><RowFace row={row} /></MenuItem>;
  return <MenuRadioItem {...shared}><RowFace row={row} /></MenuRadioItem>;
}

function choicesTogether(rows: readonly MenuRow[]): MenuRow[][] {
  const runs: MenuRow[][] = [];
  for (const row of rows) {
    const last = runs.at(-1);
    const continues = last && !row.startsGroup && !row.heading && isChoice(last[0]!) === isChoice(row);
    if (continues) last.push(row);
    else runs.push([row]);
  }
  return runs;
}

export function menuGroups(groups: readonly (readonly (MenuRow | null | undefined)[])[]): MenuRow[] {
  return groups.flatMap((group) => group.filter((row) => row != null).map((row, at) => (at === 0 ? { ...row, startsGroup: true } : row)));
}

export function MenuRows({ rows, dense = false }: { rows: readonly MenuRow[]; dense?: boolean }) {
  return choicesTogether(rows).map((run, at) => {
    const first = run[0]!;
    const list = run.map((row) => <Row key={row.key} row={row} dense={dense} />);
    return (
      <Fragment key={first.key}>
        {first.startsGroup && at > 0 && <MenuSeparator className="mx-2 my-1 h-[0.5px] shrink-0 bg-ink/[0.12]" />}
        {first.heading && <div className={HEADING}>{first.heading}</div>}
        {!isChoice(first) ? list : (
          <MenuRadioGroup value={run.find((row) => row.checked)?.key ?? null} onValueChange={(key) => run.find((row) => row.key === key)?.onSelect?.()} className="contents">{list}</MenuRadioGroup>
        )}
      </Fragment>
    );
  });
}

interface MenuPlace {
  side?: "top" | "bottom";
  align?: "start" | "end";
  wide?: boolean;
}

const useSheetProps = ({ side = "bottom", align = "end", wide = false }: MenuPlace) => ({
  container: usePopupHome(), side, align, sideOffset: POPUP_GAP, collisionPadding: POPUP_EDGE, onKeyDown: keepEscapeInside, className: cn(SHEET, ROOM, wide ? WIDE : NARROW),
});

export function Menu({ label, rows, dense, onOpenChange, children, ...place }: MenuPlace & {
  label: string;
  rows: readonly MenuRow[];
  dense?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useOpenWhileOn();
  useClosesOnBack(open, () => setOpen(false));
  const sheet = useSheetProps(place);
  return (
    <MenuRoot modal="pointer" open={open} onOpenChange={(next) => { setOpen(next); onOpenChange?.(next); }}>
      {children}
      <MenuContent aria-label={label} {...sheet}><MenuRows rows={rows} dense={dense} /></MenuContent>
    </MenuRoot>
  );
}

export function SharedMenu<Of>({ controller, label, triggerArea, onShow, onShownFor, align = "start", anchor, children }: Pick<MenuPlace, "align"> & {
  controller: MenuController<Of>;
  anchor?: Element | null;
  triggerArea?: ReactNode;
  onShow?: (of: Of) => void;
  onShownFor?: (of: Of | null) => void;
  label: (of: Of) => string;
  children: (of: Of) => ReactNode;
}) {
  const sheet = useSheetProps({ align });
  return (
    <MenuRoot
      modal="pointer"
      controller={controller}
      onOpenChange={onShownFor && ((open) => onShownFor(open ? controller.getPayload() ?? null : null))}
      onPayloadChange={(of) => {
        onShow?.(of as Of);
        if (controller.isOpen()) onShownFor?.(of as Of);
      }}
    >
      {triggerArea}
      <MenuContent<Of>
        {...sheet}
        anchor={anchor}
        render={(props, { payload }) => <div {...props} aria-label={payload === undefined ? undefined : label(payload)} />}
      >
        {({ payload }) => (payload === undefined ? null : children(payload))}
      </MenuContent>
    </MenuRoot>
  );
}
