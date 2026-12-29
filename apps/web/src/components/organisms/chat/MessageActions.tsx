import { Children, createContext, memo, use, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode, type RefObject } from "react";
import { IconButton } from "@/components/atoms/IconButton";
import { Icon } from "@/components/atoms/icons/Icon";
import { cn } from "@/lib/cn";
import { useOtherDevice } from "@/lib/other-device";
import { t } from "@/lib/i18n";
import { useRedrawInANewLanguage } from "./chat-language";
import { AboveScreenContext } from "./rows-above-screen";
import { createMenuController, MenuRows, MenuTrigger, SharedMenu, type MenuController, type MenuRow } from "@/components/molecules/Menu";

export const ACTION_ICON = { size: 16, strokeWidth: 1.6 } as const;

export const MESSAGE_ACTION_TOUCH = "pointer-coarse:size-9";
const MENU_ACTION = "tako-press inline-flex size-6 items-center justify-center rounded-square text-ink-secondary hover:bg-fill hover:text-ink keyboard:text-ink aria-expanded:bg-fill aria-expanded:text-ink pointer-coarse:size-9";

export type MessageMenuItem = MenuRow & { idleOnly?: boolean };

const menusOfBars = new WeakMap<Element, () => readonly MessageMenuItem[]>();
export const menuOfBar = (bar: Element): readonly MessageMenuItem[] => menusOfBars.get(bar)?.() ?? [];

export function CardToHold({ menu, children }: { menu: readonly MessageMenuItem[]; children: ReactNode }) {
  const card = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (card.current) menusOfBars.set(card.current, () => menu);
  }, [menu]);
  return <div ref={card} data-card-to-hold={menu.length ? "" : undefined} className="w-full rounded-card">{children}</div>;
}

export const ChatBusyContext = createContext(false);
const IsChatBusyNow = createContext<() => boolean>(() => false);

interface MessageMenu {
  shownItems: () => readonly MessageMenuItem[];
  setItems: (items: readonly MessageMenuItem[]) => void;
  onShownItemsChange: (redraw: () => void) => () => void;
  barNow: () => Element | null;
  align: "start" | "end";
  onOpenChange: (open: boolean) => void;
}

function createMessageMenu(place: Pick<MessageMenu, "barNow" | "align" | "onOpenChange">): MessageMenu {
  let latest: readonly MessageMenuItem[] = [];
  let shown = latest;
  let isOpen = false;
  const watchers = new Set<() => void>();
  const show = () => {
    shown = latest;
    for (const redraw of watchers) redraw();
  };
  return {
    ...place,
    shownItems: () => shown,
    setItems: (next) => {
      latest = next;
      if (isOpen) show();
    },
    onOpenChange: (open) => {
      isOpen = open;
      if (open) show();
      place.onOpenChange(open);
    },
    onShownItemsChange: (redraw) => {
      watchers.add(redraw);
      return () => { watchers.delete(redraw); };
    },
  };
}

const MessageMenuController = createContext<MenuController<MessageMenu> | null>(null);

function SharedMessageMenu({ controller }: { controller: MenuController<MessageMenu> }) {
  const [shown, setShown] = useState<MessageMenu | null>(null);
  return (
    <SharedMenu
      controller={controller}
      label={() => t("chat.messageActions")}
      align={shown?.align}
      anchor={shown?.barNow()}
      onShownFor={(next) => {
        if (shown !== next) shown?.onOpenChange(false);
        next?.onOpenChange(true);
        if (next) setShown(next);
      }}
    >
      {() => shown && <MessageMenuRows menu={shown} />}
    </SharedMenu>
  );
}

function MessageMenuRows({ menu }: { menu: MessageMenu }) {
  const items = useSyncExternalStore(menu.onShownItemsChange, menu.shownItems);
  return <MenuRows rows={offeredWhile(use(ChatBusyContext), items)} />;
}

export function ChatBusy({ busy, children }: { busy: boolean; children?: ReactNode }) {
  const latest = useRef(busy);
  useLayoutEffect(() => { latest.current = busy; }, [busy]);
  const [isBusyNow] = useState(() => () => latest.current);
  const [controller] = useState(() => createMenuController<MessageMenu>());
  return (
    <ChatBusyContext value={busy}>
      <IsChatBusyNow value={isBusyNow}><MessageMenuController value={controller}>{children}</MessageMenuController></IsChatBusyNow>
      <SharedMessageMenu controller={controller} />
    </ChatBusyContext>
  );
}

