import { setTimeout as sleep } from "node:timers/promises";

import type { DesktopSession } from "../../computers/device-control/desktop-session.ts";
import { endRelay, openBrowsers, type OpenBrowser } from "../open-browser/address.ts";
import { blockingPolicy, extensionState, policiesOf, stableBrowser, type StableBrowser } from "./browsers.ts";
import { Desktop, waitFor } from "./desktop.ts";
import { extensionId, ExtensionFolder, RELAY_NAME, type RelayProgram } from "./extension-folder.ts";
import { ExtensionLoader } from "./load-extension.ts";
import { OTHER_DEFAULT_BROWSER, SetupProblem, toldToBot } from "./problems.ts";
import { deleteRegistryKey, registryDefault, setRegistryDefault } from "./registry.ts";
import { SetupWindow, startBrowser, windowsOf } from "./setup-window.ts";

const RECONNECT_MS = 20_000;
const CLOSE_WITHIN_MS = 20_000;
/** A Stop ends every agent-desktop on the computer, also a new one, until the stopped call is over. */
const CLOSE_AFTER_MS = [500, 2_000, 4_000];

/** The person's computer, as the bots control it. */
export interface PersonsDesktop {
  open(): DesktopSession;
  /** The program Windows opens links with. */
  defaultBrowser(): Promise<string | null>;
}

interface Undo {
  window?: () => Promise<void>;
  registration?: () => Promise<void>;
}

async function defaultBrowser(desktop: PersonsDesktop): Promise<StableBrowser | null> {
  const program = await desktop.defaultBrowser();
  return program ? stableBrowser(program) : null;
}

/** Tako's extension in the browser the person uses by default. */
export class ExtensionSetup {
  readonly addresses: string;
  readonly #source: string;
  readonly #relay: RelayProgram;
  readonly #folder: ExtensionFolder;
  #lastIsOver: Promise<void> = Promise.resolve();

  constructor({ folder, source, relay }: { folder: string; source: string; relay: RelayProgram }) {
    this.#folder = new ExtensionFolder(folder);
    this.addresses = this.#folder.addresses;
    this.#source = source;
    this.#relay = relay;
  }

  /** At the app's start. An extension an earlier version left in the browser reloads itself as this version's. */
  async start(): Promise<void> {
    if (!this.#folder.exists()) return;
    await this.#endRelays();
    this.#folder.write(this.#source, this.#relay);
  }

  /** Before the app quits. */
  async stop(): Promise<void> {
    this.#folder.close();
    await Promise.all([this.#endRelays(), this.#lastIsOver]);
  }

  async connected(desktop: PersonsDesktop): Promise<OpenBrowser | null> {
    const browser = await defaultBrowser(desktop);
    return browser && this.#connected(browser);
  }

  /**
   * Only after the person's yes: it opens their browser if it is closed, and works in it for some twenty seconds if the
   * extension is missing. An error's message is for the bot.
   * It ends as soon as the signal does. What it opened and registered is taken back right after that, as after a failure,
   * and the next one waits until then.
   */
  setUp(signal: AbortSignal, desktop: PersonsDesktop): Promise<OpenBrowser> {
    const undo: Undo = {};
    const done = this.#lastIsOver.then(() => this.#setUp(signal, desktop, undo));
    this.#lastIsOver = done.then(() => {}, async () => {
      try {
        await undo.window?.();
        await undo.registration?.();
      } catch (error) { console.warn(`[extension-setup] not everything was taken back: ${String(error)}`); }
    });
    const stopped = new Promise<never>((_resolve, reject) => { signal.addEventListener("abort", () => reject(signal.reason), { once: true }); });
    return Promise.race([done, stopped]);
  }

  async #setUp(signal: AbortSignal, desktop: PersonsDesktop, undo: Undo): Promise<OpenBrowser> {
    const browser = await defaultBrowser(desktop);
    if (!browser) throw new Error(OTHER_DEFAULT_BROWSER);
    const connected = this.#connected(browser);
    if (connected) return connected;
    try {
      return await this.#add(browser, signal, desktop, undo);
    } catch (error) {
      if (!(error instanceof SetupProblem)) throw error;
      const code = this.#state(browser) === "switched-off-by-person" ? "switched-off-by-person" : error.code;
      if (code === "unknown-page") delete undo.registration;
      throw new Error(toldToBot(code, browser, this.#folder.extension), { cause: error });
    }
  }

  async #add(browser: StableBrowser, signal: AbortSignal, desktop: PersonsDesktop, undo: Undo): Promise<OpenBrowser> {
    const state = this.#state(browser);
    if (state === "switched-off-by-person") throw new SetupProblem(state);
    const policy = blockingPolicy(await policiesOf(browser.name), extensionId(this.#source));
    if (policy) throw new SetupProblem("blocked-by-organization", { cause: policy });
    signal.throwIfAborted();
    await this.#register(browser, undo);

    const session = desktop.open();
    const control = new Desktop(session, signal);
    const window = new SetupWindow(browser.program);
    undo.window = () => closeWindow(window, desktop);
    try {
      const front = await control.front();
      if ((await windowsOf(control, browser.program)).length === 0) await startBrowser(control, browser.program, front);
      const connected = () => this.#connected(browser);
      const reconnected = state === "on" ? await waitFor(connected, RECONNECT_MS) : null;
      return reconnected ?? await new ExtensionLoader({ desktop: control, window, browser, folder: this.#folder.extension, front, connected }).load({ alreadyLoaded: state === "off" });
    } finally {
      await session.close();
    }
  }

  async #register(browser: StableBrowser, undo: Undo): Promise<void> {
    const key = `${browser.hostsKey}\\${RELAY_NAME}`;
    const folderIsNew = !this.#folder.exists();
    const keyIsNew = folderIsNew || await registryDefault(key) === null;
    undo.registration = async () => {
      if (!keyIsNew) return;
      // An extension that finds its relay no longer registered removes itself.
      await deleteRegistryKey(key);
      await this.#endRelays(browser.name);
      if (folderIsNew) this.#folder.remove();
    };
    this.#folder.write(this.#source, this.#relay);
    await setRegistryDefault(key, this.#folder.hostManifest);
  }

  #state({ name }: StableBrowser) {
    return extensionState(name, extensionId(this.#source));
  }

  #connected({ name }: StableBrowser): OpenBrowser | null {
    return openBrowsers(this.addresses).find(({ browser }) => browser === name) ?? null;
  }

  async #endRelays(of?: string): Promise<void> {
    await Promise.all(openBrowsers(this.addresses).filter(({ browser }) => !of || browser === of).map(endRelay));
  }
}

async function closeWindow(window: SetupWindow, desktop: PersonsDesktop): Promise<void> {
  let failure: unknown;
  for (const pause of CLOSE_AFTER_MS) {
    await sleep(pause);
    const session = desktop.open();
    try {
      return await window.close(new Desktop(session, AbortSignal.timeout(CLOSE_WITHIN_MS)));
    } catch (error) {
      failure = error;
    } finally {
      await session.close();
    }
  }
  throw failure;
}
