import { existsSync } from "node:fs";

import { blockingPolicy, extensionState, installedBrowser, policiesOf, WINDOWS_BROWSERS, type BrowserName } from "./browsers.ts";
import { waitFor, type Desktop } from "./desktop.ts";
import { extensionId, ExtensionFolder, RELAY_NAME, type RelayProgram } from "./extension-folder.ts";
import { ExtensionLoader } from "./load-extension.ts";
import { SetupProblem } from "./problems.ts";
import { deleteRegistryKey, registryDefault, setRegistryDefault } from "./registry.ts";

const RECONNECT_MS = 20_000;

/** The program an open browser with the extension started. */
export interface RunningRelay {
  browser: string;
  end(): Promise<void>;
}

export interface ExtensionSetupOptions {
  /** A folder of its own in the person's data. */
  folder: string;
  /** The extension as the app ships it. */
  source: string;
  relay: RelayProgram;
  desktop: Desktop;
  /** The relays that run now, by the folder they write their addresses in. */
  relays(addresses: string): RunningRelay[];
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
  async start(): Promise<void> {
    if (!existsSync(this.#folder.path)) return;
    await this.#endRelays();
    this.#folder.write(this.#options.source, this.#options.relay);
  }

  /** Before the app quits. */
  async stop(): Promise<void> {
    this.#folder.close();
    await this.#endRelays();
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
      if (extensionState(name, id) === "switched-off-by-person") throw new SetupProblem("switched-off-by-person");
      await new ExtensionLoader({ desktop: this.#options.desktop, browser, folder: this.#folder.extension, connected: () => this.#isConnected(name) }).load(extensionState(name, id) === "off");
    } catch (error) {
      if (keyIsNew) await deleteRegistryKey(key);
      if (folderIsNew) this.#folder.remove();
      // The browser writes that some seconds late.
      throw extensionState(name, id) === "switched-off-by-person" ? new SetupProblem("switched-off-by-person", { cause: error }) : error;
    }
  }

  /** Within seconds the extension removes itself from every open browser: its relay is no longer registered. */
  async takeOut(): Promise<void> {
    for (const key of new Set(Object.values(WINDOWS_BROWSERS).map(({ hostsKey }) => `${hostsKey}\\${RELAY_NAME}`))) await deleteRegistryKey(key);
    await this.#endRelays();
    this.#folder.remove();
  }

  #isConnected(name: BrowserName): boolean {
    return this.#relays().some(({ browser }) => browser === name);
  }

  async #endRelays(): Promise<void> {
    await Promise.all(this.#relays().map((relay) => relay.end()));
  }

  #relays(): RunningRelay[] {
    return this.#options.relays(this.#folder.addresses);
  }
}
