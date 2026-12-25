export interface SystemAlertOptions {
  title: string;
  message?: string;
  confirmLabel: string;
  singleAction?: boolean;
}

export interface SystemDialogs {
  alert(options: SystemAlertOptions): Promise<unknown>;
}

export function systemDialogs(): SystemDialogs | null {
  return null;
}
