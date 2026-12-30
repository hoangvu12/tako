import { createContext, Fragment, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  createMenuController, Menu as MenuRoot, MenuCheckboxItem, MenuContent, MenuContextTrigger, MenuItem, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuSub, MenuSubContent, MenuSubTrigger, MenuTrigger,
  type MenuController,
} from "@ui-sdk/react/menu";
import { Icon } from "@/components/atoms/icons/Icon";
import { useOpenWhileOn } from "@/components/atoms/off";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useOpensAsDrawer } from "./PickerFrame";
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

const ROOM = "max-h-(--popup-room)";
const NARROW = "min-w-[200px] max-w-[min(320px,calc(100vw-16px))]";
const WIDE = "min-w-[260px] max-w-[min(400px,calc(100vw-16px))]";

const DOUBLE_TAP_MS = 300;

interface Level {
  inside: string | null;
  slidesFrom?: "ahead" | "behind";
  keeps?: { side: "top" | "bottom"; width: number; maxHeight: number };
}

const FIRST: Level = { inside: null };
const Levels = createContext<{ level: Level; enter: (key: string) => void; back: () => void } | null>(null);

function useLevels(side: "top" | "bottom") {
  const [level, setLevel] = useState(FIRST);
  const sheet = useRef<HTMLDivElement>(null);
  const isInside = level.inside !== null;
  const back = () => setLevel({ inside: null, slidesFrom: "behind" });
  const enter = (key: string) => {
    const box = sheet.current!;
    const room = parseFloat(box.style.getPropertyValue("--available-height"));
    setLevel({ inside: key, slidesFrom: "ahead", keeps: { side: box.dataset.side === "top" ? "top" : "bottom", width: box.offsetWidth, maxHeight: Math.floor(room) - 1 } });
  };
  useClosesOnBack(isInside, back);
  return {
    levels: { level, enter, back },
    place: { ref: sheet, side: level.keeps?.side ?? side, style: level.keeps && { width: level.keeps.width, maxHeight: `calc(${level.keeps.maxHeight}px - var(--popup-covered))` } },
    staysOpen(next: boolean, details: { reason: string; cancel: () => void }): boolean {
      if (next || !isInside || details.reason !== "escape-key") {
        if (next) setLevel(FIRST);
        return false;
      }
      details.cancel();
      back();
      return true;
    },
  };
}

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
  const [open, setOpen] = useState(false);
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
      <MenuSubContent ref={sheet} aria-label={row.label} data-submenu={row.key} sideOffset={10} alignOffset={-6} collisionPadding={POPUP_EDGE} onPointerEnter={patience.arrived} onKeyDown={keepEscapeInside} className={cn(SHEET, ROOM, NARROW)}>
        <RowList rows={rows} dense={dense} />
      </MenuSubContent>
    </MenuSub>
  );
}

function Row({ row, dense }: { row: MenuRow; dense: boolean }) {
  const levels = useContext(Levels), opensInPlace = useOpensAsDrawer() && levels;
  if (row.submenu && !opensInPlace) return <Submenu row={row} rows={row.submenu} dense={dense} />;
  const shared = { "data-menu-key": row.key, value: row.key, label: row.label, title: row.title, disabled: row.disabled, closeOnSelect: !row.keepsOpen, className: rowCls(row, dense) };
  if (row.submenu && opensInPlace) return <MenuItem {...shared} aria-haspopup="menu" closeOnSelect={false} onSelect={() => opensInPlace.enter(row.key)}><RowFace row={row} /></MenuItem>;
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

const HAIRLINE = "mx-2 my-1 h-[0.5px] shrink-0 bg-ink/[0.12]";

function LevelRows({ slidesFrom, children }: { slidesFrom: Level["slidesFrom"]; children: ReactNode }) {
  const [takesPress, setTakesPress] = useState(!slidesFrom);
  const rows = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!slidesFrom) return;
    const sheet = rows.current!.closest<HTMLElement>("[role=menu]")!;
    sheet.scrollTop = 0;
    sheet.focus({ preventScroll: true });
    const timer = setTimeout(() => setTakesPress(true), DOUBLE_TAP_MS);
    return () => clearTimeout(timer);
  }, [slidesFrom]);
  return <div ref={rows} data-slides-from={slidesFrom} className={cn("menu-level flex shrink-0 flex-col gap-0.5", !takesPress && "pointer-events-none")}>{children}</div>;
}