const offeredWhile = (busy: boolean, items: readonly MessageMenuItem[]) => (busy ? items.filter((item) => !item.idleOnly) : items);

export const MESSAGE_ROW = "data-message-row";

const INTERACTIVE = "a, button, input, textarea, select, summary, label, [role=button], [contenteditable=true]";
const LONG_PRESS_MS = 450;

const isFreshEscape = (event: KeyboardEvent) => event.key === "Escape" && !event.defaultPrevented && !event.isComposing;

export function MessageActions({ side, at, forceOpen = false, menu, children }: {
  side: "user" | "bot";
  at: number;
  forceOpen?: boolean;
  menu: MessageMenuItem[];
  children?: ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const [sharedMenu] = useState(() => createMessageMenu({ barNow: () => bar.current, align: side === "user" ? "end" : "start", onOpenChange: setMenuOpen }));
  useLayoutEffect(() => sharedMenu.setItems(menu), [sharedMenu, menu]);
  return (
    <ActionBar bar={bar} mirrored={side === "user"} forceOpen={forceOpen} menuOpen={menuOpen} menu={menu}>
      <BuiltAheadOfUse at={at} isWanted={forceOpen} buttons={Children.toArray(children).length + (menu.length ? 1 : 0)}>
        {children}
        {menu.length > 0 && <MoreActions menu={sharedMenu} open={menuOpen} />}
      </BuiltAheadOfUse>
    </ActionBar>
  );
}

const ROOM_FOR_BUTTONS = "h-6 w-[calc(var(--buttons)*26px-2px)] pointer-coarse:h-9 pointer-coarse:w-[calc(var(--buttons)*38px-2px)]";

function BuiltAheadOfUse({ at, isWanted, buttons, children }: { at: number; isWanted: boolean; buttons: number; children: ReactNode }) {
  const rowsAboveScreen = use(AboveScreenContext);
  const [isBuilt, setBuilt] = useState(() => !rowsAboveScreen.has(at));
  return isWanted || isBuilt ? children : <RoomForButtons buttons={buttons} onReach={setBuilt} />;
}

function RoomForButtons({ buttons, onReach }: { buttons: number; onReach: (isBuilt: boolean) => void }) {
  const { whenNear } = use(AboveScreenContext);
  const room = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const row = room.current?.closest(`[${MESSAGE_ROW}]`);
    const reached = () => onReach(true);
    const tabbed = (event: KeyboardEvent) => { if (event.key === "Tab") reached(); };
    row?.addEventListener("pointerenter", reached);
    window.addEventListener("keydown", tabbed, true);
    return () => {
      row?.removeEventListener("pointerenter", reached);
      window.removeEventListener("keydown", tabbed, true);
    };
  }, [onReach]);
  useEffect(() => room.current ? whenNear(room.current, () => onReach(true)) : undefined, [whenNear, onReach]);
  return <span ref={room} className={ROOM_FOR_BUTTONS} style={{ "--buttons": buttons } as CSSProperties} />;
}

const MoreActions = memo(function MoreActions({ menu, open }: { menu: MessageMenu; open: boolean }) {
  useRedrawInANewLanguage();
  const controller = use(MessageMenuController);
  if (!controller) return null;
  return (
    <MenuTrigger
      controller={controller}
      payload={menu}
      aria-label={t("chat.messageActions")}
      title={open ? undefined : t("chat.messageActions")}
      className={MENU_ACTION}
    >
      <Icon name="dots-3-horizontal" size={14} />
    </MenuTrigger>
  );
});

