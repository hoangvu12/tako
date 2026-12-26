export const RELEASES_URL = "https://github.com/hoangvu12/tako/releases";
export const LICENSE_URL = "https://github.com/hoangvu12/tako/blob/main/LICENSE";
export const THIRD_PARTY_NOTICES_URL = "/third-party-notices.txt";

export function appVersion(): string {
  return typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev";
}

const PLATFORM_NAMES: Record<string, string> = {
  darwin: "macOS",
  win32: "Windows",
  linux: "Linux",
};

export function platformLabel(platform?: string): string | null {
  return (platform && PLATFORM_NAMES[platform]) ?? null;
}

export interface ExternalPages {
  open(url: string): Promise<void>;
  close?(): void;
}

let hostPages: ExternalPages | null = null;

export function setExternalPages(pages: ExternalPages | null): void {
  hostPages = pages;
}

export function externalOpener(): ((url: string) => Promise<unknown>) | null {
  return window.takoDesktop?.openExternal ?? hostPages?.open ?? null;
}

export function closeExternalPage(): void {
  hostPages?.close?.();
}

export async function openExternalLink(url: string): Promise<void> {
  const open = externalOpener();
  if (open) {
    await open(url);
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

/** Opens a sign-in page; false when it did not open. A plain browser tab blocks a page opened after the sign-in's start
 * answered (no click to carry it), and only a window.open without noopener says so. */
export async function openSignInPage(link: string): Promise<boolean> {
  if (externalOpener()) return openExternalLink(link).then(() => true, () => false);
  const page = window.open(link, "_blank");
  if (!page) return false;
  try { page.opener = null; } catch {}
  return true;
}
