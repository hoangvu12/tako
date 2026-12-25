import { useEffect, useState } from "react";

import { levelHas, SERVER_API_LEVEL, serverApiLevel, type ServerFeature } from "../../../../packages/shared/server-api";

export interface ServerCompat {
  /** `capabilities.api`, or null for a server that did not say. */
  level: number | null;
  version: string | null;
}

const DESCRIPTOR = "/.well-known/tako/environment";

let reading: Promise<ServerCompat> | null = null;
let described: ServerCompat | null = null;
const listeners = new Set<() => void>();
const changed = () => { for (const listener of listeners) listener(); };

async function describe(fetchImpl: typeof fetch): Promise<ServerCompat> {
  const answer = await fetchImpl(DESCRIPTOR, { cache: "no-store" }).then((res) => (res.ok ? res.json() : null), () => null).catch(() => null);
  if (answer && typeof answer === "object") return { level: serverApiLevel(answer), version: typeof answer.version === "string" ? answer.version : null };
  return { level: null, version: null };
}

export function currentServerCompat(): ServerCompat {
  return described ?? { level: null, version: null };
}

export function readServerCompat(fetchImpl: typeof fetch = fetch): Promise<ServerCompat> {
  reading ??= describe(fetchImpl).then((next) => { described = next; changed(); return currentServerCompat(); });
  return reading;
}

export async function serverHas(feature: ServerFeature, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  const { level } = await readServerCompat(fetchImpl);
  return levelHas(level, feature) !== false;
}

/** `read`, when the server can answer it: null when it cannot. */
export async function whenServerHas<T>(feature: ServerFeature, read: () => Promise<T>): Promise<T | null> {
  return (await serverHas(feature)) ? read() : null;
}

export function serverBehind(compat: ServerCompat): boolean {
  return compat.level !== null && compat.level < SERVER_API_LEVEL;
}

export function useServerCompat(): ServerCompat {
  const [compat, setCompat] = useState(currentServerCompat);
  useEffect(() => {
    const update = () => setCompat(currentServerCompat());
    listeners.add(update);
    void readServerCompat().then(update, () => {});
    return () => { listeners.delete(update); };
  }, []);
  return compat;
}

/** Tests only. */
export function resetServerCompat(): void {
  reading = null;
  described = null;
}
