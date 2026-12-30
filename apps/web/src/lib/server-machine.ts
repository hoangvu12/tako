import { phoneApp } from "./store-app";

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export function onServerMachine(): boolean {
  if (phoneApp()) return false;
  const host = globalThis.location?.hostname;
  return !host || LOOPBACK.has(host);
}

export const needsNoNetwork = (connected: boolean) => connected && onServerMachine();
