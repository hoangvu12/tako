import { useSyncExternalStore } from "react";

export interface EngineInstall {
  platform?: "darwin" | "win32" | "linux";
  command?: Partial<Record<"darwin" | "win32" | "linux", string>>;
  docsUrl?: string;
  signInCommand?: string;
  needsNode?: boolean;
  managed?: { label: string; downloadBytes: number };
  server?: { package?: string; standalone?: { version: string; downloadBytes: number }; script?: boolean };
  settings?: "connections";
  appCopy?: boolean;
}

type Platform = NonNullable<EngineInstall["platform"]>;

function hostPlatform(): Platform {
  const platform = window.takoDesktop?.platform;
  if (platform === "darwin" || platform === "win32" || platform === "linux") return platform;
  const userAgent = navigator.userAgent;
  if (userAgent.includes("Mac")) return "darwin";
  if (userAgent.includes("Win")) return "win32";
  return "linux";
}

export function installsHere(install: EngineInstall | undefined): boolean {
  return Boolean(install?.server || install?.managed);
}

export function installCommandFor(install: EngineInstall | undefined): string | null {
  return install?.command?.[install.platform ?? hostPlatform()] ?? null;
}

let switched: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

function publish(next: ReadonlySet<string>): void {
  switched = next;
  for (const listener of listeners) listener();
}

export function noteAppCopySwitch(instanceId: string, didSwitch: boolean): void {
  if (switched.has(instanceId) === didSwitch) return;
  const next = new Set(switched);
  if (didSwitch) next.add(instanceId);
  else next.delete(instanceId);
  publish(next);
}

export function dismissAppCopySwitch(instanceId: string): void {
  noteAppCopySwitch(instanceId, false);
}

export function forgetAppCopySwitches(): void {
  if (switched.size) publish(new Set());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useAppCopySwitch(instanceId: string): boolean {
  const read = () => switched.has(instanceId);
  return useSyncExternalStore(subscribe, read, read);
}
