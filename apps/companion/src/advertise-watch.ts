// Keeps the Bonjour record in step with the network. Polled: Node has no
// portable "interfaces changed" signal. Only the set of addresses matters, so
// re-announcing happens exactly on transitions.
export interface AddressWatchOptions {
  addresses: () => string[];
  name?: () => string;
  /** Resolves false when the responder could not start (port 5353 busy,
   * multicast off): a condition, never an error. */
  advertise: () => Promise<boolean>;
  responderStillUp: () => boolean;
  /** Withdraw the record and close the responder, so caches forget us rather
   * than pointing phones at addresses we no longer hold. */
  withdraw: () => Promise<void>;
  log?: (line: string) => void;
}

export interface AddressWatcher {
  check: () => Promise<void>;
  start: (intervalMs?: number) => void;
  stop: () => void;
}

const DEFAULT_INTERVAL_MS = 30_000;

export function createAddressWatcher(options: AddressWatchOptions): AddressWatcher {
  let known: string | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let inflight = false;
  let advertised = false;

  const check = async (): Promise<void> => {
    if (inflight) return;
    const current = [...options.addresses()].sort();
    const key = `${options.name?.() ?? ""}\n${current.join(",")}`;
    const dropped = advertised && !options.responderStillUp();
    if (key === known && !dropped) return;
    inflight = true;
    try {
      if (current.length === 0) {
        options.log?.("no LAN addresses: advertising paused until a network appears");
        await options.withdraw();
        advertised = false;
      } else {
        advertised = await options.advertise();
        options.log?.(
          advertised
            ? `advertising on ${current.join(", ")}`
            : "could not advertise: pairing by typed address still works",
        );
      }
      known = key;
    } catch (error) {
      options.log?.(`advertise failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      inflight = false;
    }
  };

  return {
    check,
    start: (intervalMs = DEFAULT_INTERVAL_MS) => {
      if (timer) return;
      timer = setInterval(() => void check(), intervalMs);
      timer.unref();
    },
    stop: () => {
      if (timer) clearInterval(timer);
      timer = null;
    },
  };
}
