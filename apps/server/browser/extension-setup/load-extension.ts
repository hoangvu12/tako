import type { OpenBrowser } from "../open-browser/address.ts";
import type { StableBrowser } from "./browsers.ts";
import { DesktopRefusal, ignoreRefusal, waitFor, type Desktop, type DesktopElement, type DesktopWindow } from "./desktop.ts";
import { extensionsPage, type ExtensionsPage, type Look } from "./extensions-page.ts";
import { SetupProblem } from "./problems.ts";
import type { SetupWindow } from "./setup-window.ts";

const ADDRESS_MS = 5_000;
const LOOK_MS = 1_000;
const TIMES_SHOWN = 2;
const PAGE_TRIES = 3;
const FOLDER_DIALOG_MS = 10_000;
const CONNECTED_MS = 30_000;
const SWITCHED_ON_AGAIN_MS = 5_000;

/** Chrome, Edge and Brave ignore their extensions page on the command line and load a folder only from their own dialog. */
export class ExtensionLoader {
  readonly #desktop: Desktop;
  readonly #window: SetupWindow;
  readonly #browser: StableBrowser;
  readonly #folder: string;
  readonly #front: DesktopWindow | null;
  readonly #connected: () => Promise<OpenBrowser | null>;

  constructor(options: { desktop: Desktop; window: SetupWindow; browser: StableBrowser; folder: string; front: DesktopWindow | null; connected: () => Promise<OpenBrowser | null> }) {
    this.#desktop = options.desktop;
    this.#window = options.window;
    this.#browser = options.browser;
    this.#folder = options.folder;
    this.#front = options.front;
    this.#connected = options.connected;
  }

  async load({ alreadyLoaded }: { alreadyLoaded: boolean }): Promise<OpenBrowser> {
    const window = await this.#window.open(this.#desktop, this.#front);
    const page = extensionsPage(this.#browser.name, this.#desktop, window, (look) => this.#waitUntilDrawn(look, window));
    let connected: OpenBrowser | null;
    try {
      const loadUnpacked = await this.#loadUnpackedButton(page, window);
      if (!alreadyLoaded || !await waitFor(this.#connected, SWITCHED_ON_AGAIN_MS)) await this.#loadFolder(loadUnpacked);
      await this.#desktop.giveFrontBack(this.#front, window);
      connected = await waitFor(this.#connected, CONNECTED_MS);
      if (!connected) throw new SetupProblem("not-connected");
    } catch (error) {
      if (!await this.#window.isOpen(this.#desktop)) throw new SetupProblem("window-closed", { cause: error });
      throw error instanceof DesktopRefusal ? new SetupProblem("unknown-page", { cause: error }) : error;
    }
    await this.#window.close(this.#desktop).catch(ignoreRefusal);
    await this.#desktop.giveFrontBack(this.#front, window).catch(ignoreRefusal);
    return connected;
  }

  async #loadUnpackedButton(page: ExtensionsPage, window: string): Promise<DesktopElement> {
    for (let tries = 0; tries < PAGE_TRIES; tries++) {
      await this.#goToExtensionsPage(window);
      const developerMode = await page.developerMode();
      if (!developerMode) continue;
      if (developerMode.states.includes("disabled")) throw new SetupProblem("blocked-by-organization");
      if (!developerMode.states.includes("checked")) await this.#desktop.check(developerMode.ref_id!).catch(ignoreRefusal);
      const loadUnpacked = await page.loadUnpacked();
      if (loadUnpacked) return loadUnpacked;
    }
    throw new SetupProblem("unknown-page");
  }

  /**
   * A browser doesn't draw a page that other windows cover completely. The page then reads as it last looked, and
   * agent-desktop refuses a change that did happen, because it can't see it.
   * A look is refused too while the page is still changing.
   * With the keyboard in the address bar, a key the person presses meanwhile doesn't reach the page, and Enter opens
   * the address also when the browser put a page of its own in the window.
   */
  async #waitUntilDrawn(look: Look, window: string): Promise<DesktopElement | null> {
    const lookAgainIfRefused = () => look().catch(ignoreRefusal);
    for (let shown = 0; shown < TIMES_SHOWN; shown++) {
      const found = await waitFor(lookAgainIfRefused, LOOK_MS);
      if (found) return found;
      await this.#desktop.pressHeaded(window, "ctrl+l");
      await this.#desktop.giveFrontBack(this.#front, window);
    }
    return waitFor(lookAgainIfRefused, LOOK_MS);
  }

  async #goToExtensionsPage(window: string): Promise<void> {
    const address = await waitFor(() => this.#address(window).catch(ignoreRefusal), ADDRESS_MS);
    if (!address) throw new SetupProblem("unknown-page");
    await this.#desktop.setValue(address.ref_id!, this.#browser.extensionsPage);
    await this.#desktop.pressHeaded(window, "return");
    await this.#desktop.giveFrontBack(this.#front, window);
  }

  async #address(window: string): Promise<DesktopElement | null> {
    const fields = await this.#desktop.find(window, { role: "textfield" });
    return fields.find((field) => field.path.some((step) => step.startsWith("toolbar"))) ?? null;
  }

  async #loadFolder(loadUnpacked: DesktopElement): Promise<void> {
    if (loadUnpacked.states.includes("disabled")) throw new SetupProblem("blocked-by-organization");
    await this.#window.openDialog(this.#desktop, loadUnpacked);
    const opened = await waitFor(() => this.#dialogOpened(), FOLDER_DIALOG_MS);
    // Chrome and Brave then say on the page that a policy blocks installing.
    if (!opened) throw new SetupProblem("blocked-by-organization");
    const dialog = await waitFor(() => this.#window.folderDialog(this.#desktop), FOLDER_DIALOG_MS);
    if (!dialog) throw new SetupProblem(await this.#window.isOpen(this.#desktop, opened.id) ? "unknown-page" : "window-closed");
    await this.#desktop.giveFrontBack(this.#front, dialog.id);
    try {
      await this.#window.choose(this.#desktop, dialog, this.#folder);
    } catch (error) {
      if (!await this.#window.isOpen(this.#desktop, dialog.id)) throw new SetupProblem("window-closed", { cause: error });
      throw error;
    }
  }

  async #dialogOpened(): Promise<DesktopWindow | null> {
    const [opened] = await this.#window.openedByDialogButton(this.#desktop);
    if (opened) await this.#desktop.giveFrontBack(this.#front, opened.id);
    return opened ?? null;
  }
}
