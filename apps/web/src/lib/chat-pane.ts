export const chatPane = (inside: Element | null): Element | null => inside?.closest("main") ?? null;

const isUncoveredMainChat = (pane: Element): boolean => !pane.closest("[data-side-column], [inert]");

export function isKeyForChat(pane: Element | null, target: EventTarget | null): boolean {
  if (!pane) return true;
  const inUse = target instanceof Element ? chatPane(target) : null;
  return inUse ? inUse === pane : isUncoveredMainChat(pane);
}
