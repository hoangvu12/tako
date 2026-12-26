import { fillPage } from "./browser/viewers/viewport.ts";

export type PageSize = { width: number; height: number };

/** Page size in CSS pixels. agent-browser sizes the Chrome window, and headless full Chrome (Chrome for Testing) takes its
 * emulated UI out of it (page 1280×577, screencast 1280×720); `set viewport` is agent-browser's only page-size control. */
export const BROWSER_VIEWPORT: PageSize = { width: 1280, height: 720 };

export const viewportArgs = (size: PageSize): string[] => ["set", "viewport", String(size.width), String(size.height)];

/** A screenshot of a page larger than the standard one comes as JPEG unless the bot asked for a format: a tall PNG of a
 * busy page can pass the 5 MB that Claude's API (2026) takes for one image. */
const ENLARGED_PICTURE = { format: "jpeg", quality: 80 } as const;

/** agent-browser's live stream sends frames at the page's own size, and a frame of a page of
 * noise this large is about 2.8 MB of base64: a larger panel gets this many pixels in its shape, drawn larger. */
export const MAX_PAGE_PIXELS = 1280 * 2560;

export function streamedPage(panel: PageSize): PageSize {
  const page = fillPage(panel);
  const pixels = page.width * page.height;
  if (pixels <= MAX_PAGE_PIXELS) return page;
  const scale = Math.sqrt(MAX_PAGE_PIXELS / pixels);
  return { width: Math.floor(page.width * scale), height: Math.floor(page.height * scale) };
}

const key = (size: PageSize) => `${size.width}x${size.height}`;

export interface PageSizeHost {
  apply(session: string, size: PageSize): Promise<unknown>;
  lane(session: string, work: () => Promise<void>): Promise<void | null>;
  watched(session: string): boolean;
}

export class PageSizes {
  readonly #host: PageSizeHost;
  readonly #sessions = new Map<string, { wanted: PageSize; applied: string | null; applying: Promise<void> | null }>();

  constructor(host: PageSizeHost) {
    this.#host = host;
  }

  #entry(session: string) {
    let entry = this.#sessions.get(session);
    if (!entry) this.#sessions.set(session, entry = { wanted: BROWSER_VIEWPORT, applied: null, applying: null });
    return entry;
  }

  wanted(session: string): PageSize {
    return this.#sessions.get(session)?.wanted ?? BROWSER_VIEWPORT;
  }

  forget(session: string): void {
    const entry = this.#sessions.get(session);
    if (!entry) return;
    if (entry.wanted === BROWSER_VIEWPORT && !entry.applying) this.#sessions.delete(session);
    else entry.applied = null;
  }

  resize(session: string, panel: PageSize | null, fresh = false): Promise<void> {
    const entry = this.#entry(session);
    entry.wanted = panel ? streamedPage(panel) : BROWSER_VIEWPORT;
    if (fresh) entry.applied = null;
    if (!entry.applying && this.#behind(session, entry)) entry.applying = this.#follow(session, entry);
    return entry.applying ?? Promise.resolve();
  }

  #behind(session: string, entry: { wanted: PageSize; applied: string | null }): boolean {
    return this.#host.watched(session) && entry.applied !== key(entry.wanted);
  }

  async #follow(session: string, entry: { wanted: PageSize; applied: string | null; applying: Promise<void> | null }): Promise<void> {
    try {
      while (this.#behind(session, entry)) {
        await this.#host.lane(session, async () => {
          const wanted = entry.wanted;
          if (!this.#behind(session, entry)) return;
          await this.#host.apply(session, wanted).catch(() => undefined);
          entry.applied = key(wanted);
        });
      }
    } finally {
      entry.applying = null;
    }
  }

  async beforeCall(session: string): Promise<boolean> {
    const entry = this.#entry(session);
    const wanted = entry.wanted;
    if (entry.applied === key(wanted)) return false;
    await this.#host.apply(session, wanted).catch(() => undefined);
    entry.applied = key(wanted);
    return true;
  }

  async again(session: string): Promise<void> {
    this.forget(session);
    await this.beforeCall(session);
  }

  callArguments(session: string, params: unknown): unknown {
    const call = params as { name?: unknown; arguments?: Record<string, unknown> } | null;
    const size = this.wanted(session);
    if (call?.name !== "agent_browser_screenshot" || size.width * size.height <= BROWSER_VIEWPORT.width * BROWSER_VIEWPORT.height) return params;
    if (call.arguments?.format !== undefined) return params;
    return { ...call, arguments: { ...call.arguments, ...ENLARGED_PICTURE } };
  }
}
