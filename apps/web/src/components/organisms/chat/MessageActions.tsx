import { createContext, memo, use, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "@/components/atoms/icons/Icon";
import { cn } from "@/lib/cn";
import { useOtherDevice } from "@/lib/other-device";
import { t } from "@/lib/i18n";
import { createMenuController, MenuRows, MenuTrigger, SharedMenu, type MenuController, type MenuRow } from "@/components/molecules/Menu";

export const ACTION_ICON = { size: 16, strokeWidth: 1.6 } as const;

export const messageActionClass =
  "tako-press inline-flex size-6 items-center justify-center rounded-[8px] text-ink-secondary hover:bg-ink/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent pointer-coarse:size-9";

export type MessageMenuItem = MenuRow & { idleOnly?: boolean };

const menusOfBars = new WeakMap<Element, () => readonly MessageMenuItem[]>();
export const menuOfBar = (bar: Element): readonly MessageMenuItem[] => menusOfBars.get(bar)?.() ?? [];

export const ChatBusyContext = createContext(false);
const IsChatBusyNow = createContext<() => boolean>(() => false);

interface MessageMenu {
  itemsNow: () => readonly MessageMenuItem[];
  barNow: () => Element | null;
  align: "start" | "end";
  onOpenChange: (open: boolean) => void;
}

const MessageMenuController = createContext<MenuController<MessageMenu> | null>(null);

function SharedMessageMenu({ controller }: { controller: MenuController<MessageMenu> }) {
  const [shown, setShown] = useState<{ menu: MessageMenu; items: readonly MessageMenuItem[] } | null>(null);
  return (
    <SharedMenu
      controller={controller}
      label={() => t("chat.messageActions")}
      align={shown?.menu.align}
      anchor={shown?.menu.barNow()}
      onShownFor={(next) => {
        if (shown?.menu !== next) shown?.menu.onOpenChange(false);
        next?.onOpenChange(true);
        if (next) setShown({ menu: next, items: next.itemsNow() });
      }}
    >
      {() => shown && <MessageMenuRows items={shown.items} />}
    </SharedMenu>
  );
}

function MessageMenuRows({ items }: { items: readonly MessageMenuItem[] }) {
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

export function MessageActions({
  side,
  forceOpen = false,
  menu = [],
  children,
}: {
  side: "user" | "bot";
  forceOpen?: boolean;
  menu?: MessageMenuItem[];
  children?: ReactNode;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLElement | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const isBusyNow = use(IsChatBusyNow);
  const [hovered, setHovered] = useState(false);
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  const [tapped, setTapped] = useState(false);
  const mirrored = side === "user";
  const latestMenu = useRef(menu);
  const [sharedMenu] = useState<MessageMenu>(() => ({ itemsNow: () => latestMenu.current, barNow: () => rootRef.current, align: mirrored ? "end" : "start", onOpenChange: setMenuOpen }));
  const shown = forceOpen || menuOpen || hovered || keyboardFocus || tapped;

  useEffect(() => {
    const row = rootRef.current?.closest<HTMLElement>(`[${MESSAGE_ROW}]`) ?? rootRef.current;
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
    const inside = (target: EventTarget | null) => target instanceof Element && Boolean(rootRef.current?.contains(target));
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
  }, []);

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
    latestMenu.current = menu;
    if (rootRef.current) menusOfBars.set(rootRef.current, () => offeredWhile(isBusyNow(), menu));
  });

  return (
    <div
      ref={rootRef}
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
      {menu.length > 0 && <MoreActions menu={sharedMenu} open={menuOpen} />}
    </div>
  );
}

const MoreActions = memo(function MoreActions({ menu, open }: { menu: MessageMenu; open: boolean }) {
  const controller = use(MessageMenuController);
  if (!controller) return null;
  return (
    <MenuTrigger
      controller={controller}
      payload={menu}
      aria-label={t("chat.messageActions")}
      title={open ? undefined : t("chat.messageActions")}
      className={cn(messageActionClass, "aria-expanded:bg-ink/[0.06]")}
    >
      <Icon name="dots-3-horizontal" size={14} />
    </MenuTrigger>
  );
});

export function ReplyAction({ onReply, own = false }: { onReply: () => void; own?: boolean }) {
  if (useOtherDevice()?.offline) return null;
  return (
    <button type="button" onClick={onReply} aria-label={t("chat.replyToMessage")} title={t("chat.replyToMessage")} className={messageActionClass}>
      <Icon name={own ? "arrow-u-up-right" : "arrow-u-up-left"} size={14} />
    </button>
  );
}
