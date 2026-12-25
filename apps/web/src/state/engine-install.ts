import { useSyncExternalStore } from "react";

import { valueStore } from "./value-store";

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

const switched = valueStore<ReadonlySet<string>>(new Set());

export function noteAppCopySwitch(instanceId: string, didSwitch: boolean): void {
  if (switched.get().has(instanceId) === didSwitch) return;
  const next = new Set(switched.get());
  if (didSwitch) next.add(instanceId);
  else next.delete(instanceId);
  switched.set(next);
}

export function forgetAppCopySwitches(): void {
  if (switched.get().size) switched.set(new Set());
}

export function useAppCopySwitch(instanceId: string): boolean {
  const read = () => switched.get().has(instanceId);
  return useSyncExternalStore(switched.subscribe, read, read);
}
