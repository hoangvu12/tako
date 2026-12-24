import { basename } from "node:path";

import type { InstalledBrowser } from "./browsers.ts";
import { DesktopRefusal, waitFor, type Desktop, type DesktopElement, type DesktopWindow } from "./desktop.ts";
import { extensionsPage, type ExtensionsPage, type Look } from "./extensions-page.ts";
import { SetupProblem } from "./problems.ts";

const WINDOW_MS = 20_000;
const LOOK_MS = 1_000;
const TIMES_SHOWN = 2;
const PAGE_TRIES = 3;
const MOST_TABS = 5;
const FOLDER_DIALOG_MS = 10_000;
const CONNECTED_MS = 30_000;
const SWITCHED_ON_AGAIN_MS = 5_000;

// Windows' own ids in its folder dialog.
const FOLDER_FIELD = "1152";
const FOLDER_OK = "1";
const MOST_DIALOGS = 5;

const ignoreRefusal = (error: unknown): null => {
  if (error instanceof DesktopRefusal) return null;
  throw error;
};

/** Chrome, Edge and Brave ignore their extensions page on the command line and load a folder only from their own dialog. */
export class ExtensionLoader {
  readonly #desktop: Desktop;
  readonly #browser: InstalledBrowser;
  readonly #folder: string;
  readonly #connected: () => boolean;

  constructor(options: { desktop: Desktop; browser: InstalledBrowser; folder: string; connected: () => boolean }) {
    this.#desktop = options.desktop;
    this.#browser = options.browser;
    this.#folder = options.folder;
    this.#connected = options.connected;
  }

