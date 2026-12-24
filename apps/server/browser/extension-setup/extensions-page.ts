import type { BrowserName } from "./browsers.ts";
import { waitFor, type Desktop, type DesktopElement } from "./desktop.ts";

const MENU_MS = 3_000;

/** A browser's page of extensions in one of its windows. Its controls are found by id and place, never by their names,
 * which are in the browser's language. */
export interface ExtensionsPage {
  /** The switch, or null while the page isn't there yet. */
  developerMode(): Promise<DesktopElement | null>;
  /** The button, once Developer mode is on. */
  loadUnpacked(): Promise<DesktopElement | null>;
}

/** The page Chromium ships. Brave puts controls of its own inside Chromium's. */
class ChromiumPage implements ExtensionsPage {
  readonly #desktop: Desktop;
  readonly #window: string;

  constructor(desktop: Desktop, window: string) {
    this.#desktop = desktop;
    this.#window = window;
  }

  developerMode(): Promise<DesktopElement | null> {
    return this.#control("devMode", "switch");
  }

  loadUnpacked(): Promise<DesktopElement | null> {
    return this.#control("loadUnpacked", "button");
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

  constructor(desktop: Desktop, window: string) {
    this.#desktop = desktop;
    this.#window = window;
  }

  async developerMode(): Promise<DesktopElement | null> {
    if (!(await this.#desktop.find(this.#window, "--role", "document")).some(({ value }) => value?.startsWith("edge://extensions"))) return null;
    const there = await this.#switch();
    if (there) return there;
    const menu = (await this.#buttons()).find(({ path }) => path.at(-2)?.startsWith("document"));
    if (!menu) return null;
    await this.#desktop.click(menu.ref_id!);
    return waitFor(() => this.#switch(), MENU_MS);
  }

  async loadUnpacked(): Promise<DesktopElement | null> {
    const buttons = await this.#buttons();
    const closeMenu = buttons.find(({ path }) => path.at(-2) === "window");
    if (closeMenu) {
      await this.#desktop.click(closeMenu.ref_id!);
      return null;
    }
    // The first of the three that Developer mode shows side by side.
    const beside = (one: DesktopElement, other: DesktopElement | undefined) => one.path.join("/") === other?.path.join("/");
    return buttons.find((button, index) => beside(button, buttons[index + 1]) && beside(button, buttons[index + 2])) ?? null;
  }

  async #switch(): Promise<DesktopElement | null> {
    return (await this.#desktop.find(this.#window, "--native-id", "dev-switch"))[0] ?? null;
  }

  async #buttons(): Promise<DesktopElement[]> {
    return (await this.#desktop.find(this.#window, "--role", "button", "--limit", "0")).filter(({ path }) => path.some((step) => step.startsWith("document")));
  }
}

export const extensionsPage = (browser: BrowserName, desktop: Desktop, window: string): ExtensionsPage => new (browser === "edge" ? EdgePage : ChromiumPage)(desktop, window);
