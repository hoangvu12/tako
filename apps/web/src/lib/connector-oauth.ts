import { externalOpener } from "./app-links";

export interface PendingAuthorization {
  url: string;
  createdAt: number;
}

export const AUTHORIZATION_LINK_MS = 10 * 60 * 1_000;

export function reusableConnectionUrl(page: PendingAuthorization | null | undefined, now = Date.now()): string | null {
  return page && now >= page.createdAt && now - page.createdAt < AUTHORIZATION_LINK_MS ? page.url : null;
}

export const opensPagesExternally = () => Boolean(window.takoDesktop);

/** A browser opens a tab only during the click, before a request consumes its user activation. */
export function reserveConnectionPage() {
  const openExternal = externalOpener();
  const appOpensLinks = !openExternal && opensPagesExternally();
  let page: Window | null = null;
  let navigated = false;
  let cancelled = false;
  if (!openExternal && !appOpensLinks) {
    try {
      page = window.open("", "_blank");
      if (page) page.opener = null;
    } catch {
      page?.close();
      page = null;
    }
  }
  return {
    async open(url: string): Promise<boolean> {
      if (cancelled) return false;
      if (openExternal) {
        await openExternal(url);
        return !cancelled;
      }
      if (appOpensLinks) {
        window.open(url, "_blank", "noopener,noreferrer");
        return true;
      }
      if (!page || page.closed) return false;
      try {
        page.location.replace(url);
        navigated = true;
        return true;
      } catch {
        return false;
      }
    },
    cancel() {
      cancelled = true;
      if (!navigated && page && !page.closed) page.close();
    },
  };
}
