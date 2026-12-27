import { findCliCandidates } from "../env-path.ts";
import { installNpmEngine, npmAvailable, serverInstallFor, standaloneLookupPath } from "../engine-install.ts";
import { installStandaloneEngine, isAppStandaloneCopy, type StandaloneInstalled } from "../engine-standalone.ts";
import type { ProgressSink } from "../install-progress.ts";
import { installScriptEngine, scriptInstallerOf, type ScriptInstaller } from "../engine-script-install.ts";
import { withScratchFolders } from "../scratch-folders.ts";
import { withLocalContext } from "../drivers/local-inject.ts";
import { stepsGoUnasked } from "./steps-unasked.ts";
import { engineStatusFile, snapshotFrom } from "./engine-status-file.ts";
import { withUnaskedStops } from "./unasked-stop.ts";
import { withWslNotice } from "./wsl-launch.ts";
import type { ModelCatalogStore } from "../model-catalog/catalog.ts";
import { nameEngineModels } from "../model-catalog/engine-models.ts";
import { onBatteryPower } from "../power-source.ts";
import { CLI_ENGINE_LIST_REFRESH_MS, ENGINE_LIST_REFRESH_MS, refreshStaleModelLists, type ReadsWithoutFreshList } from "../startup-model-catalog.ts";
import { clientInstall } from "../contracts.ts";
import { DEFAULT_FLEET } from "../instance-fleets.ts";
import { checkingModel } from "../permissions/checking-model.ts";
import type {
  AnyProviderDriver,
  EngineAccess,
  InstanceConfigMap,
  InstanceId,
  ProviderAuthenticationStart,
  ProviderAuthenticationStatus,
  ProviderInstance,
  ProviderSnapshot,
  StandaloneRelease,
} from "../contracts.ts";

const NONE_REFUSED: ReadonlySet<string> = new Set();

export interface ShadowInstance {
  instanceId: InstanceId;
  driverKind: string;
  displayName: string | undefined;
  cli: string | undefined;
  shadow: true;
  reason: string;
  unknownDriver?: true;
}

export type RegistryEntry =
  | { instanceId: InstanceId; live: ProviderInstance; shadow?: undefined }
  | { instanceId: InstanceId; live?: undefined; shadow: ShadowInstance };

function withServerInstall(install: AnyProviderDriver["install"], npmPresent: boolean, appCopy = false): AnyProviderDriver["install"] {
  if (!install) return undefined;
  const server = serverInstallFor(install, npmPresent);
  const platform = process.platform === "darwin" || process.platform === "linux" || process.platform === "win32" ? process.platform : undefined;
  return { ...clientInstall(install), platform, ...(server ? { server } : {}), ...(appCopy ? { signInCommand: undefined, appCopy: true } : {}) };
}

type InstallStandalone = (release: StandaloneRelease, options: { baseDir?: string; onProgress?: ProgressSink }) => Promise<StandaloneInstalled>;
type InstallScript = (installer: ScriptInstaller, options: { cli?: string }) => Promise<void>;

export type InstallResult = true | { useCli: string };

function cliDefaultOf(driver: AnyProviderDriver | undefined): string | undefined {
  if (!driver) return undefined;
  try {
    const cfg = driver.defaultConfig() as { cli?: unknown };
    return typeof cfg?.cli === "string" ? cfg.cli : undefined;
  } catch {
    return undefined;
  }
}

function cliOfRaw(raw: unknown): string | undefined {
  const cli = (raw as { cli?: unknown } | undefined)?.cli;
  return typeof cli === "string" && cli ? cli : undefined;
}

export const SNAPSHOT_DEADLINE_MS = 60_000;
export const SNAPSHOT_REUSE_MS = 3_000;
export const ENGINE_LIST_REUSE_MS = 60_000;
export const MODEL_LISTS_FRESHEN_MS = 5 * 60_000;
const SNAPSHOT_DEADLINE_REASON = "This engine did not report its status within a minute. Check again in a moment.";

