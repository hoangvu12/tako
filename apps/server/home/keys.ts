import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";

import { readSavedStateOrEmpty, writeFileAtomic, writeFileAtomicIfChanged } from "../atomic.ts";
import { decryptBrowserState, encryptBrowserState } from "../browser-sites.ts";
import { addressHere } from "../cloud-connections.ts";
import type { InstanceConfigMap } from "../contracts.ts";
import { addressOf, filled, idsIn, isConnection, keyItemSchema, keyName, pathsOf, valuesIn, withoutItsKey, withoutKeys, type KeyItem } from "../key-items.ts";
import { SavedSecretsUnavailable, type SavedSecretsKey } from "../saved-secrets.ts";
import { fileStamp, mergeEntries, seenOf, type Entries, type SharedDoc } from "./docs.ts";
import { forgetKept, keep, keptSchema, mergeKept, seenKept, type Kept, type KeptIn } from "./kept-values.ts";
import { HomeOffline, type HomeState, type HomeVault, type Ops, type Vault } from "./vault.ts";

export const KEYS_AWAY = "Home is offline, so API keys can't be changed until it is back.";
export const SHARED_KEYS_FILE = "api-keys.json.enc";
export const KEYS_OF_THIS_DEVICE_FILE = "api-keys-of-this-device.json.enc";
const KEYS_ON_HOME_FILE = "api-keys-on-home.json";
const TIMES_BEFORE_SHARING = "settings-sync.json";

const fileSchema = z.object({ version: z.literal(1), items: z.array(keyItemSchema), kept: z.array(keptSchema(keyItemSchema)).default([]) });
type KeysFile = z.infer<typeof fileSchema>;
const EMPTY: KeysFile = { version: 1, items: [], kept: [] };

/** An address no other device reaches: a loopback, private-network, Tailscale or single-label host. */
export function reachedOnlyHere(item: Pick<KeyItem, "id" | "values">): boolean {
  const url = addressOf(item);
  return Boolean(url?.trim()) && addressHere(url!);
}

class SealedKeys {
  private readonly file: string;
  private readonly key: SavedSecretsKey;
  constructor(file: string, key: SavedSecretsKey) {
    this.file = file;
    this.key = key;
  }
  exists(): boolean { return existsSync(this.file); }
  stamp(): string {
    this.read();
    return fileStamp(this.file);
  }
  read(): KeysFile {
    if (!this.exists()) return EMPTY;
    const key = this.key.get();
    if (!key) throw new SavedSecretsUnavailable();
    return fileSchema.parse(JSON.parse(decryptBrowserState(readFileSync(this.file), key)));
  }
  write(value: unknown): void {
    const next = fileSchema.parse(value), key = this.key.get();
    if (!key) throw new SavedSecretsUnavailable();
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileAtomic(this.file, encryptBrowserState(JSON.stringify(next), key), { mode: 0o600 });
  }
  clear(): void { rmSync(this.file, { force: true }); }
}

const entries = (items: readonly KeyItem[]): Entries<KeyItem> => items.map((item) => [item.id, item]);
const versions = {
  version: ({ values, at }: KeyItem) => JSON.stringify([values, at]),
  at: ({ values, at }: KeyItem) => at + (Object.keys(values).length ? 0.5 : 0),
};
const sameConnection = (a: string | undefined, b: string | undefined) => isDeepStrictEqual(a && JSON.parse(a), b && JSON.parse(b));
const sameValues = (a: KeyItem, b: KeyItem) => pathsOf(a.id).every((path) => a.values[path] === b.values[path]);

const heldSchema = z.object({ stamp: z.string(), items: z.array(keyItemSchema), kept: z.array(z.object({ id: z.string(), item: z.string(), name: z.string(), from: z.string(), at: z.number() })) });
type Held = z.infer<typeof heldSchema>;

export const itemsIn = (config: unknown, times: Record<string, number>, from: string): KeyItem[] => idsIn(config).flatMap((id): KeyItem[] => {
  const values = filled(valuesIn(config, id));
  return Object.keys(values).length ? [{ id, values, at: Math.max(0, ...pathsOf(id).map((path) => times[path] ?? 0)), from }] : [];
});

export interface SharedKeysDeps {
  dataDir: string;
  sealingKey: SavedSecretsKey;
  self(): { name: string };
  vault: HomeVault;
  home(): HomeState;
  /** Home's file changed on this device. */
  changedOnHome(): void;
  /** The keys in use on this device are other ones now. */
  changed(): void;
  now?(): number;
}

