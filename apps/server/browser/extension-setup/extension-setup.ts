import { blockingPolicy, extensionState, installedBrowser, policiesOf, WINDOWS_BROWSERS, type BrowserName } from "./browsers.ts";
import { waitFor, type Desktop } from "./desktop.ts";
import { extensionId, ExtensionFolder, RELAY_NAME, type RelayProgram } from "./extension-folder.ts";
import { ExtensionLoader } from "./load-extension.ts";
import { SetupProblem } from "./problems.ts";
import { deleteRegistryKey, registryDefault, setRegistryDefault } from "./registry.ts";

const RECONNECT_MS = 20_000;

export interface RunningRelay {
  browser: string;
  end(): Promise<void>;
}

export interface ExtensionSetupOptions {
  folder: string;
  source: string;
  relay: RelayProgram;
  desktop: Desktop;
  relays(addressesFolder: string): RunningRelay[];
}

export class ExtensionSetup {
  readonly #options: ExtensionSetupOptions;
  readonly #folder: ExtensionFolder;

  constructor(options: ExtensionSetupOptions) {
    this.#options = options;
    this.#folder = new ExtensionFolder(options.folder);
  }

  /** At the app's start. An extension an earlier version left in the browser reloads itself as this version's. */
  async start(): Promise<void> {
    if (!this.#folder.exists()) return;
    await this.#endRelays();
    this.#folder.write(this.#options.source, this.#options.relay);
  }

  /** Before the app quits. */
  async stop(): Promise<void> {
    this.#folder.close();
    await this.#endRelays();
  }

  /** Only after the person's yes: it works in their browser for some twenty seconds. Throws a `SetupProblem`. */
  async setUp(name: BrowserName): Promise<void> {
    const browser = await installedBrowser(name);
    if (!browser) throw new SetupProblem("not-installed");
    if (this.#isConnected(name)) return;
    const id = extensionId(this.#options.source);
    const policy = blockingPolicy(await policiesOf(name), id);
    if (policy) throw new SetupProblem("blocked-by-organization", { detail: policy });

    const key = `${browser.hostsKey}\\${RELAY_NAME}`;
    const folderIsNew = !this.#folder.exists();
    const keyIsNew = await registryDefault(key) === null;
    try {
      this.#folder.write(this.#options.source, this.#options.relay);
      await setRegistryDefault(key, this.#folder.hostManifest);
      if (extensionState(name, id) === "on" && await waitFor(() => this.#isConnected(name) || null, RECONNECT_MS)) return;
      if (extensionState(name, id) === "switched-off-by-person") throw new SetupProblem("switched-off-by-person");
      await new ExtensionLoader({ desktop: this.#options.desktop, browser, folder: this.#folder.extension, connected: () => this.#isConnected(name) }).load({ alreadyLoaded: extensionState(name, id) === "off" });
    } catch (error) {
      if (keyIsNew) await deleteRegistryKey(key);
      if (folderIsNew) this.#folder.remove();
      throw extensionState(name, id) === "switched-off-by-person" ? new SetupProblem("switched-off-by-person", { cause: error }) : error;
    }
  }

  /** An extension that finds its relay no longer registered removes itself, within ten seconds. */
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
