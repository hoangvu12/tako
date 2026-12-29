export const ESCAPE_METHOD = "tako/escape";
export const LOOK_METHOD = "tako/look";

export type PageSignal = { kind: "escape" } | { kind: "look"; hasOwnBackground: boolean };

export function readPageSignal(event: { source: unknown; data: unknown }, frame: unknown): PageSignal | null {
  if (!frame || event.source !== frame) return null;
  const data = event.data as { jsonrpc?: unknown; method?: unknown; params?: { hasOwnBackground?: unknown } } | null;
  if (typeof data !== "object" || data?.jsonrpc !== "2.0") return null;
  if (data.method === ESCAPE_METHOD) return { kind: "escape" };
  return data.method === LOOK_METHOD ? { kind: "look", hasOwnBackground: data.params?.hasOwnBackground === true } : null;
}
