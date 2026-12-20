import { t } from "@/lib/i18n";

/** "Mac" on a Mac, "computer" elsewhere, as copy says it. */
export function deviceWord(): string {
  const platform = typeof window === "undefined" ? undefined : window.duskDesktop?.platform;
  return platform === "darwin" ? t("vpsLink.device.mac") : t("vpsLink.device.computer");
}

export const message = (error: unknown) => String((error as Error)?.message ?? error).replace(/^Error invoking remote method '[^']*':\s*(?:Error:\s*)?/, "");
