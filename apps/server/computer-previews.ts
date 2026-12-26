export function createComputerPreviews() {
  const inFlight = new Map<string, Promise<unknown>>();
  return {
    has: (computer: string) => inFlight.has(computer),
    get size() { return inFlight.size; },
    capture<T>(computer: string, shoot: () => Promise<T>): Promise<T> {
      const running = inFlight.get(computer) as Promise<T> | undefined;
      if (running) return running;
      const started = shoot().finally(() => inFlight.delete(computer));
      inFlight.set(computer, started);
      return started;
    },
  };
}
