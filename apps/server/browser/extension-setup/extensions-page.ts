import type { BrowserName } from "./browsers.ts";
import { ignoreRefusal, waitFor, type Desktop, type DesktopElement } from "./desktop.ts";

const MENU_MS = 1_000;

export type Look = () => Promise<DesktopElement | null>;
export type WaitUntilDrawn = (look: Look) => Promise<DesktopElement | null>;

/** Controls are found by id and place: their names are in the browser's language. */
export interface ExtensionsPage {
  developerMode(): Promise<DesktopElement | null>;
  /** There only in Developer mode. */
  loadUnpacked(): Promise<DesktopElement | null>;
}

/** The page Chromium ships. Brave puts controls of its own inside Chromium's. */
class ChromiumPage implements ExtensionsPage {
  readonly #desktop: Desktop;
  readonly #window: string;
  readonly #waitUntilDrawn: WaitUntilDrawn;

  constructor(desktop: Desktop, window: string, waitUntilDrawn: WaitUntilDrawn) {
    this.#desktop = desktop;
    this.#window = window;
    this.#waitUntilDrawn = waitUntilDrawn;
  }

  developerMode(): Promise<DesktopElement | null> {
    return this.#waitUntilDrawn(() => this.#control("devMode", "switch"));
  }

  loadUnpacked(): Promise<DesktopElement | null> {
    return this.#waitUntilDrawn(() => this.#control("loadUnpacked", "button"));
  }

  async #control(id: string, role: string): Promise<DesktopElement | null> {
    const [found] = await this.#desktop.find(this.#window, "--native-id", id);
    if (found?.role !== "group") return found ?? null;
    return (await this.#desktop.findInside(found.ref_id!, role))[0] ?? null;
  }
}

/** Edge's own page. Only its switch has an id, and a narrow window keeps that one in a menu. */
class EdgePage implements ExtensionsPage {
  readonly #desktop: Desktop;
  readonly #window: string;
  readonly #waitUntilDrawn: WaitUntilDrawn;

  constructor(desktop: Desktop, window: string, waitUntilDrawn: WaitUntilDrawn) {
    this.#desktop = desktop;
    this.#window = window;
    this.#waitUntilDrawn = waitUntilDrawn;
  }

  developerMode(): Promise<DesktopElement | null> {
    let menuOpened = false;
    return this.#waitUntilDrawn(async () => {
      const there = await this.#switch();
      if (there || menuOpened || !await this.#isThere()) return there;
      const menu = (await this.#buttons()).find(({ path }) => path.at(-2)?.startsWith("document"));
      if (!menu) return null;
      await this.#desktop.click(menu.ref_id!);
      menuOpened = true;
      return waitFor(() => this.#switch(), MENU_MS);
    });
  }

  loadUnpacked(): Promise<DesktopElement | null> {
    let menuClosed = false;
    return this.#waitUntilDrawn(async () => {
      const closeMenu = (await this.#buttons()).find(({ path }) => path.at(-2) === "window");
      if (closeMenu && !menuClosed) {
        await this.#desktop.click(closeMenu.ref_id!);
        menuClosed = true;
      }
      // Edge shows three buttons side by side in Developer mode; the first loads a folder.
      const beside = (one: DesktopElement, other: DesktopElement | undefined) => one.path.join("/") === other?.path.join("/");
      const found = (await this.#buttons()).find((button, index, all) => beside(button, all[index + 1]) && beside(button, all[index + 2]));
      if (!found) await this.#clearSearch();
      return found ?? null;
    });
  }

  /** Edge's page takes the keyboard into its search field, and hides those buttons while it searches. */
  async #clearSearch(): Promise<void> {
    const typed = (await this.#desktop.find(this.#window, "--role", "textfield")).find(({ path, value }) => value && path.some((step) => step.startsWith("document")));
    if (typed) await this.#desktop.setValue(typed.ref_id!, "").catch(ignoreRefusal);
  }

  async #isThere(): Promise<boolean> {
    return (await this.#desktop.find(this.#window, "--role", "document")).some(({ value }) => value?.startsWith("edge://extensions"));
  }

  async #switch(): Promise<DesktopElement | null> {
    return (await this.#desktop.find(this.#window, "--native-id", "dev-switch"))[0] ?? null;
  }

  async #buttons(): Promise<DesktopElement[]> {
    return (await this.#desktop.find(this.#window, "--role", "button", "--limit", "0")).filter(({ path }) => path.some((step) => step.startsWith("document")));
  }
}

export const extensionsPage = (browser: BrowserName, desktop: Desktop, window: string, waitUntilDrawn: WaitUntilDrawn): ExtensionsPage => new (browser === "edge" ? EdgePage : ChromiumPage)(desktop, window, waitUntilDrawn);
