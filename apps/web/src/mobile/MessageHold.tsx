import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Copy, ExternalLink, Scan, Share } from "../icons";
import { copyText } from "@/lib/copy-text";
import { t } from "@/lib/i18n";
import { phoneBridge } from "@/lib/phone-bridge";
import { inAppLink } from "./viewers/ViewerHost";
import { ContextMenu, HOLD_MS, holdSink, MOVE_CANCEL, type ContextAction, type ContextReaction } from "./ContextMenu";
import { haptic } from "./haptics";
import { PAGE_HELD } from "@/components/organisms/mini-apps/PageMessage";
import { menuOfBar } from "@/components/organisms/chat/MessageActions";
import { reactionChoices } from "@/components/organisms/chat/Reactions";

const BUBBLE = "[data-mobile-chat] [data-message-row] [data-chat-bubble]";
const CARD = "[data-mobile-chat] [data-card-to-hold]";
const CONTROL_ON_CARD = "button:not([data-document-card]), a, input, textarea, [contenteditable='true']";

type Held = { bubble: HTMLElement; rect: DOMRect; radius: string; end: boolean; actions: ContextAction[]; reactions: ContextReaction[] };

const ICON_BOX = "flex size-[18px] items-center justify-center [&>svg]:size-[18px]";

const iconOf = (button: Element): Node | null => button.querySelector("svg")?.cloneNode(true) ?? null;

function Icon({ node }: { node: Node | null }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !node) return;
    el.replaceChildren(node.cloneNode(true));
  }, [node]);
  return <span ref={ref} className={ICON_BOX} />;
}

const barOf = (row: HTMLElement) => row.querySelector<HTMLElement>("[data-testid='message-actions']");
const buttonsOf = (bar: HTMLElement) => [...bar.querySelectorAll<HTMLButtonElement>(":scope > button, :scope > div > button")];

function menuActions(bar: Element): ContextAction[] {
  return menuOfBar(bar).map(({ key, label, note, icon, disabled }) => ({
    key: `menu:${key}`,
    label: typeof note === "string" ? `${label} · ${note}` : label,
    disabled,
    icon: <span className={ICON_BOX}>{icon}</span>,
    onSelect: () => menuOfBar(bar).find((now) => now.key === key && !now.disabled)?.onSelect?.(),
  }));
}

function readMessageActions(row: HTMLElement): { actions: ContextAction[]; reactions: ContextReaction[] } {
  if (row.matches(CARD)) return { actions: menuActions(row), reactions: [] };
  const bar = barOf(row);
  if (!bar) return { actions: [], reactions: [] };
  const actions: ContextAction[] = [];
  const reactions: ContextReaction[] = [];
  for (const button of buttonsOf(bar)) {
    const choices = reactionChoices(button);
    reactions.push(...choices.map(({ label, emoji, mine }) => ({ key: label, label, glyph: emoji, selected: mine })));
    const label = button.getAttribute("aria-label");
    if (choices.length || !label || button.getAttribute("aria-haspopup") === "menu") continue;
    actions.push({ key: `bar:${label}`, label, icon: <Icon node={iconOf(button)} />, onSelect: () => button.click() });
  }
  actions.push(...menuActions(bar));
  const copy = actions.findIndex((action) => action.label === t("chat.copyMessage")) + 1;
  actions.splice(copy || actions.length, 0, ...textActions(row));
  return { actions, reactions };
}

export function messageText(bubble: HTMLElement): string {
  const copy = bubble.cloneNode(true) as HTMLElement;
  for (const el of copy.querySelectorAll("[data-copy-skip], [data-code-plate], [data-code-label], .sr-only, [aria-hidden='true'], button")) el.remove();
  return (copy.innerText || copy.textContent || "").trim();
}

function textActions(row: HTMLElement): ContextAction[] {
  const bubble = row.querySelector<HTMLElement>("[data-chat-bubble]");
  const phone = phoneBridge();
  const text = bubble ? messageText(bubble) : "";
  if (!phone || !text) return [];
  const actions: ContextAction[] = [{ key: "phone:select", label: t("mobile.select.title"), icon: <Scan size={18} />, onSelect: () => phone.view({ kind: "text", text }) }];
  if (phone.share) actions.push({ key: "phone:share", label: t("mobile.message.share"), icon: <Share size={18} />, onSelect: () => void phone.share!({ text }).catch(() => {}) });
  return actions;
}

export function linkActions(url: string): ContextAction[] {
  const phone = phoneBridge();
  const actions: ContextAction[] = [
    { key: "link:open", label: t("mobile.link.open"), icon: <ExternalLink size={18} />, onSelect: () => phone?.openLink(url) },
    { key: "link:copy", label: t("mobile.link.copy"), icon: <Copy size={18} />, onSelect: () => void copyText(url) },
  ];
  if (phone?.share) actions.push({ key: "link:share", label: t("mobile.link.share"), icon: <Share size={18} />, onSelect: () => void phone.share!({ url }).catch(() => {}) });
  return actions;
}

