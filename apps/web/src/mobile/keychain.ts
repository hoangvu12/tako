import type { MobilePlatform } from "./platform";

export type KeychainStore = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
};

/** The plugin answers null for an item it could not read as well as for one that is not there. */
export function keychainSecrets({ store, prefix }: {
  store: KeychainStore;
  prefix: string;
}): MobilePlatform["secrets"] {
  const queues = new Map<string, Promise<unknown>>();
  const queued = <T,>(key: string, work: () => Promise<T>): Promise<T> => {
    const next = (queues.get(key) ?? Promise.resolve()).then(work, work);
    queues.set(key, next.catch(() => {}));
    return next;
  };
  return {
    get: (key) => queued(prefix + key, () => store.get(prefix + key)),
    set: (key, value) => queued(prefix + key, () => store.set(prefix + key, value)),
    remove: (key) => queued(prefix + key, () => store.remove(prefix + key)),
  };
}
