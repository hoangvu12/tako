export type EngineListRead = { cached?: boolean; onlyEngine?: never } | { cached?: never; onlyEngine?: string };

export function engineListPath({ cached, onlyEngine }: EngineListRead = {}): string {
  return cached ? "/api/instances" : `/api/instances?fresh=${onlyEngine ? encodeURIComponent(onlyEngine) : "1"}`;
}