function pickReaction(row: HTMLElement, label: string): void {
  const bar = barOf(row);
  if (bar) buttonsOf(bar).flatMap(reactionChoices).find((choice) => choice.label === label)?.pick();
}

export function heldBubble(target: EventTarget | null): { bubble: HTMLElement; row: HTMLElement } | null {
  const el = target instanceof Element ? target : null;
  const card = el?.closest<HTMLElement>(CARD);
  if (card) return el?.closest(CONTROL_ON_CARD) ? null : { bubble: card, row: card };
  const bubble = el?.closest<HTMLElement>(BUBBLE);
  if (!bubble || el?.closest("button, input, textarea, [contenteditable='true'], [aria-hidden='true'], [data-selectable]")) return null;
  const row = bubble.closest<HTMLElement>("[data-message-row]");
  if (!row?.querySelector("[data-testid='message-actions']")) return null;
  return { bubble, row };
}

function Preview({ bubble, width }: { bubble: HTMLElement; width: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const host = ref.current;
    if (!host) return;
    const copy = bubble.cloneNode(true) as HTMLElement;
    copy.removeAttribute("id");
    for (const el of copy.querySelectorAll("[id]")) el.removeAttribute("id");
    copy.style.width = `${width}px`;
    copy.style.maxWidth = "none";
    copy.style.margin = "0";
    copy.style.visibility = "visible";
    host.replaceChildren(copy);
  }, [bubble, width]);
  return <div ref={ref} data-mobile-chat="" className="pointer-events-none" style={{ padding: 0 }} />;
}

export function MessageHold({ rootRef }: { rootRef: RefObject<HTMLElement | null> }) {
  const [held, setHeld] = useState<Held | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let timer = 0;
    let start: { x: number; y: number } | null = null;
    let fired = false;
    let sink: ((on: boolean | null) => void) | null = null;
    const cancel = () => { window.clearTimeout(timer); timer = 0; start = null; sink?.(false); sink = null; };
    const open = ({ bubble, row }: { bubble: HTMLElement; row: HTMLElement }, link?: string | null) => {
      row.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true, pointerType: "touch" }));
      haptic("hold");
      const rect = bubble.getBoundingClientRect();
      const { actions, reactions } = link ? { actions: linkActions(link), reactions: [] } : readMessageActions(row);
      if (!actions.length && !reactions.length) return;
      setHeld({ bubble, rect, radius: getComputedStyle(bubble).borderRadius, end: row.classList.contains("items-end"), actions, reactions });
      setOpen(true);
    };
    const onPageHeld = (event: Event) => {
      const page = event.target as HTMLElement, row = page.closest<HTMLElement>(`${CARD}, [data-message-row]`);
      if (row) open({ bubble: page, row });
    };
    const onTouchStart = (event: TouchEvent) => {
      fired = false;
      if (event.touches.length !== 1) { cancel(); return; }
      const found = heldBubble(event.target);
      if (!found) return;
      const link = inAppLink(event.target);
      start = { x: event.touches[0].clientX, y: event.touches[0].clientY };
      sink = holdSink(found.bubble);
      sink(true);
      timer = window.setTimeout(() => {
        timer = 0;
        fired = true;
        sink?.(null);
        sink = null;
        open(found, link);
      }, HOLD_MS);
    };
    const onTouchMove = (event: TouchEvent) => {
      if (!start || !timer) return;
      const touch = event.touches[0];
      if (Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > MOVE_CANCEL) cancel();
    };
    const onTouchEnd = (event: TouchEvent) => {
      if (fired && event.cancelable) event.preventDefault();
      cancel();
    };
    root.addEventListener("touchstart", onTouchStart, { passive: true });
    root.addEventListener("touchmove", onTouchMove, { passive: true });
    root.addEventListener("touchend", onTouchEnd);
    root.addEventListener("touchcancel", cancel);
    root.addEventListener(PAGE_HELD, onPageHeld);
    return () => {
      cancel();
      root.removeEventListener("touchstart", onTouchStart);
      root.removeEventListener("touchmove", onTouchMove);
      root.removeEventListener("touchend", onTouchEnd);
      root.removeEventListener("touchcancel", cancel);
      root.removeEventListener(PAGE_HELD, onPageHeld);
    };
  }, [rootRef]);

  const close = useCallback(() => setOpen(false), []);
  const row = held?.bubble.closest<HTMLElement>("[data-message-row]") ?? null;
  return (
    <ContextMenu
      open={open && Boolean(held)}
      anchor={held?.rect ?? null}
      label={t("chat.messageActions")}
      preview={held ? <Preview bubble={held.bubble} width={held.rect.width} /> : null}
      radius={held?.radius}
      actions={held?.actions ?? []}
      reactions={held?.reactions.length ? held.reactions : undefined}
      onReact={(label) => { if (row) pickReaction(row, label); }}
      end={held?.end}
      source={held?.bubble}
      onClose={close}
    />
  );
}