function ActionBar({ bar, mirrored, forceOpen, menuOpen, menu, children }: { bar: RefObject<HTMLDivElement | null>; mirrored: boolean; forceOpen: boolean; menuOpen: boolean; menu: MessageMenuItem[]; children: ReactNode }) {
  const isBusyNow = use(IsChatBusyNow);
  const rowRef = useRef<HTMLElement | null>(null);
  const [hovered, setHovered] = useState(false);
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  const [tapped, setTapped] = useState(false);
  const shown = forceOpen || menuOpen || hovered || keyboardFocus || tapped;

  useEffect(() => {
    const row = bar.current?.closest<HTMLElement>(`[${MESSAGE_ROW}]`) ?? bar.current;
    rowRef.current = row;
    if (!row) return;
    let press: { x: number; y: number; at: number; timer: ReturnType<typeof setTimeout> } | null = null;
    const enter = (event: PointerEvent) => { if (event.pointerType !== "touch") setHovered(true); };
    const leave = (event: PointerEvent) => { if (event.pointerType !== "touch") setHovered(false); };
    const focusIn = (event: FocusEvent) => setKeyboardFocus(event.target instanceof Element && event.target.matches(":focus-visible"));
    const focusOut = (event: FocusEvent) => {
      if (event.relatedTarget instanceof Node && row.contains(event.relatedTarget)) return;
      setKeyboardFocus(false);
    };
    const inside = (target: EventTarget | null) => target instanceof Element && Boolean(bar.current?.contains(target));
    const down = (event: PointerEvent) => {
      if (event.pointerType !== "touch" || inside(event.target)) return;
      if (press) clearTimeout(press.timer);
      press = { x: event.clientX, y: event.clientY, at: Date.now(), timer: setTimeout(() => setTapped(true), LONG_PRESS_MS) };
    };
    const move = (event: PointerEvent) => {
      if (!press || event.pointerType !== "touch") return;
      if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10) {
        clearTimeout(press.timer);
        press = null;
      }
    };
    const cancel = () => {
      if (press) clearTimeout(press.timer);
      press = null;
    };
    const up = (event: PointerEvent) => {
      if (!press || event.pointerType !== "touch") return;
      clearTimeout(press.timer);
      const quick = Date.now() - press.at < LONG_PRESS_MS;
      press = null;
      if (!quick || (event.target instanceof Element && event.target.closest(INTERACTIVE))) return;
      if (window.getSelection()?.toString()) return;
      setTapped((value) => !value);
    };
    row.addEventListener("pointerenter", enter);
    row.addEventListener("pointerleave", leave);
    row.addEventListener("focusin", focusIn);
    row.addEventListener("focusout", focusOut);
    row.addEventListener("pointerdown", down);
    row.addEventListener("pointermove", move);
    row.addEventListener("pointerup", up);
    row.addEventListener("pointercancel", cancel);
    return () => {
      if (press) clearTimeout(press.timer);
      row.removeEventListener("pointerenter", enter);
      row.removeEventListener("pointerleave", leave);
      row.removeEventListener("focusin", focusIn);
      row.removeEventListener("focusout", focusOut);
      row.removeEventListener("pointerdown", down);
      row.removeEventListener("pointermove", move);
      row.removeEventListener("pointerup", up);
      row.removeEventListener("pointercancel", cancel);
    };
  }, [bar]);

  useEffect(() => {
    if (!tapped || menuOpen) return;
    const escape = (event: KeyboardEvent) => {
      if (!isFreshEscape(event)) return;
      event.preventDefault();
      setTapped(false);
    };
    const away = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || rowRef.current?.contains(event.target) || event.target.closest("[data-tour-card]")) return;
      setTapped(false);
    };
    window.addEventListener("keydown", escape);
    window.addEventListener("pointerdown", away);
    return () => {
      window.removeEventListener("keydown", escape);
      window.removeEventListener("pointerdown", away);
    };
  }, [tapped, menuOpen]);

  useLayoutEffect(() => {
    if (bar.current) menusOfBars.set(bar.current, () => offeredWhile(isBusyNow(), menu));
  }, [bar, isBusyNow, menu]);

  return (
    <div
      ref={bar}
      className={cn(
        "relative flex items-center gap-0.5 self-center transition-opacity duration-[180ms] ease-[cubic-bezier(0.22,1,0.36,1)]",
        mirrored && "flex-row-reverse",
        shown ? "opacity-100" : "pointer-events-none opacity-0 has-[[aria-expanded=true]]:pointer-events-auto has-[[aria-expanded=true]]:opacity-100",
      )}
      data-testid="message-actions"
      data-shown={shown ? "true" : undefined}
      onKeyDown={(event) => {
        const fromBar = event.currentTarget.contains(event.target as Node);
        if (!fromBar || menuOpen || forceOpen || !keyboardFocus || !isFreshEscape(event.nativeEvent)) return;
        event.preventDefault();
        (document.activeElement as HTMLElement | null)?.blur();
      }}
    >
      {children}
    </div>
  );
}

export function ReplyAction({ onReply, own = false }: { onReply: () => void; own?: boolean }) {
  if (useOtherDevice()?.offline) return null;
  return (
    <IconButton label={t("chat.replyToMessage")} square size="tight" onClick={onReply} className={MESSAGE_ACTION_TOUCH}>
      <Icon name={own ? "arrow-u-up-right" : "arrow-u-up-left"} size={14} />
    </IconButton>
  );
}
