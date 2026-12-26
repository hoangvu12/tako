export interface SystemMenuItem { key: string; label: string; detail?: string; symbol?: string; checked?: boolean; disabled?: boolean; danger?: boolean; separated?: boolean }

export type SystemMenuPresenter = (anchor: DOMRect, items: SystemMenuItem[]) => Promise<string | null>;

let presenter: SystemMenuPresenter | null = null;

export function installSystemMenu(next: SystemMenuPresenter | null): void {
  presenter = next;
}

export function systemMenu(): SystemMenuPresenter | null {
  return presenter;
}
