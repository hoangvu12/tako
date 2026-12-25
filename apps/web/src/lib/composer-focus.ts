import { shouldOpenKeyboardShortcuts } from "./keyboard-shortcuts";

export const COMPOSER_FIELD = '[data-tour="composer"] textarea';
export const leaveCaretInComposer = (press: { preventDefault(): void }) => press.preventDefault();
export const OVERLAY = '[role=dialog], [role=alertdialog], [aria-modal=true], [role=menu], [role=listbox], [data-panel-slot=open]';
const OWNS_TYPING = "[role=dialog], [role=alertdialog], [aria-modal=true], [role=menu], [role=menubar], [role=listbox], [role=tree], [role=grid], [role=combobox], [role=application]";
const SETTLE_CHECKS_MS = [0, 120, 320, 520, 720];

interface KeyLike {
  key: string;
  defaultPrevented: boolean;
  isComposing: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
}

interface FocusLike {
  tagName?: string;
  isContentEditable?: boolean;
  closest?(selector: string): FocusLike | null;
  getAttribute?(name: string): string | null;
}

function ownsTyping(active: FocusLike): boolean {
  const owner = active.closest?.(OWNS_TYPING);
  if (!owner) return false;
  const docked = owner.getAttribute?.("role") === "dialog" && owner.getAttribute?.("aria-modal") !== "true" && Boolean(owner.closest?.("[data-panel-slot]"));
  return !docked;
}

export function isEditable(active: FocusLike | null | undefined): boolean {
  if (!active) return false;
  const tag = active.tagName?.toUpperCase();
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || Boolean(active.isContentEditable);
}

export function keyTypesIntoComposer(event: KeyLike, active: FocusLike | null | undefined, overlayOpen: boolean): boolean {
  if (event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return false;
  // one character only: Enter, Tab, arrows, "Dead" and "Process" (an input method starting) stay where they are
  if ([...event.key].length !== 1) return false;
  // space presses buttons and scrolls the conversation
  if (event.key === " ") return false;
  if (overlayOpen) return false;
  if (isEditable(active)) return false;
  if (active && ownsTyping(active)) return false;
  return true;
}

export function focusReturnsToComposer(active: FocusLike | null | undefined, isPage: boolean, overlayOpen: boolean): boolean {
  if (overlayOpen) return false;
  if (!active || isPage) return true;
  if (isEditable(active)) return false;
  return !ownsTyping(active);
}

export function escapeIsUnclaimed(target: FocusLike | null | undefined, isPage: boolean): boolean {
  if (!target || isPage) return true;
  if (isEditable(target)) return false;
  return !ownsTyping(target);
}

const shown = (element: Element) => !element.closest("[inert]") && (element as HTMLElement).getClientRects().length > 0;

export function openOverlays(doc: Document = document, blocking = false): number {
  let count = 0;
  for (const element of doc.querySelectorAll(OVERLAY)) {
    if (!shown(element)) continue;
    if (blocking && element.closest("[data-panel-slot]") && !element.closest("[aria-modal=true]")) continue;
    count += 1;
  }
  return count;
}

export function underPanel(element: Element, doc: Document = element.ownerDocument): boolean {
  if (typeof doc.elementFromPoint !== "function") return false;
  const box = element.getBoundingClientRect();
  if (!box.width || !box.height) return false;
  const hit = doc.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
  return Boolean(hit && !element.contains(hit) && hit.closest("[data-panel-slot], #bot-panel"));
}

export function emptyComposerField(target: EventTarget | null): boolean {
  return target instanceof HTMLTextAreaElement && target.matches(COMPOSER_FIELD) && !target.value.trim();
}

export function composerField(doc: Document = document): HTMLTextAreaElement | null {
  const usable = [...doc.querySelectorAll<HTMLTextAreaElement>(COMPOSER_FIELD)].filter((field) => shown(field) && !field.disabled && !field.readOnly && !underPanel(field, doc));
  const beside = (field: Element) => field.closest("[data-panel-slot]") !== null;
  return usable.findLast((field) => !beside(field)) ?? usable.at(-1) ?? null;
}

const touchScreen = () => Boolean(window.matchMedia?.("(hover: none) and (pointer: coarse)").matches);

function focusField(field: HTMLTextAreaElement) {
  field.focus({ preventScroll: true });
  const end = field.value.length;
  field.setSelectionRange(end, end);
}

export function watchComposerFocus(win: Window = window): () => void {
  const doc = win.document;
  let pending: ReturnType<typeof setTimeout>[] = [];
  const cancel = () => { for (const timer of pending) clearTimeout(timer); pending = []; };

  const onPage = () => { const active = doc.activeElement; return !active || active === doc.body || active === doc.documentElement; };
  const watchClose = (before: number, holder: Element | null) => {
    cancel();
    if (touchScreen()) return;
    pending = SETTLE_CHECKS_MS.map((delay) => setTimeout(() => {
      const now = openOverlays(doc);
      const active = doc.activeElement;
      const isPage = onPage();
      if (now >= before && !(isPage && holder && !holder.isConnected)) return;
      if (active?.closest("[inert]")) return;
      cancel();
      const field = composerField(doc);
      if (!field || active === field || !focusReturnsToComposer(active, isPage, openOverlays(doc, true) > 0)) return;
      focusField(field);
    }, delay));
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" || event.key === "Enter") { watchClose(openOverlays(doc), onPage() ? null : doc.activeElement); return; }
    cancel();
    if (shouldOpenKeyboardShortcuts(event)) return;
    const active = doc.activeElement;
    if (!keyTypesIntoComposer(event, active, openOverlays(doc, true) > 0)) return;
    const field = composerField(doc);
    if (!field || field === active) return;
    // focus moves before the key lands, so the browser types the letter into the chat box itself
    focusField(field);
  };
  const closing = (event: KeyboardEvent) => event.key === "Escape" || event.key === "Enter";
  const onEscapeCapture = (event: KeyboardEvent) => { if (closing(event)) onKeyDown(event); };
  const onBubble = (event: KeyboardEvent) => { if (!closing(event)) onKeyDown(event); };
  const onClick = (event: MouseEvent) => {
    const target = event.target instanceof Element ? event.target.closest("button, [role=button], [role=menuitem], a") : null;
    watchClose(openOverlays(doc), target);
  };

  win.addEventListener("keydown", onEscapeCapture, true);
  win.addEventListener("keydown", onBubble);
  win.addEventListener("click", onClick, true);
  return () => {
    cancel();
    win.removeEventListener("keydown", onEscapeCapture, true);
    win.removeEventListener("keydown", onBubble);
    win.removeEventListener("click", onClick, true);
  };
}
