export const chatPane = (inside: Element | null): Element | null => inside?.closest("main") ?? null;

const isMainChat = (pane: Element): boolean => !pane.closest("[data-side-column]");
const isCovered = (pane: Element): boolean => !!pane.closest("[inert]");
const chatAt = (target: EventTarget | null): Element | null => (target instanceof Element ? chatPane(target) : null);

export function isKeyForChat(pane: Element | null, target: EventTarget | null): boolean {
  if (!pane) return true;
  const inUse = chatAt(target);
  return inUse ? inUse === pane : isMainChat(pane) && !isCovered(pane);
}

export function isDropForChat(pane: Element | null, target: EventTarget | null): boolean {
  if (target instanceof Element && target.closest("[data-takes-drops]")) return false;
  if (!pane) return true;
  const under = chatAt(target);
  return under ? under === pane : isMainChat(pane);
}
