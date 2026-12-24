import { existsSync } from "node:fs";

import { blockingPolicy, extensionState, installedBrowser, policiesOf, WINDOWS_BROWSERS, type BrowserName } from "./browsers.ts";
import { waitFor, type Desktop } from "./desktop.ts";
import { extensionId, ExtensionFolder, RELAY_NAME, type RelayProgram } from "./extension-folder.ts";
import { ExtensionLoader } from "./load-extension.ts";
import { SetupProblem } from "./problems.ts";
import { deleteRegistryKey, registryDefault, setRegistryDefault } from "./registry.ts";

const RECONNECT_MS = 20_000;

export interface ConnectedBrowser {
  browser: string;
  /** The relay the browser started. */
  pid: number | null;
}

export interface ExtensionSetupOptions {
  /** A folder of its own in the person's data. */
  folder: string;
  /** The extension as the app ships it. */
  source: string;
  relay: RelayProgram;
  desktop: Desktop;
  /** The browsers whose extension reached its relay, by the folder the relays write their addresses in. */
  connected(addresses: string): ConnectedBrowser[];
}

/** The app's extension in the person's own browsers. The folder on disk is what remembers that it was set up. */
export class ExtensionSetup {
  readonly #options: ExtensionSetupOptions;
  readonly #folder: ExtensionFolder;

  constructor(options: ExtensionSetupOptions) {
    this.#options = options;
    this.#folder = new ExtensionFolder(options.folder);
  }

  /** At the app's start: this version's extension and relay in place of the last one's. The relay the browser starts next
   * has an older extension reload itself from the folder. */
  start(): void {
    if (!existsSync(this.#folder.path)) return;
    this.#endRelays();
    this.#folder.write(this.#options.source, this.#options.relay);
  }

  /** Before the app quits. */
  stop(): void {
    this.#folder.close();
    this.#endRelays();
  }

  /** After the person's yes. */
  async setUp(name: BrowserName): Promise<void> {
    const browser = await installedBrowser(name);
    if (!browser) throw new SetupProblem("not-installed");
    if (this.#isConnected(name)) return;
    const id = extensionId(this.#options.source);
    const policy = blockingPolicy(await policiesOf(name), id);
    if (policy) throw new SetupProblem("blocked-by-organization", { detail: policy });

    const key = `${browser.hostsKey}\\${RELAY_NAME}`;
    const folderIsNew = !existsSync(this.#folder.path);
    const keyIsNew = await registryDefault(key) === null;
    try {
      this.#folder.write(this.#options.source, this.#options.relay);
      await setRegistryDefault(key, this.#folder.hostManifest);
      if (extensionState(name, id) === "on" && await waitFor(() => this.#isConnected(name) || null, RECONNECT_MS)) return;
      const state = extensionState(name, id);
      if (state === "switched-off-by-person") throw new SetupProblem(state);
      await new ExtensionLoader({ desktop: this.#options.desktop, browser, folder: this.#folder.extension, connected: () => this.#isConnected(name) }).load(state === "off");
    } catch (error) {
      if (keyIsNew) await deleteRegistryKey(key);
      if (folderIsNew) this.#folder.remove();
      throw error;
    }
  }

  /** Within seconds the extension removes itself from every open browser: its relay is no longer registered. */
  async takeOut(): Promise<void> {
    for (const key of new Set(Object.values(WINDOWS_BROWSERS).map(({ hostsKey }) => `${hostsKey}\\${RELAY_NAME}`))) await deleteRegistryKey(key);
    this.#endRelays();
    this.#folder.remove();
  }

  #connected(): ConnectedBrowser[] {
    return this.#options.connected(this.#folder.addresses);
  }

  #isConnected(name: BrowserName): boolean {
    return this.#connected().some(({ browser }) => browser === name);
  }

  #endRelays(): void {
    for (const { pid } of this.#connected()) {
      try { if (pid !== null) process.kill(pid); } catch { /* it ended with its browser */ }
    }
  }
}