  async load({ alreadyLoaded }: { alreadyLoaded: boolean }): Promise<void> {
    const front = (await this.#desktop.windows()).find((window) => window.is_focused) ?? null;
    // A closed browser opens the windows of the person's last visit first.
    if ((await this.#windows()).length === 0) await this.#open(front);
    const persons = await this.#windowIds();
    const window = await this.#open(front, "--new-window");
    const page = extensionsPage(this.#browser.name, this.#desktop, window, (look) => this.#waitUntilDrawn(look, window, front));
    try {
      const loadUnpacked = await this.#loadUnpackedButton(page, window, front, persons);
      if (!alreadyLoaded || !await waitFor(() => this.#connected() || null, SWITCHED_ON_AGAIN_MS)) await this.#loadFolder(loadUnpacked, front);
      if (!await waitFor(() => this.#connected() || null, CONNECTED_MS)) throw new SetupProblem("not-connected");
    } catch (error) {
      if (!await this.#isOpen(window)) throw new SetupProblem("window-closed", { cause: error });
      throw error instanceof DesktopRefusal ? new SetupProblem("unknown-page", { cause: error }) : error;
    } finally {
      await this.#close(window);
      await this.#giveFrontBack(front, window);
    }
  }

  async #windows(): Promise<DesktopWindow[]> {
    const program = basename(this.#browser.program).toLowerCase();
    return (await this.#desktop.windows()).filter((window) => window.app_name.toLowerCase() === program);
  }

  async #isOpen(id: string): Promise<boolean> {
    return (await this.#windows()).some((window) => window.id === id);
  }

  async #windowIds(): Promise<Set<string>> {
    return new Set((await this.#windows()).map(({ id }) => id));
  }

  async #open(front: DesktopWindow | null, ...args: string[]): Promise<string> {
    const before = await this.#windowIds();
    await this.#desktop.launch(this.#browser.program, ...args).catch(ignoreRefusal);
    const opened = await waitFor(() => this.#openedWith((window) => this.#address(window), before, front), WINDOW_MS);
    if (!opened) throw new SetupProblem("no-window");
    return opened.window;
  }

  /** A browser's popups are windows too, so only a control inside tells which new window it is. */
  async #openedWith(look: (window: string) => Promise<DesktopElement | null>, before: Set<string>, front: DesktopWindow | null): Promise<{ window: string; control: DesktopElement } | null> {
    for (const { id, title } of await this.#windows()) {
      if (before.has(id)) continue;
      await this.#giveFrontBack(front, id);
      const control = title ? await look(id).catch(ignoreRefusal) : null;
      if (control) return { window: id, control };
    }
    return null;
  }

  async #address(window: string): Promise<DesktopElement | null> {
    const fields = await this.#desktop.find(window, "--role", "textfield");
    return fields.find((field) => field.path.some((step) => step.startsWith("toolbar"))) ?? null;
  }

  async #loadUnpackedButton(page: ExtensionsPage, window: string, front: DesktopWindow | null, persons: Set<string>): Promise<DesktopElement> {
    for (let tries = 0; tries < PAGE_TRIES; tries++) {
      const loadUnpacked = await this.#showLoadUnpacked(page, window, front).catch(async (error: unknown) => {
        ignoreRefusal(error);
        await this.#dismissPopups(persons, front);
        return null;
      });
      if (loadUnpacked) return loadUnpacked;
    }
    throw new SetupProblem("unknown-page");
  }

  async #showLoadUnpacked(page: ExtensionsPage, window: string, front: DesktopWindow | null): Promise<DesktopElement | null> {
    await this.#goToExtensionsPage(window, front);
    const developerMode = await page.developerMode();
    if (!developerMode) return null;
    if (developerMode.states.includes("disabled")) throw new SetupProblem("blocked-by-organization");
    // Refused also when the switch did turn on but its covered page isn't drawn.
    if (!developerMode.states.includes("checked")) await this.#desktop.check(developerMode.ref_id!).catch(ignoreRefusal);
    return page.loadUnpacked();
  }

  /**
   * A browser doesn't draw a page that other windows cover completely, and the page then reads as it last looked.
   * With the keyboard in the address bar, a key the person presses meanwhile doesn't reach the page, and Enter opens the
   * address also when the browser put a page of its own in the window.
   */
  async #waitUntilDrawn(look: Look, window: string, front: DesktopWindow | null): Promise<DesktopElement | null> {
    for (let shown = 0; shown < TIMES_SHOWN; shown++) {
      const found = await waitFor(look, LOOK_MS);
      if (found) return found;
      await this.#desktop.pressHeaded(window, "ctrl+l");
      await this.#giveFrontBack(front, window);
    }
    return waitFor(look, LOOK_MS);
  }

  async #goToExtensionsPage(window: string, front: DesktopWindow | null): Promise<void> {
    const address = await this.#address(window);
    if (!address) throw new SetupProblem("unknown-page");
    await this.#desktop.setValue(address.ref_id!, this.#browser.extensionsPage);
    await this.#desktop.pressHeaded(window, "return");
    await this.#giveFrontBack(front, window);
  }

  async #loadFolder(loadUnpacked: DesktopElement, front: DesktopWindow | null): Promise<void> {
    if (loadUnpacked.states.includes("disabled")) throw new SetupProblem("blocked-by-organization");
    const before = await this.#windowIds();
    await this.#desktop.click(loadUnpacked.ref_id!);
    const opened = await waitFor(async () => (await this.#windows()).some(({ id, title }) => title && !before.has(id)) || null, FOLDER_DIALOG_MS);
    // Chrome and Brave then say on the page that a policy blocks installing.
    if (!opened) throw new SetupProblem("blocked-by-organization");
    const dialog = await waitFor(() => this.#openedWith((window) => this.#dialogControl(window, FOLDER_FIELD, "textfield"), before, front), FOLDER_DIALOG_MS);
    if (!dialog) throw new SetupProblem(await this.#dismissDialogs(before) ? "unknown-page" : "window-closed");
    try {
      const ok = await this.#dialogControl(dialog.window, FOLDER_OK, "button");
      if (!ok) throw new SetupProblem("unknown-page");
      await this.#desktop.setValue(dialog.control.ref_id!, this.#folder);
      await this.#desktop.click(ok.ref_id!);
      if (!await waitFor(async () => await this.#isOpen(dialog.window) ? null : true, FOLDER_DIALOG_MS)) throw new SetupProblem("unknown-page");
    } catch (error) {
      if (!await this.#isOpen(dialog.window)) throw new SetupProblem("window-closed", { cause: error });
      await this.#dismissDialogs(before);
      throw error;
    }
  }

  /** As Chrome's "Set Google Chrome as your default browser": it has no title, and its window takes no keys until it is gone. */
  async #dismissPopups(persons: Set<string>, front: DesktopWindow | null): Promise<void> {
    for (const { id, title } of await this.#windows()) {
      if (title || persons.has(id)) continue;
      await this.#desktop.pressHeaded(id, "escape").catch(ignoreRefusal);
      await this.#giveFrontBack(front, id);
    }
  }

  async #dismissDialogs(before: Set<string>): Promise<boolean> {
    for (let dismissed = 0; dismissed < MOST_DIALOGS; dismissed++) {
      const dialog = (await this.#windows()).find(({ id }) => !before.has(id));
      if (!dialog) return dismissed > 0;
      await this.#desktop.pressHeaded(dialog.id, "escape").catch(ignoreRefusal);
    }
    return true;
  }

  async #dialogControl(dialog: string, id: string, role: string): Promise<DesktopElement | null> {
    return (await this.#desktop.find(dialog, "--native-id", id, "--role", role))[0] ?? null;
  }

  async #close(window: string): Promise<void> {
    for (let closed = 0; closed < MOST_TABS && await this.#isOpen(window); closed++) await this.#closeTab(window).catch(ignoreRefusal);
  }

  async #closeTab(window: string): Promise<void> {
    const inTab = (button: DesktopElement) => button.path.some((step) => step.startsWith("tab:"));
    const buttons = await this.#desktop.find(window, "--role", "button", "--limit", "0");
    // A tab's other buttons are switched off, as "Mute tab" is without sound, or have no name.
    const close = buttons.find((button) => inTab(button) && button.name && !button.states.includes("disabled"));
    if (close) await this.#desktop.click(close.ref_id!);
  }

  async #giveFrontBack(front: DesktopWindow | null, ours: string): Promise<void> {
    if (!front) return;
    const now = (await this.#desktop.windows()).find((window) => window.is_focused);
    if (now && now.id !== ours) return;
    await this.#desktop.focusHeaded(front.id).catch(ignoreRefusal);
  }
}
