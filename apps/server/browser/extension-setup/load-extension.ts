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

const ignoreRefusal = (error: unknown) => {
  if (!(error instanceof DesktopRefusal)) throw error;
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
    const window = (await this.#open(front, "--new-window")).id;
    const page = extensionsPage(this.#browser.name, this.#desktop, window, (look) => this.#waitUntilDrawn(look, window, front));
    try {
      const loadUnpacked = await this.#loadUnpackedButton(page, window, front);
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

  async #open(front: DesktopWindow | null, ...args: string[]): Promise<DesktopWindow> {
    const before = new Set((await this.#windows()).map(({ id }) => id));
    await this.#desktop.launch(this.#browser.program, ...args).catch(ignoreRefusal);
    const opened = await waitFor(() => this.#newest(before), WINDOW_MS);
    if (!opened) throw new SetupProblem("no-window");
    await this.#giveFrontBack(front, opened.id);
    return opened;
  }

  async #loadUnpackedButton(page: ExtensionsPage, window: string, front: DesktopWindow | null): Promise<DesktopElement> {
    for (let tries = 0; tries < PAGE_TRIES; tries++) {
      if (tries > 0) {
        // A page the browser opened by itself, as "What's new" after its update, has the keyboard instead of the address bar.
        await this.#desktop.pressHeaded(window, "ctrl+l");
        await this.#giveFrontBack(front, window);
      }
      await this.#goToExtensionsPage(window, front);
      const developerMode = await page.developerMode();
      if (!developerMode) continue;
      if (developerMode.states.includes("disabled")) throw new SetupProblem("blocked-by-organization");
      // Refused also when the switch did turn on but its covered page isn't drawn.
      if (!developerMode.states.includes("checked")) await this.#desktop.check(developerMode.ref_id!).catch(ignoreRefusal);
      const loadUnpacked = await page.loadUnpacked();
      if (loadUnpacked) return loadUnpacked;
    }
    throw new SetupProblem("unknown-page");
  }

  /** A browser doesn't draw a page that other windows cover completely, and the page then reads as it last looked. */
  async #waitUntilDrawn(look: Look, window: string, front: DesktopWindow | null): Promise<DesktopElement | null> {
    for (let shown = 0; shown < TIMES_SHOWN; shown++) {
      const found = await waitFor(look, LOOK_MS);
      if (found) return found;
      await this.#desktop.focusHeaded(window);
      await this.#giveFrontBack(front, window);
    }
    return waitFor(look, LOOK_MS);
  }

  async #goToExtensionsPage(window: string, front: DesktopWindow | null): Promise<void> {
    const address = await waitFor(async () => {
      const fields = await this.#desktop.find(window, "--role", "textfield");
      return fields.find((field) => field.path.some((step) => step.startsWith("toolbar")))?.ref_id ?? null;
    }, WINDOW_MS);
    if (!address) throw new SetupProblem("unknown-page");
    await this.#desktop.setValue(address, this.#browser.extensionsPage);
    await this.#desktop.pressHeaded(window, "return");
    await this.#giveFrontBack(front, window);
  }

  async #loadFolder(loadUnpacked: DesktopElement, front: DesktopWindow | null): Promise<void> {
    if (loadUnpacked.states.includes("disabled")) throw new SetupProblem("blocked-by-organization");
    const before = new Set((await this.#windows()).map(({ id }) => id));
    await this.#desktop.click(loadUnpacked.ref_id!);
    const dialog = await waitFor(() => this.#newest(before), FOLDER_DIALOG_MS);
    // Chrome and Brave then say on the page that a policy blocks installing.
    if (!dialog) throw new SetupProblem("blocked-by-organization");
    try {
      await this.#giveFrontBack(front, dialog.id);
      const field = await waitFor(() => this.#dialogControl(dialog.id, FOLDER_FIELD, "textfield"), FOLDER_DIALOG_MS);
      const ok = await this.#dialogControl(dialog.id, FOLDER_OK, "button");
      if (!field || !ok) throw new SetupProblem("unknown-page");
      await this.#desktop.setValue(field.ref_id!, this.#folder);
      await this.#desktop.click(ok.ref_id!);
      if (!await waitFor(async () => await this.#isOpen(dialog.id) ? null : true, FOLDER_DIALOG_MS)) throw new SetupProblem("unknown-page");
    } catch (error) {
      if (!await this.#isOpen(dialog.id)) throw new SetupProblem("window-closed", { cause: error });
      await this.#dismissDialogs(before);
      throw error;
    }
  }

  async #newest(before: Set<string>): Promise<DesktopWindow | null> {
    return (await this.#windows()).find(({ id }) => !before.has(id)) ?? null;
  }

  async #dismissDialogs(before: Set<string>): Promise<void> {
    for (let dismissed = 0; dismissed < MOST_DIALOGS; dismissed++) {
      const dialog = await this.#newest(before);
      if (!dialog) return;
      await this.#desktop.pressHeaded(dialog.id, "escape").catch(ignoreRefusal);
    }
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