export function MenuRows({ rows, dense = false }: { rows: readonly MenuRow[]; dense?: boolean }) {
  const levels = useContext(Levels), inPlace = useOpensAsDrawer();
  if (!levels || !inPlace) return <RowList rows={rows} dense={dense} />;
  const { level, back } = levels;
  const inside = rows.find((row) => row.key === level.inside);
  if (!inside?.submenu) return <LevelRows key="first" slidesFrom={level.slidesFrom}><RowList rows={rows} dense={dense} /></LevelRows>;
  return (
    <LevelRows key={inside.key} slidesFrom={level.slidesFrom}>
      <div className="sticky -top-1.5 z-1 -mx-1.5 -mt-1.5 flex shrink-0 flex-col gap-0.5 bg-(--popup-surface) px-1.5 pt-1.5">
        <MenuItem data-menu-key="back" value="back" label={inside.label} aria-label={t("menu.back", { name: inside.label })} closeOnSelect={false} className={rowCls(inside, dense)} onSelect={back}>
          <RowFace row={{ key: "back", label: inside.label, icon: <Icon name="chevron-left" size={16} className="rtl:-scale-x-100" /> }} />
        </MenuItem>
        <MenuSeparator className={HAIRLINE} />
      </div>
      <RowList rows={inside.submenu.map((row) => (row.icon ? row : { ...row, icon: <></> }))} dense={dense} />
    </LevelRows>
  );
}

function RowList({ rows, dense }: { rows: readonly MenuRow[]; dense: boolean }) {
  return choicesTogether(rows).map((run, at) => {
    const first = run[0]!;
    const list = run.map((row) => <Row key={row.key} row={row} dense={dense} />);
    return (
      <Fragment key={first.key}>
        {first.startsGroup && at > 0 && <MenuSeparator className={HAIRLINE} />}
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

const useSheetProps = ({ align = "end", wide = false }: MenuPlace) => ({
  container: usePopupHome(), align, sideOffset: POPUP_GAP, collisionPadding: POPUP_EDGE, onKeyDown: keepEscapeInside, className: cn(SHEET, ROOM, wide ? WIDE : NARROW),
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
  const { levels, place: levelPlace, staysOpen } = useLevels(place.side ?? "bottom");
  return (
    <MenuRoot modal="pointer" open={open} onOpenChange={(next, details) => {
      if (staysOpen(next, details)) return;
      setOpen(next);
      onOpenChange?.(next);
    }}>
      {children}
      <MenuContent aria-label={label} {...sheet} {...levelPlace}><Levels value={levels}><MenuRows rows={rows} dense={dense} /></Levels></MenuContent>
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
  const [open, setOpen] = useState(false);
  useClosesOnBack(open, () => controller.close());
  const { levels, place, staysOpen } = useLevels("bottom");
  return (
    <MenuRoot
      modal="pointer"
      controller={controller}
      onOpenChange={(next, details) => {
        if (staysOpen(next, details)) return;
        setOpen(next);
        onShownFor?.(next ? controller.getPayload() ?? null : null);
      }}
      onPayloadChange={(of) => {
        onShow?.(of as Of);
        if (controller.isOpen()) onShownFor?.(of as Of);
      }}
    >
      {triggerArea}
      <MenuContent<Of>
        {...sheet}
        {...place}
        anchor={anchor}
        render={(props, { payload }) => <div {...props} aria-label={payload === undefined ? undefined : label(payload)} />}
      >
        {({ payload }) => (payload === undefined ? null : <Levels value={levels}>{children(payload)}</Levels>)}
      </MenuContent>
    </MenuRoot>
  );
}
