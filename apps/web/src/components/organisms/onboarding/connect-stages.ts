import type { InstallFailReason } from "../../../../../../packages/shared/install-fail-reasons";
import type { DeviceSignInProvider } from "../../../../../../packages/shared/device-sign-in";

export type ConnectStageName = "waking" | "preparing" | "installing" | "opening" | "waiting" | "confirming";

export type WaitKind = "device" | "browser" | "paste" | "callback" | "redirect";

export type ConnectState =
  | { stage: "idle" }
  | { stage: "waking"; since: number }
  | { stage: "preparing"; since: number }
  | { stage: "installing"; since: number; downloadBytes: number | null; progress?: InstallProgress | null }
  | { stage: "opening"; since: number }
  | { stage: "waiting"; since: number; kind: WaitKind; flowId: string; link: string | null; code: string | null; opened: boolean; manualOpen?: boolean; problem?: string | null; cancelFailed?: string }
  | { stage: "confirming"; since: number }
  | { stage: "connected"; reused: boolean }
  | { stage: "failed"; at: ConnectStageName; reason: FailReason; message: string | null; link: string | null; installReason?: InstallFailReason | null };

export interface InstallProgress {
  phase: "download" | "setup";
  received: number;
  total: number | null;
}

export function measured(progress: InstallProgress | null | undefined): (InstallProgress & { total: number }) | null {
  if (!progress || typeof progress.total !== "number" || !(progress.total > 0)) return null;
  if (progress.phase !== "download" && progress.phase !== "setup") return null;
  const received = Math.max(0, Math.min(progress.total, Number(progress.received) || 0));
  return { phase: progress.phase, received, total: progress.total };
}

export const INSTALL_POLL_MS = 1_000;

export type FailReason = "timeout" | "lost" | "unavailable" | "error";

export interface ConnectInstance {
  instanceId: string;
  driverKind: string;
  access?: string;
  snapshot: { state: string; authenticated?: boolean; reason?: string; authenticationUnavailableReason?: string };
  authentication?: { method: "device-code" | "paste-code" | "browser" | "browser-pkce" };
  install?: { server?: { standalone?: { downloadBytes?: number } } | unknown; managed?: { downloadBytes?: number } | unknown };
}

export interface ConnectTimeouts {
  waking: number;
  preparing: number;
  installing: number;
  opening: number;
  waiting: number;
  confirming: number;
}

export const CONNECT_TIMEOUTS: ConnectTimeouts = {
  waking: 3 * 60_000,
  preparing: 45_000,
  installing: 8 * 60_000,
  opening: 60_000,
  waiting: 15 * 60_000,
  confirming: 45_000,
};

export const POLL_MS = 2_000;
export const LOST_AFTER = 5;
export const CHECKING = /^Checking engine status$/;

export interface ConnectDeps {
  api<T = unknown>(path: string, init?: { method?: string; body?: string; signal?: AbortSignal }): Promise<T>;
  refresh(onlyEngine?: string): Promise<readonly ConnectInstance[]>;
  open(link: string): Promise<boolean>;
  trail(ev: string, fields: Record<string, string | number | boolean | null | undefined>): void;
  relay?: LoopbackRelay;
  waking?(): boolean;
  now?(): number;
  timeouts?: Partial<ConnectTimeouts>;
}

export interface LoopbackRelay {
  open(port: number, path: string): Promise<boolean>;
  next(port: number): Promise<string | null>;
  done(port: number, result: { ok: boolean; location?: string | null }): Promise<unknown>;
  close(port: number): Promise<unknown>;
}

export interface ConnectTarget {
  tile: string;
  candidates: readonly string[];
}

export function ready(instance: ConnectInstance): boolean {
  return instance.snapshot.state === "available" && (instance.access === "custom" || instance.snapshot.authenticated !== false);
}

export function connectsInApp(instance: ConnectInstance): boolean {
  if (instance.snapshot.authenticationUnavailableReason) return false;
  if (instance.snapshot.state === "available") return instance.snapshot.authenticated === false ? Boolean(instance.authentication) : true;
  return Boolean(instance.install?.server || instance.install?.managed) || CHECKING.test(instance.snapshot.reason ?? "");
}

export function signInProvider(driverKind: string): DeviceSignInProvider {
  switch (driverKind) {
    case "grokAgent": return "grok";
    case "kimiAgent": return "kimi";
    case "copilotAgent": return "copilot";
    case "cursorAgent": return "cursor";
    default: return "codex";
  }
}

export function findIn(instances: readonly ConnectInstance[], target: ConnectTarget): { reused: ConnectInstance | null; usable: ConnectInstance | null; first: ConnectInstance | null } {
  const mine = target.candidates.map((id) => instances.find((instance) => instance.instanceId === id)).filter(Boolean) as ConnectInstance[];
  return { reused: mine.find(ready) ?? null, usable: mine.find(connectsInApp) ?? null, first: mine[0] ?? null };
}
