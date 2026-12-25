export function createConnectedDeviceTracker() {
  const streams = new Map<string, Set<() => void>>();

  const open = (deviceId: string, terminate: () => void): (() => void) => {
    const active = streams.get(deviceId) ?? new Set<() => void>();
    active.add(terminate);
    streams.set(deviceId, active);
    return () => {
      const current = streams.get(deviceId);
      current?.delete(terminate);
      if (current?.size === 0) streams.delete(deviceId);
    };
  };

  const ids = (): string[] => [...streams.keys()];

  const disconnect = (deviceId: string): boolean => {
    const active = streams.get(deviceId);
    if (!active) return false;
    streams.delete(deviceId);
    for (const terminate of active) terminate();
    return true;
  };

  return Object.freeze({ open, ids, disconnect });
}
