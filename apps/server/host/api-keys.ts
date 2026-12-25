import type { ApiKeysStatus } from "../../../packages/shared/api-keys.ts";
import type { BusyFlag } from "../routes/config.ts";
import { changedInstanceIds, configFileProblem, configFromFile, engineLaunches, forgetKeysInFile, instanceConfigs, loadConfig, operatorGives, useSealedKeys, type AppConfig } from "../config.ts";
import { createSharedKeys, itemsIn, type SharedKeysDeps } from "../home/keys.ts";
import { keyIn, keyPath, withKeys, type KeyItem } from "../key-items.ts";

const DESKTOP_KEYS = "duskbot:api-keys-to-seal";
const TRY_AGAIN_MS = 60_000;

export type ApiKeysSealed = { type: "duskbot:api-keys-sealed" };

export interface ApiKeysDeps extends Pick<SharedKeysDeps, "dataDir" | "sealingKey" | "self" | "vault"> {
  cfg: AppConfig;
  home(): { home: string | null; isHome: boolean; reachable: boolean; version: number | undefined };
  syncSoon(): void;
  busy: BusyFlag;
  registry: { forgetSnapshots(): void };
  reloadProviders(before: Record<string, unknown>): Promise<void>;
  showConfig(): void;
  drainQueuedSends(): void;
  /** The desktop app may drop the keys it kept itself. */
  sealed(): void;
}

export function createApiKeys(deps: ApiKeysDeps) {
  const { cfg } = deps;
  const launches = () => engineLaunches(instanceConfigs(cfg));
  const keys = createSharedKeys({ ...deps, changedOnHome: deps.syncSoon, changed: () => apply() });
  let fromDesktop: Record<string, string> = {};
  let inUse = new Set<string>();

  function use(items: readonly KeyItem[] = keys.inUse()): void {
    useSealedKeys(items);
    inUse = new Set(items.map(({ id }) => id));
    Object.assign(cfg, loadConfig());
  }

  let applying = Promise.resolve();
  function apply(): void {
    applying = applying.then(applyNow).catch((error: unknown) => console.warn(`api keys: could not use the changed ones: ${(error as Error).message}`));
  }
  async function applyNow(): Promise<void> {
    while (deps.busy.get()) await new Promise((resolve) => setTimeout(resolve, 50));
    deps.busy.set(true);
    try {
      const before = launches();
      use();
      deps.registry.forgetSnapshots();
      if (changedInstanceIds(before, launches()).length) await deps.reloadProviders(before);
    } finally {
      deps.busy.set(false);
    }
    deps.showConfig();
    deps.drainQueuedSends();
  }

  const inTheOpen = (): AppConfig => {
    const file = configFileProblem() ? {} : configFromFile();
    const kept = Object.entries(fromDesktop).filter(([path]) => !keyIn(file, path));
    return withKeys(file, kept.map(([path, value]) => ({ id: path, values: { [path]: value }, at: 0, from: "" })));
  };

  function seal(): void {
    try {
      keys.takeOver(inTheOpen());
      if (!configFileProblem()) forgetKeysInFile();
      if (Object.keys(fromDesktop).length) deps.sealed();
      fromDesktop = {};
    } catch (error) {
      console.warn(`api keys: not sealed yet, so they stay where they were: ${(error as Error).message}`);
      setTimeout(seal, TRY_AGAIN_MS).unref();
      useSealedKeys(itemsIn(inTheOpen(), {}, ""));
      apply();
    }
  }

  const homeElsewhere = () => { const { home, isHome } = deps.home(); return home !== null && !isHome; };
  const away = (): string[] => {
    const { reachable } = deps.home();
    return keys.onlyFromHome().filter((id) => !reachable || !inUse.has(id));
  };

  let readVersion = "", shownStatus = "";
  async function readAgain(): Promise<void> {
    const { home, reachable, version } = deps.home(), now = `${home}:${version}`;
    if (home !== null && reachable && now !== readVersion) {
      await keys.refresh();
      readVersion = now;
    }
    const status = JSON.stringify(api.status());
    if (status === shownStatus) return;
    shownStatus = status;
    deps.showConfig();
    if (!away().length) deps.drainQueuedSends();
  }

  const api = {
    doc: keys.doc,
    kept: keys.kept,
    save: keys.save,
    use,

    start(): void {
      if (deps.sealingKey.onReady) deps.sealingKey.onReady(seal);
      else seal();
    },

    receive(raw: unknown): boolean {
      const message = ((raw as { data?: unknown } | null)?.data ?? raw) as { type?: unknown; keys?: Record<string, string> } | null;
      if (message?.type !== DESKTOP_KEYS) return false;
      fromDesktop = message.keys ?? {};
      return true;
    },

    synced(): void {
      void readAgain().catch((error: unknown) => console.warn(`api keys: could not read Home's: ${(error as Error).message}`));
    },

    /** This engine runs on a key only Home can give out, and Home can't be reached. */
    engineWaits(instanceId: string): boolean {
      const gone = away().map((id): KeyItem => ({ id, values: { [keyPath(id)]: "on-home" }, at: 0, from: "" })).filter((item) => !operatorGives(item));
      if (!gone.length) return false;
      const given = engineLaunches(instanceConfigs(withKeys(cfg, gone))), without = engineLaunches(instanceConfigs(withKeys(cfg, gone.map((item) => ({ ...item, values: { [keyPath(item.id)]: "" } })))));
      return changedInstanceIds(given, without).includes(instanceId);
    },

    status: (): ApiKeysStatus => ({ homeOffline: homeElsewhere() && !deps.home().reachable, onHome: away(), onlyHere: keys.ofThisDevice() }),
  };
  return api;
}

export type ApiKeys = ReturnType<typeof createApiKeys>;