function sayingKeys<T extends Ops>(vault: Vault<T>): Vault<T> {
  return Object.fromEntries(Object.entries(vault).map(([name, op]) => [name, (...args: never[]) => op(...args as Parameters<typeof op>).catch((error: unknown) => {
    throw error instanceof HomeOffline ? new HomeOffline(KEYS_AWAY) : error;
  })])) as unknown as Vault<T>;
}

export function createSharedKeys(deps: SharedKeysDeps) {
  const now = deps.now ?? Date.now;
  const shared = new SealedKeys(join(deps.dataDir, SHARED_KEYS_FILE), deps.sealingKey);
  const ofThisDevice = new SealedKeys(join(deps.dataDir, KEYS_OF_THIS_DEVICE_FILE), deps.sealingKey);
  const homeElsewhere = () => { const { home, isHome } = deps.home(); return home !== null && !isHome; };
  let held: Held = { stamp: "", items: [], kept: [] };
  let own: KeyItem[] = [], notHandedOver: KeyItem[] = [];

  const put = (file: KeysFile, items: readonly KeyItem[]): KeysFile => ({ ...file, items: [...file.items.filter(({ id }) => !items.some((item) => item.id === id)), ...items] });
  const answer = (): Held => {
    const { items, kept } = shared.read();
    return { stamp: shared.stamp(), items, kept: kept.map(({ id, value, from, at }) => ({ id, item: value.id, name: keyName(value), from, at })) };
  };
  const saved = (file: KeysFile): Held => {
    shared.write(file);
    deps.changedOnHome();
    return answer();
  };
  const onHome = sayingKeys(deps.vault.runOnHome({
    apiKeys: (stamp: string): Held | null => (shared.stamp() === stamp && stamp !== "" ? null : answer()),
    saveApiKeys: (items: KeyItem[]): Held => saved(put(shared.read(), z.array(keyItemSchema).parse(items))),
    useKeptApiKey(id: string, from: string): Held {
      const file = shared.read(), found = file.kept.find((one) => one.id === id);
      return found ? saved({ ...put(file, [{ ...found.value, at: now(), from }]), kept: forgetKept(file.kept, id) }) : answer();
    },
    removeKeptApiKey(id: string): Held {
      const file = shared.read();
      return saved({ ...file, kept: forgetKept(file.kept, id) });
    },
  }));

  const inUse = (): KeyItem[] => [...new Map([...notHandedOver, ...held.items, ...own].map((item) => [item.id, item])).values()];
  const idsFile = join(deps.dataDir, KEYS_ON_HOME_FILE);
  let keptOnHome = readSavedStateOrEmpty(idsFile, z.array(keyItemSchema.pick({ id: true, values: true })), []);
  function rememberWithoutKeys(items: readonly KeyItem[]): void {
    keptOnHome = items.map((item) => ({ id: item.id, values: withoutItsKey(item) }));
    writeFileAtomicIfChanged(idsFile, JSON.stringify(keptOnHome));
  }
  function hold(next: Held): void {
    const before = JSON.stringify([inUse(), held.kept]);
    held = heldSchema.parse(next);
    own = ofThisDevice.read().items;
    notHandedOver = homeElsewhere() ? shared.read().items : [];
    if (JSON.stringify([inUse(), held.kept]) !== before) deps.changed();
  }

  function holdFromHome(next: Held): void {
    rememberWithoutKeys(next.items.filter(({ values }) => Object.keys(values).length));
    hold(next);
  }

  const heldNow = () => (homeElsewhere() ? held : answer());

  const doc: SharedDoc = {
    name: "apiKeys",
    stamp: () => shared.stamp(),
    read: () => shared.read(),
    write(value) {
      shared.write(value);
      hold(heldNow());
    },
    handToHome: { heldHere: () => shared.exists(), clearHere: () => shared.clear() },
    merge(home, theirs, seen) {
      const ours = fileSchema.parse(home), mine = fileSchema.parse(theirs), lost: Kept<KeyItem>[] = [];
      const merged = mergeEntries(entries(ours.items), entries(mine.items), seen, {
        ...versions,
        lost(id, item, winner) {
          if (Object.keys(item.values).length && !sameValues(item, winner)) lost.push(keep(id, item, item.from, item.at));
        },
      });
      return { version: 1, items: merged.map(([, item]) => item), kept: mergeKept(ours.kept, mine.kept, seen, lost) };
    },
    seen(value) {
      const file = fileSchema.parse(value);
      return { ...seenOf(entries(file.items), versions), ...seenKept(file.kept) };
    },
  };

  const kept: KeptIn = {
    list: () => held.kept.map(({ id, item, name, from, at }) => ({ id, of: "key", name, entry: item, from, at })),
    use: async (id) => holdFromHome(await onHome.useKeptApiKey(id, deps.self().name)),
    remove: async (id) => holdFromHome(await onHome.removeKeptApiKey(id)),
  };

  /** Connections known without Home, whose key it has. */
  const withKeyAway = (): KeyItem[] => {
    const here = new Set(inUse().map(({ id }) => id));
    return homeElsewhere() ? keptOnHome.filter(({ id }) => isConnection(id) && !here.has(id)).map((item) => ({ ...item, at: 0, from: "" })) : [];
  };

  async function saveItems(changes: ReadonlyArray<Pick<KeyItem, "id" | "values">>): Promise<void> {
    const at = now(), from = deps.self().name, touched = changes.map((change): KeyItem => ({ ...change, at, from }));
    const mine = ofThisDevice.read();
    const isMine = ({ id }: KeyItem) => mine.items.some((item) => item.id === id), cleared = ({ values }: KeyItem) => !Object.keys(values).length;
    const here = touched.filter(reachedOnlyHere), toHome = touched.filter((item) => !reachedOnlyHere(item) && !(isMine(item) && cleared(item)));
    if (toHome.length) holdFromHome(await onHome.saveApiKeys(toHome));
    const nowElsewhere = touched.filter((item) => isMine(item) && !reachedOnlyHere(item));
    if (here.length || nowElsewhere.length) ofThisDevice.write(put({ ...mine, items: mine.items.filter(({ id }) => !nowElsewhere.some((item) => item.id === id)) }, here));
    hold(held);
  }

  function timesBefore(): Record<string, number> {
    const file = join(deps.dataDir, TIMES_BEFORE_SHARING);
    if (!existsSync(file)) return {};
    const { seen } = z.object({ seen: z.record(z.string(), z.object({ at: z.number() })).default({}) }).parse(JSON.parse(readFileSync(file, "utf8")));
    return Object.fromEntries(Object.entries(seen).map(([key, { at }]) => [key, at]));
  }

  return {
    doc,
    kept,
    inUse,

    /** Seals the keys `config` holds in the open; the caller takes them out of there once this returns. */
    takeOver(config: unknown): void {
      const items = itemsIn(config, timesBefore(), deps.self().name);
      const toHome = items.filter((item) => !reachedOnlyHere(item)), here = items.filter(reachedOnlyHere);
      if (here.length) ofThisDevice.write(put(ofThisDevice.read(), here));
      if (toHome.length) {
        shared.write(doc.merge(shared.read(), { ...EMPTY, items: toHome }));
        deps.changedOnHome();
      }
      hold(heldNow());
    },

    /** Saves the keys and addresses in a settings patch, and answers what else is in it. Throws HomeOffline. */
    async save<T extends object>(patch: T): Promise<T> {
      const touched = idsIn(patch).filter((id) => Object.keys(valuesIn(patch, id)).length)
        .map((id) => ({ id, values: filled({ ...inUse().find((item) => item.id === id)?.values, ...valuesIn(patch, id) }) }));
      if (!touched.length) return patch;
      await saveItems(touched);
      return withoutKeys(patch);
    },

    /** Saves the added connections in `instances` that are new or changed, and removes those no longer in it; answers whether any did. Throws HomeOffline. */
    async saveConnections(instances: InstanceConfigMap): Promise<boolean> {
      const before = new Map([...inUse(), ...withKeyAway()].filter(({ id }) => isConnection(id)).map(({ id, values }) => [id, values[id]]));
      const after = new Map(idsIn({ instances }).filter(isConnection).map((id) => [id, valuesIn({ instances }, id)[id]!]));
      const touched = [...new Set([...before.keys(), ...after.keys()])].filter((id) => !sameConnection(before.get(id), after.get(id)))
        .map((id) => ({ id, values: after.has(id) ? { [id]: after.get(id)! } : {} }));
      if (touched.length) await saveItems(touched);
      return touched.length > 0;
    },

    async refresh(): Promise<void> {
      const news = await onHome.apiKeys(held.stamp);
      if (news) holdFromHome(news);
      else hold(held);
    },

    /** The keys this device has only while Home answers; known without Home, also after a restart. */
    onlyFromHome(): string[] {
      if (!homeElsewhere()) return [];
      const here = new Set([...own, ...(shared.exists() ? notHandedOver : [])].map(({ id }) => id));
      return keptOnHome.map(({ id }) => id).filter((id) => !here.has(id));
    },
    withKeyAway,
    ofThisDevice: (): string[] => own.map(({ id }) => id),
  };
}

export type SharedKeys = ReturnType<typeof createSharedKeys>;
