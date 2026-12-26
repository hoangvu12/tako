const listeners = new Set<() => void>();

export function noteRouteChanged(): void {
  for (const listener of listeners) listener();
}

export function onRouteChanged(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export async function readOnCurrentRoute<T>(read: (signal: AbortSignal) => Promise<T>, signal: AbortSignal): Promise<T> {
  for (;;) {
    const moved = new AbortController();
    const stop = onRouteChanged(() => moved.abort());
    try {
      const result = await read(AbortSignal.any([signal, moved.signal]));
      if (!moved.signal.aborted || signal.aborted) return result;
    } finally { stop(); }
  }
}