function withinDeadline(read: () => Promise<ProviderSnapshot>): Promise<ProviderSnapshot> {
  let deadline: NodeJS.Timeout | undefined;
  return Promise.race([
    read(),
    new Promise<never>((_resolve, reject) => {
      deadline = setTimeout(() => reject(new Error(SNAPSHOT_DEADLINE_REASON)), SNAPSHOT_DEADLINE_MS);
      deadline.unref?.();
    }),
  ]).finally(() => clearTimeout(deadline));
}

export const START_READ_STEP_MS = 5_000;

function settledOrAfter(read: Promise<void>, ms: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  return Promise.race([read, new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms);
    timer.unref?.();
  })]).finally(() => clearTimeout(timer));
}

export function enginesByUse(selections: ReadonlyArray<{ instanceId: InstanceId } | undefined>): InstanceId[] {
  const uses = new Map<InstanceId, number>();
  for (const selection of selections) if (selection?.instanceId) uses.set(selection.instanceId, (uses.get(selection.instanceId) ?? 0) + 1);
  return [...uses].sort((a, b) => b[1] - a[1]).map(([instanceId]) => instanceId);
}

type SharedRead = { generation: number; settledAt?: number; read: Promise<ProviderSnapshot> };

export class ProviderRegistry {
  private byId = new Map<InstanceId, RegistryEntry>();
  private cliByInstance = new Map<InstanceId, string>();
  private lastSnapshots = new Map<InstanceId, ProviderSnapshot>();
  private lastGenerations = new Map<InstanceId, number>();
  private seeds = new Map<InstanceId, ProviderSnapshot>();
  private seedObjects = new WeakSet<ProviderSnapshot>();
  private unread: Set<InstanceId> | null = null;
  private startupProgress: (() => void) | null = null;
  private snapshotListeners: Array<(instanceId: InstanceId, snapshot: ProviderSnapshot) => void> = [];
  private snapshotGenerations = new Map<InstanceId, number>();
  private readsOf = new WeakMap<ProviderInstance, { snapshot: ProviderSnapshot; at: number; generation: number }>();
  private driversByKind: Map<string, AnyProviderDriver>;
  private readonly enginesBaseDir: string | undefined;
  private readonly npmPresent: () => boolean;
  private readonly status: ReturnType<typeof engineStatusFile> | null;
  private readonly installStandalone: InstallStandalone;
  private readonly installScript: InstallScript;
  private readonly modelCatalog: Pick<ModelCatalogStore, "get" | "refresh"> | null;
  private readonly modelsChanged: (() => void) | undefined;
  private freshening: Promise<boolean> | null = null;
  private lastFreshen = -Infinity;
  private freshenTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    drivers: readonly AnyProviderDriver[],
    options: {
      enginesBaseDir?: string; npmAvailable?: () => boolean; statusFile?: string; installStandalone?: InstallStandalone; installScript?: InstallScript;
      modelCatalog?: Pick<ModelCatalogStore, "get" | "refresh">;
      freshenInBackground?: boolean;
      onModelsChanged?: () => void;
      /** True while this machine runs on battery: background reads then leave out lists that start an engine's CLI. */
      onBattery?: () => boolean | Promise<boolean>;
    } = {},
  ) {
    this.enginesBaseDir = options.enginesBaseDir;
    this.npmPresent = options.npmAvailable ?? npmAvailable;
    this.status = options.statusFile ? engineStatusFile(options.statusFile) : null;
    this.installStandalone = options.installStandalone ?? installStandaloneEngine;
    this.installScript = options.installScript ?? installScriptEngine;
    this.driversByKind = new Map(drivers.map((d) => [d.driverKind, d]));
    this.modelCatalog = options.modelCatalog ?? null;
    this.modelsChanged = options.onModelsChanged;
    if (options.freshenInBackground) this.freshenInBackground(options.onBattery ?? onBatteryPower);
  }

  private freshenInBackground(onBattery: () => boolean | Promise<boolean>): void {
    void this.modelCatalog?.refresh();
    const readsWithoutFreshList: ReadsWithoutFreshList = new WeakMap();
    const freshen = async () => this.freshenModelLists({ skipCli: await onBattery(), readsWithoutFreshList });
    const schedule = () => {
      this.freshenTimer = setTimeout(() => {
        void freshen().catch(() => {}).finally(() => { if (this.freshenTimer) schedule(); });
      }, MODEL_LISTS_FRESHEN_MS);
      this.freshenTimer.unref?.();
    };
    schedule();
  }

  freshenModelLists(options: { catalogMaxAgeMs?: number; httpMaxAgeMs?: number; cliMaxAgeMs?: number; minGapMs?: number; skipCli?: boolean; readsWithoutFreshList?: ReadsWithoutFreshList } = {}): Promise<boolean> {
    if (this.freshening) return this.freshening;
    const now = Date.now();
    if (now - this.lastFreshen < (options.minGapMs ?? 0)) return Promise.resolve(false);
    this.lastFreshen = now;
    const httpMaxAgeMs = options.httpMaxAgeMs ?? ENGINE_LIST_REFRESH_MS;
    const cliMaxAgeMs = options.cliMaxAgeMs ?? CLI_ENGINE_LIST_REFRESH_MS;
    this.freshening = (async () => {
      const before = this.modelSignature();
      await this.modelCatalog?.refresh({ maxAgeMs: options.catalogMaxAgeMs }).catch(() => undefined);
      await refreshStaleModelLists(this.instances(), Date.now(), (instance) => this.cliTarget(instance.instanceId)?.cli
        ? options.skipCli ? null : cliMaxAgeMs
        : httpMaxAgeMs, options.readsWithoutFreshList);
      const changed = this.modelSignature() !== before;
      if (changed) {
        this.forgetSnapshots();
        try { this.modelsChanged?.(); } catch {}
      }
      return changed;
    })().finally(() => { this.freshening = null; });
    return this.freshening;
  }

  private modelSignature(): string {
    return JSON.stringify(this.instances().map((instance) => {
      try {
        const models = instance.models;
        return [instance.instanceId, models.default, models.options.map((option) => [option.id, option.label])];
      } catch {
        return [instance.instanceId];
      }
    }));
  }

  private nameModels(instance: ProviderInstance): void {
    const catalog = this.modelCatalog;
    const key = instance.modelCatalogKey;
    if (!catalog || !key) return;
    const own = Object.getOwnPropertyDescriptor(instance, "models");
    const read = own?.get ? own.get.bind(instance) : () => own?.value as ProviderInstance["models"];
    let held: { list: ProviderInstance["models"]; provider: unknown; named: ProviderInstance["models"] } | undefined;
    Object.defineProperty(instance, "models", { configurable: true, enumerable: true, get: () => {
      const list = read();
      const provider = catalog.get().providers[key];
      if (!held || held.list !== list || held.provider !== provider) held = { list, provider, named: nameEngineModels(list, provider, instance.modelCatalogAdditions === true) };
      return held.named;
    } });
  }

  async load(configs: InstanceConfigMap, decorate?: (instance: ProviderInstance) => ProviderInstance) {
    const slots = [...this.byId.keys()];
    const loaded = await Promise.all(
      Object.entries(configs).map(async ([instanceId, entry]) => {
        const ready = await this.createEntry(instanceId, entry, decorate);
        this.byId.set(instanceId, ready);
        return ready;
      }),
    );
    const placed = new Set(loaded.filter((entry) => this.byId.get(entry.instanceId) === entry).map((entry) => entry.instanceId));
    const entries = new Map(this.byId);
    this.byId.clear();
    for (const id of [...slots, ...[...entries.keys()].filter((id) => !placed.has(id)), ...placed]) {
      const entry = entries.get(id);
      if (entry && !this.byId.has(id)) this.byId.set(id, entry);
    }
  }

  private async createEntry(
    instanceId: InstanceId,
    entry: InstanceConfigMap[string],
    decorate?: (instance: ProviderInstance) => ProviderInstance,
  ): Promise<RegistryEntry> {
    await this.dispose(instanceId);
    const driver = this.driversByKind.get(entry.driver);
    if (!driver) {
      const builtIn = DEFAULT_FLEET[instanceId];
      return {
        instanceId,
        shadow: {
          instanceId,
          driverKind: entry.driver,
          displayName: entry.displayName ?? builtIn?.displayName ?? this.driversByKind.get(builtIn?.driver ?? "")?.metadata.displayName ?? instanceId,
          cli: cliOfRaw(entry.config),
          shadow: true,
          reason: `unknown driver "${entry.driver}": kept as configured, unavailable here`,
          unknownDriver: true,
        },
      };
    }
    try {
      const config = entry.config === undefined ? driver.defaultConfig() : driver.decodeConfig(entry.config);
      const rawCli = cliOfRaw(entry.config);
      if (rawCli) this.cliByInstance.set(instanceId, rawCli);
      const live = withLocalContext(withUnaskedStops(withScratchFolders(await driver.create({
        instanceId,
        displayName: entry.displayName ?? driver.metadata.displayName,
        environment: entry.environment ?? {},
        enabled: entry.enabled ?? true,
        config,
      }))));
      this.shareSnapshot(live);
      this.nameModels(live);
      return { instanceId, live: decorate ? decorate(live) : live };
    } catch (e) {
      return {
        instanceId,
        shadow: {
          instanceId,
          driverKind: entry.driver,
          displayName: entry.displayName ?? driver.metadata.displayName,
          cli: cliOfRaw(entry.config),
          shadow: true,
          reason: e instanceof Error ? e.message : String(e),
        },
      };
    }
  }

  private shareSnapshot(instance: ProviderInstance): void {
    const read = instance.snapshot.bind(instance);
    let held: SharedRead | undefined;
    instance.snapshot = () => {
      if (held && held.generation === this.generationOf(instance.instanceId)
        && (held.settledAt === undefined || Date.now() - held.settledAt < SNAPSHOT_REUSE_MS)) return held.read;
      const current: SharedRead = { generation: this.generationOf(instance.instanceId), read: withinDeadline(read) };
      held = current;
      current.read.then(() => { current.settledAt = Date.now(); }, () => { if (held === current) held = undefined; });
      return current.read;
    };
  }

  private generationOf(instanceId: InstanceId): number {
    return this.snapshotGenerations.get(instanceId) ?? 0;
  }

  forgetSnapshots(): void {
    for (const id of this.byId.keys()) this.forgetSnapshot(id);
  }

  forgetSnapshotsOfSameDriver(instanceId: InstanceId): void {
    const driverKind = this.cliTarget(instanceId)?.driverKind;
    for (const id of this.byId.keys()) if (this.cliTarget(id)?.driverKind === driverKind) this.forgetSnapshot(id);
  }

  private forgetSnapshot(instanceId: InstanceId): void {
    this.snapshotGenerations.set(instanceId, this.generationOf(instanceId) + 1);
    this.seeds.delete(instanceId);
  }

  async readAtStart(first: readonly InstanceId[] = [], afterFirst: () => void = () => {}, progress: () => void = () => {}) {
    const live = this.instances().map((instance) => instance.instanceId);
    for (const [instanceId, snapshot] of this.status?.read((id) => this.byId.get(id)?.live ? this.cliTarget(id) : null) ?? []) {
      this.seeds.set(instanceId, snapshot);
      this.seedObjects.add(snapshot);
    }
    const seeded = new Map(this.seeds);
    this.unread = new Set(live);
    this.startupProgress = progress;
    try {
      const withCli = new Set(live.filter((id) => this.cliTarget(id)?.cli));
      const withoutCli = this.engineRead(...live.filter((id) => !withCli.has(id)));
      for (const instanceId of new Set([...first.filter((id) => withCli.has(id)), ...withCli])) {
        const read = this.engineRead(instanceId);
        if (read) await settledOrAfter(read, START_READ_STEP_MS);
        afterFirst();
      }
      afterFirst();
      await Promise.all([withoutCli, this.engineRead(...live)]);
      const gone = [...seeded].filter(([id, seed]) => seed.state === "available" && this.lastSnapshots.get(id)?.state === "unavailable");
      if (gone.length) {
        this.forgetSnapshots();
        for (const [id] of gone) this.unread?.add(id);
        await this.engineRead(...gone.map(([id]) => id));
      }
    } finally {
      afterFirst();
      this.unread = null;
      this.seeds.clear();
      this.startupProgress = null;
    }
    const changed = live.some((id) => JSON.stringify(snapshotFrom(this.lastSnapshots.get(id))) !== JSON.stringify(seeded.get(id) ?? null));
    return { engines: await this.describeWith(async (instance) => this.lastSnapshots.get(instance.instanceId) ?? this.read(instance)), changed };
  }

  engineRead(...instanceIds: Array<InstanceId | undefined>): Promise<void> | null {
    const reads = [...new Set(instanceIds)].flatMap((instanceId) => {
      const instance = instanceId ? this.get(instanceId) : null;
      return instance && this.unread?.has(instance.instanceId) ? [this.read(instance)] : [];
    });
    return reads.length ? Promise.all(reads).then(() => undefined) : null;
  }

  readEngine(instanceId: InstanceId, fresh: boolean): Promise<ProviderSnapshot | null> {
    const instance = this.get(instanceId);
    if (!instance) return Promise.resolve(null);
    const shared = this.engineRead(instanceId);
    if (shared) return shared.then(() => this.lastSnapshots.get(instanceId) ?? null);
    const last = this.lastSnapshots.get(instanceId);
    return !fresh && last ? Promise.resolve(last) : this.read(instance);
  }

  describeFrom(statuses: ReadonlyMap<InstanceId, ProviderSnapshot>) {
    return this.describeWith(async (instance) => statuses.get(instance.instanceId) ?? { state: "unavailable", reason: "Checking engine status" });
  }

  provisional(described?: ReadonlyArray<{ snapshot: ProviderSnapshot }>): boolean {
    return this.unread !== null || Boolean(described?.some((instance) => this.seedObjects.has(instance.snapshot)));
  }

  /** Hears every engine status read on the live instance, after it is kept. */
  onSnapshot(listener: (instanceId: InstanceId, snapshot: ProviderSnapshot) => void): void {
    this.snapshotListeners.push(listener);
  }

  knownSnapshot(instanceId: InstanceId): ProviderSnapshot | undefined {
    return this.lastSnapshot(instanceId) ?? (this.byId.get(instanceId)?.live ? this.seeds.get(instanceId) : undefined);
  }

  get(instanceId: InstanceId): ProviderInstance | null {
    return this.byId.get(instanceId)?.live ?? null;
  }

  lastSnapshot(instanceId: InstanceId): ProviderSnapshot | undefined {
    return this.byId.get(instanceId)?.live ? this.lastSnapshots.get(instanceId) : undefined;
  }

  access(instanceId: InstanceId): EngineAccess | undefined {
    const entry = this.byId.get(instanceId);
    return entry ? this.driversByKind.get(entry.shadow?.driverKind ?? entry.live!.driverKind)?.metadata.access ?? "subscription" : undefined;
  }

  /** From the registry's config, never an HTTP body. */
  cliTarget(instanceId: InstanceId): { driverKind: string; cli: string | null } | null {
    const entry = this.byId.get(instanceId);
    if (!entry) return null;
    const driverKind = entry.shadow?.driverKind ?? entry.live!.driverKind;
    const driver = this.driversByKind.get(driverKind);
    return {
      driverKind,
      cli: this.cliByInstance.get(instanceId) ?? entry.shadow?.cli ?? cliDefaultOf(driver) ?? null,
    };
  }

  entries(): RegistryEntry[] {
    return [...this.byId.values()];
  }

  instances(): ProviderInstance[] {
    return [...this.byId.values()].flatMap((e) => (e.live ? [e.live] : []));
  }

  async refreshModels(instanceId: InstanceId): Promise<boolean> {
    const instance = this.get(instanceId);
    if (!instance) return false;
    try {
      await instance.refreshModels?.();
    } finally {
      this.forgetSnapshotsOfSameDriver(instanceId);
    }
    return true;
  }

  async installRuntime(instanceId: InstanceId, onProgress?: ProgressSink): Promise<InstallResult | false> {
    const entry = this.byId.get(instanceId);
    if (!entry) return false;
    try {
      if (entry.live?.installRuntime) {
        await entry.live.installRuntime(onProgress);
        return true;
      }
      const driver = this.driversByKind.get(entry.shadow?.driverKind ?? entry.live!.driverKind);
      const server = serverInstallFor(driver?.install, this.npmPresent());
      if (server?.standalone && driver?.install?.standalone) {
        const installed = await this.installStandalone(driver.install.standalone, { baseDir: this.enginesBaseDir, onProgress });
        return (await this.appCopyAdvice(instanceId, driver, installed)) ?? true;
      }
      if (server?.package) {
        await installNpmEngine(server.package, { baseDir: this.enginesBaseDir, cli: cliDefaultOf(driver), onProgress });
        return true;
      }
      const script = server?.script ? scriptInstallerOf(driver?.install) : null;
      if (!script) return false;
      await this.installScript(script, { cli: cliDefaultOf(driver) });
      return true;
    } finally {
      this.forgetSnapshotsOfSameDriver(instanceId);
    }
  }

  async startAuthentication(instanceId: InstanceId): Promise<ProviderAuthenticationStart | null> {
    const instance = this.get(instanceId);
    return instance?.startAuthentication ? instance.startAuthentication() : null;
  }

  async getAuthentication(instanceId: InstanceId, flowId: string): Promise<ProviderAuthenticationStatus | null> {
    const instance = this.get(instanceId);
    return instance?.getAuthentication ? instance.getAuthentication(flowId) : null;
  }

  async completeAuthentication(instanceId: InstanceId, flowId: string, callbackUrl: string): Promise<boolean> {
    const instance = this.get(instanceId);
    if (!instance?.completeAuthentication) return false;
    await instance.completeAuthentication(flowId, callbackUrl);
    return true;
  }

  async cancelAuthentication(instanceId: InstanceId): Promise<boolean> {
    const instance = this.get(instanceId);
    if (!instance?.cancelAuthentication) return false;
    await instance.cancelAuthentication();
    return true;
  }

  private async appCopyAdvice(instanceId: InstanceId, driver: AnyProviderDriver, installed: StandaloneInstalled): Promise<{ useCli: string } | null> {
    const live = this.get(instanceId);
    const cli = cliDefaultOf(driver);
    const configured = this.cliByInstance.get(instanceId);
    if (configured !== undefined && configured !== cli) return null;
    if (!live || !cli || !installed.executablePath || this.appStandaloneCopy(driver, cli)) return null;
    this.forgetSnapshotsOfSameDriver(instanceId);
    let state: ProviderSnapshot["state"];
    try {
      state = (await live.snapshot()).state;
    } catch {
      state = "unavailable";
    }
    return state === "available" ? null : { useCli: installed.executablePath };
  }

  private appStandaloneCopy(driver: AnyProviderDriver | undefined, cli: string | undefined): boolean {
    if (cli === undefined || !driver?.install?.standalone) return false;
    return isAppStandaloneCopy(cli, this.enginesBaseDir, standaloneLookupPath(this.enginesBaseDir));
  }

  async describe(options: { known?: boolean; reuse?: { ms: number; changed(): void } } = {}) {
    const asked = new Map(this.snapshotGenerations);
    const listed = await this.describeWith((instance) => {
      if (options.known && this.unread?.has(instance.instanceId)) {
        const seed = this.seeds.get(instance.instanceId);
        if (seed) return Promise.resolve(seed);
        const checking: ProviderSnapshot = { state: "unavailable", reason: "Checking engine status" };
        this.seedObjects.add(checking);
        return Promise.resolve(checking);
      }
      const last = options.reuse && this.readsOf.get(instance);
      if (!options.reuse || !last || last.generation !== this.generationOf(instance.instanceId)) return this.read(instance);
      if (Date.now() - last.at >= options.reuse.ms) {
        const { changed } = options.reuse;
        void this.read(instance).then((snapshot) => { if (JSON.stringify(snapshot) !== JSON.stringify(last.snapshot)) changed(); });
      }
      return Promise.resolve(last.snapshot);
    });
    return this.withStatusesReadSince(asked, listed);
  }

  private withStatusesReadSince<Listed extends { instanceId: InstanceId; snapshot: ProviderSnapshot; cli?: string }>(asked: ReadonlyMap<InstanceId, number>, listed: Listed[]): Listed[] {
    return listed.map((engine) => {
      const forgotten = this.generationOf(engine.instanceId) !== (asked.get(engine.instanceId) ?? 0);
      const newer = forgotten ? this.lastSnapshot(engine.instanceId) : undefined;
      return newer ? { ...engine, snapshot: withWslNotice(newer, engine.cli) } : engine;
    });
  }

  private async read(instance: ProviderInstance): Promise<ProviderSnapshot> {
    let snapshot: ProviderSnapshot;
    const generation = this.generationOf(instance.instanceId);
    try {
      snapshot = await instance.snapshot();
      this.readsOf.set(instance, { snapshot, at: Date.now(), generation });
    } catch (e) {
      snapshot = { state: "unavailable", reason: e instanceof Error ? e.message : String(e) };
    }
    if (this.byId.get(instance.instanceId)?.live === instance) {
      if (generation >= (this.lastGenerations.get(instance.instanceId) ?? -1)) {
        this.lastSnapshots.set(instance.instanceId, snapshot);
        this.lastGenerations.set(instance.instanceId, generation);
        for (const listener of this.snapshotListeners) try { listener(instance.instanceId, snapshot); } catch {}
        this.saveStatus();
      }
      if (this.unread?.delete(instance.instanceId)) this.startupProgress?.();
    }
    return snapshot;
  }

  private saveStatus(): void {
    this.status?.save(this.instances().flatMap(({ instanceId, driverKind }) => {
      const snapshot = this.lastSnapshots.get(instanceId) ?? this.seeds.get(instanceId);
      return snapshot ? [{ instanceId, driverKind, cli: this.cliTarget(instanceId)?.cli ?? null, snapshot }] : [];
    }));
  }

  private async describeWith(statusOf: (instance: ProviderInstance) => Promise<ProviderSnapshot>) {
    const candidatesByName = new Map<string, string[]>();
    const candidatesFor = (driver: AnyProviderDriver | undefined): string[] => {
      const name = cliDefaultOf(driver);
      if (!name) return [];
      const cached = candidatesByName.get(name);
      if (cached) return cached;
      const found = findCliCandidates(name);
      candidatesByName.set(name, found);
      return found;
    };
    const npmPresent = this.npmPresent();
    return Promise.all(
      this.entries().map(async (entry) => {
        const driver = this.driversByKind.get(entry.shadow?.driverKind ?? entry.live!.driverKind);
        if (entry.shadow) {
          return {
            instanceId: entry.instanceId,
            driverKind: entry.shadow.driverKind,
            displayName: entry.shadow.displayName ?? entry.shadow.driverKind,
            snapshot: { state: "unavailable", reason: entry.shadow.reason } satisfies ProviderSnapshot,
            models: { default: "", options: [] },
            capabilities: { computerMcp: false, agentsMcp: false, localComputerMcp: false },
            access: driver?.metadata.access ?? "subscription",
            install: withServerInstall(driver?.install, npmPresent),
            cli: entry.shadow.cli,
            cliDefault: cliDefaultOf(driver),
            cliCandidates: candidatesFor(driver),
            ...(entry.shadow.unknownDriver ? { unknownDriver: true as const } : {}),
          };
        }
        const inst = entry.live;
        const cli = this.cliByInstance.get(inst.instanceId);
        const snapshot = withWslNotice(await statusOf(inst), cli);
        return {
          instanceId: inst.instanceId,
          driverKind: inst.driverKind,
          displayName: inst.displayName ?? inst.driverKind,
          snapshot,
          models: inst.models,
          ...(inst.reviewPermission && inst.models.default ? { quickCheckModel: checkingModel(inst.models, inst.models.default, NONE_REFUSED) } : {}),
          ...(inst.modelsUnconfirmed ? { modelsUnconfirmed: true } : {}),
          ...(inst.modelsProblem ? { modelsProblem: inst.modelsProblem } : {}),
          capabilities: {
            computerMcp: inst.adapter.capabilities.computerMcp === true,
            agentsMcp: inst.adapter.capabilities.agentsMcp === true,
            appsMcp: inst.adapter.capabilities.appsMcp === true,
            emailMcp: inst.adapter.capabilities.emailMcp === true,
            browserMcp: inst.adapter.capabilities.browserMcp === true,
            images: inst.adapter.capabilities.images === true,
            effortLevels: inst.adapter.capabilities.effortLevels,
            effortByModel: inst.adapter.capabilities.effortByModel === true,
            modelVariants: inst.adapter.capabilities.modelVariants === true,
            queueing: inst.adapter.capabilities.queueing === true,
            localComputerMcp: inst.adapter.capabilities.localComputerMcp === true,
            cancelActiveTool: inst.adapter.capabilities.cancelActiveTool === true,
            backgroundText: inst.generateText !== undefined || inst.generateMemoryText !== undefined,
            permissionCheck: inst.reviewPermission !== undefined,
            runsStepsWithoutAsking: stepsGoUnasked(inst.driverKind, snapshot.state === "available" ? snapshot.version : undefined),
          },
          access: driver?.metadata.access ?? "subscription",
          install: withServerInstall(driver?.install, npmPresent, this.appStandaloneCopy(driver, cli ?? cliDefaultOf(driver))),
          authentication: inst.startAuthentication
            ? {
                method: inst.authenticationMethod ?? (inst.getAuthentication
                  ? "device-code" as const // a code to enter at the provider's page (Codex)
                  : "browser" as const), // a link and a callback URL (managed engines)
                signOut: inst.signOut !== undefined,
              }
            : undefined,
          cli,
          cliDefault: cliDefaultOf(driver),
          cliCandidates: candidatesFor(driver),
        };
      }),
    );
  }

  async disposeAll() {
    clearTimeout(this.freshenTimer);
    this.freshenTimer = undefined;
    await Promise.allSettled(this.instances().map((i) => i.dispose()));
    this.byId.clear();
    this.cliByInstance.clear();
    this.lastSnapshots.clear();
    this.lastGenerations.clear();
    this.snapshotGenerations.clear();
    this.seeds.clear();
  }

  async dispose(instanceId: InstanceId) {
    const entry = this.byId.get(instanceId);
    this.byId.delete(instanceId);
    this.cliByInstance.delete(instanceId);
    this.lastSnapshots.delete(instanceId);
    this.lastGenerations.delete(instanceId);
    this.snapshotGenerations.delete(instanceId);
    this.seeds.delete(instanceId);
    await entry?.live?.dispose();
  }
}
