import type { ApiKeysStatus } from "../../../packages/shared/api-keys.ts";
import type { BusyFlag } from "../routes/config.ts";
import { changedInstanceIds, configFileProblem, configFromFile, engineLaunches, forgetKeysInFile, instanceConfigs, loadConfig, isSetByOperatorEnv, useSealedKeys, type AppConfig } from "../config.ts";
import { setKeysAway } from "../keys-away.ts";
import { createSharedKeys, itemsIn, type SharedKeysDeps } from "../home/keys.ts";
import { connectionId, isConnection, keyIn, keyPath, withKeys, type KeyItem } from "../key-items.ts";

const DESKTOP_KEYS = "tako:api-keys-to-seal";
const TRY_AGAIN_MS = 60_000;

export type ApiKeysSealed = { type: "tako:api-keys-sealed" };

export interface ApiKeysDeps extends Pick<SharedKeysDeps, "dataDir" | "sealingKey" | "self" | "vault"> {
  cfg: AppConfig;
  home(): { home: string | null; isHome: boolean; reachable: boolean; version: number | undefined };
  syncSoon(): void;
  devicesLookedFor(): Promise<void>;
  busy: BusyFlag;
  registry: { forgetSnapshots(): void };
  reloadProviders(before: Record<string, unknown>): Promise<void>;
  showConfig(): void;
  drainQueuedSends(): void;
  desktopMayDropItsKeys(): void;
}

export function createApiKeys(deps: ApiKeysDeps) {
  const { cfg } = deps;
  const launches = () => engineLaunches(instanceConfigs(cfg));
  const keys = createSharedKeys({ ...deps, changedOnHome: deps.syncSoon, changed: () => apply() });
  let fromDesktop: Record<string, string> = {};
  let notSealed: KeyItem[] = [];
  let inUse = new Set<string>(), sealed = false, used = "[]";

  function use(): boolean {
    const items = [...notSealed, ...keys.inUse()], all = [...items, ...keys.connectionsMissingTheirKey()], before = used;
    used = JSON.stringify(all.map(({ id, values }) => [id, values]));
    useSealedKeys(all);
    inUse = new Set(items.map(({ id }) => id));
    setKeysAway(missing());
    Object.assign(cfg, loadConfig());
    return used !== before;
  }

  let applying = Promise.resolve();
  function apply(): void {
    applying = applying.then(applyNow).catch((error: unknown) => console.warn(`api keys: could not use the changed ones: ${(error as Error).message}`));
  }
  async function applyNow(): Promise<void> {
    while (deps.busy.get()) await new Promise((resolve) => setTimeout(resolve, 50));
    deps.busy.set(true);
    let changed = false;
    try {
      const before = launches();
      changed = use();
      if (changed) deps.registry.forgetSnapshots();
      if (changedInstanceIds(before, launches()).length) await deps.reloadProviders(before);
    } finally {
      deps.busy.set(false);
    }
    show(changed);
    deps.drainQueuedSends();
  }

  let shown = "";
  function show(changed = false): void {
    const now = JSON.stringify([api.status(), keys.kept.list()]);
    if (!changed && now === shown) return;
    shown = now;
    deps.showConfig();
  }

  const inTheOpen = (): AppConfig => {
    const file = configFileProblem() ? {} : configFromFile();
    const kept = Object.entries(fromDesktop).filter(([path]) => !keyIn(file, path));
    return withKeys(file, kept.map(([path, value]) => ({ id: path, values: { [path]: value }, at: 0, from: "" })));
  };

  function seal(): void {
    try {
      keys.sealKeysFrom(inTheOpen());
      if (!configFileProblem()) forgetKeysInFile();
      if (Object.keys(fromDesktop).length) deps.desktopMayDropItsKeys();
      fromDesktop = {};
      notSealed = [];
      sealed = true;
      apply();
    } catch (error) {
      console.warn(`api keys: not sealed yet, so they stay where they were: ${(error as Error).message}`);
      setTimeout(seal, TRY_AGAIN_MS).unref();
      notSealed = itemsIn(inTheOpen(), {}, "");
      apply();
    }
  }

  const homeElsewhere = () => { const { home, isHome } = deps.home(); return home !== null && !isHome; };
  const missing = () => keys.idsOnlyHomeHolds().filter((id) => !inUse.has(id));
  const away = (): string[] => (deps.home().reachable ? missing() : keys.idsOnlyHomeHolds());

  let readVersion = "";
  async function readAgain(): Promise<void> {
    const { home, reachable, version } = deps.home(), now = `${home}:${version}`;
    if (home !== null && reachable && now !== readVersion) {
      await keys.refresh();
      readVersion = now;
    }
    show();
    if (!away().length) deps.drainQueuedSends();
  }

  const api = {
    doc: keys.doc,
    kept: keys.kept,
    saveKeysAndReturnRest: keys.saveKeysAndReturnRest,
    replaceConnections: keys.replaceConnections,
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

    async fetchMissing(): Promise<void> {
      if (!missing().length) return;
      await deps.devicesLookedFor();
      await keys.refresh().catch((error: unknown) => console.warn(`api keys: could not read Home's: ${(error as Error).message}`));
      await applying;
    },

    sealedKeysRead: () => sealed,

    engineNeedsKeyFromOfflineHome(instanceId: string): boolean {
      const onHome = away();
      if (onHome.includes(connectionId(instanceId))) return true;
      const gone = onHome.filter((id) => !isConnection(id)).map((id): KeyItem => ({ id, values: { [keyPath(id)]: "on-home" }, at: 0, from: "" })).filter((item) => !isSetByOperatorEnv(item));
      if (!gone.length) return false;
      const given = engineLaunches(instanceConfigs(withKeys(cfg, gone))), without = engineLaunches(instanceConfigs(withKeys(cfg, gone.map((item) => ({ ...item, values: { [keyPath(item.id)]: "" } })))));
      return changedInstanceIds(given, without).includes(instanceId);
    },

    status: (): ApiKeysStatus => ({ homeOffline: homeElsewhere() && !deps.home().reachable, onHome: away(), onlyHere: keys.ofThisDevice() }),
  };
  return api;
}

export type ApiKeys = ReturnType<typeof createApiKeys>;
