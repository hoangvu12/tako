// Who drives a bot's computer. A bot can only ask for hands (requestHelp); only the person takes and releases. While the
// person holds control the bot's actions are refused, never queued: a queued click would land on whatever is under it later.
// A plea is settled only by its sign-in card. In memory on purpose: a hold that survived a restart would brick the computer.

import type { ComputerHelpRef } from "../../packages/shared/wire.ts";

export interface ControlSnapshot {
  held: boolean;
  helpReason: string | null;
  heldSinceMs: number | null;
  help?: ComputerHelpRef;
}

export interface ControlLeaseResult {
  snapshot: ControlSnapshot;
  owned: boolean;
  acquired: boolean;
}

export interface ControlLeaseReleaseResult {
  snapshot: ControlSnapshot;
  released: boolean;
}

/** A lease hold not heard from for this long is handed back. The app's heartbeat is every 20 s, and a hidden
 * Chromium page may fire it only once a minute (intensive timer throttling), so this leaves a margin past a minute. */
export const CONTROL_SILENCE_MS = 65_000;
export const CONTROL_SILENCE_SWEEP_MS = 5_000;

const NO_CONTROL: ControlSnapshot = { held: false, helpReason: null, heldSinceMs: null };
const MAX_REASON_CHARS = 280;

interface Entry {
  heldSinceMs: number | null;
  pleas: Array<{ reason: string; ref: ComputerHelpRef; at?: number }>;
  /** Opaque workspace lease. It is deliberately absent from every snapshot. */
  controlLeaseId: string | null;
  heardAtMs: number | null;
}

export class ComputerControl {
  private entries = new Map<string, Entry>();
  private onChange: (botId: string, snapshot: ControlSnapshot) => void;
  private now: () => number;

  constructor(
    onChange: (botId: string, snapshot: ControlSnapshot) => void = () => {},
    now: () => number = Date.now,
  ) {
    this.onChange = onChange;
    this.now = now;
  }

  snapshot(botId: string): ControlSnapshot {
    const entry = this.entries.get(botId);
    if (!entry) return NO_CONTROL;
    const plea = entry.pleas.at(-1);
    return {
      held: entry.heldSinceMs !== null,
      helpReason: plea?.reason ?? null,
      heldSinceMs: entry.heldSinceMs,
      ...(plea ? { help: plea.ref } : {}),
    };
  }

  take(botId: string): ControlSnapshot {
    const entry = this.entries.get(botId);
    if (entry?.heldSinceMs != null) return this.snapshot(botId);
    this.entries.set(botId, { heldSinceMs: this.now(), pleas: entry?.pleas ?? [], controlLeaseId: null, heardAtMs: null });
    return this.changed(botId);
  }

  /** The opaque lease is never returned in a snapshot, broadcast or API response. */
  acquireLease(botId: string, controlLeaseId: string): ControlLeaseResult {
    const entry = this.entries.get(botId);
    if (entry?.heldSinceMs != null) {
      return {
        snapshot: this.snapshot(botId),
        owned: entry.controlLeaseId === controlLeaseId,
        acquired: false,
      };
    }
    const now = this.now();
    this.entries.set(botId, { heldSinceMs: now, pleas: entry?.pleas ?? [], controlLeaseId, heardAtMs: now });
    return { snapshot: this.changed(botId), owned: true, acquired: true };
  }

  heard(botId: string, controlLeaseId: string): boolean {
    if (!this.ownsLease(botId, controlLeaseId)) return false;
    this.entries.get(botId)!.heardAtMs = this.now();
    return true;
  }

  releaseSilent(silenceMs: number): string[] {
    const now = this.now();
    const silent = [...this.entries].filter(([, entry]) =>
      entry.heldSinceMs !== null && entry.heardAtMs !== null && now - entry.heardAtMs >= silenceMs);
    for (const [botId, entry] of silent) {
      this.drop(botId, entry);
      this.changed(botId);
    }
    return silent.map(([botId]) => botId);
  }

  ownsLease(botId: string, controlLeaseId: string): boolean {
    const entry = this.entries.get(botId);
    return entry?.heldSinceMs != null && entry.controlLeaseId === controlLeaseId;
  }

  hasTimedLease(): boolean {
    for (const entry of this.entries.values()) {
      if (entry.heldSinceMs !== null && entry.heardAtMs !== null) return true;
    }
    return false;
  }

  release(botId: string): ControlSnapshot {
    const entry = this.entries.get(botId);
    if (!entry || (entry.heldSinceMs === null && entry.pleas.length)) return this.snapshot(botId);
    this.drop(botId, entry);
    return this.changed(botId);
  }

  releaseLease(botId: string, controlLeaseId: string): ControlLeaseReleaseResult {
    const entry = this.entries.get(botId);
    if (!entry || entry.heldSinceMs === null || entry.controlLeaseId !== controlLeaseId) {
      return { snapshot: this.snapshot(botId), released: false };
    }
    this.drop(botId, entry);
    return { snapshot: this.changed(botId), released: true };
  }

  /** Never grants anything by itself; the same card asking again replaces its own plea. */
  requestHelp(botId: string, reason: unknown, ref: ComputerHelpRef): ControlSnapshot {
    const text = typeof reason === "string" ? reason.trim().slice(0, MAX_REASON_CHARS) : "";
    const entry = this.entries.get(botId) ?? { heldSinceMs: null, pleas: [], controlLeaseId: null, heardAtMs: null };
    entry.pleas = [...entry.pleas.filter((plea) => plea.ref.messageId !== ref.messageId),
      { reason: text || `sign in to ${ref.site}`, ref, at: this.now() }];
    this.entries.set(botId, entry);
    return this.changed(botId);
  }

  pleaHolds(botId: string, withinMs: number): boolean {
    const now = this.now();
    return this.entries.get(botId)?.pleas.some((plea) => plea.at !== undefined && now - plea.at < withinMs) ?? false;
  }

  settleHelp(messageId: string): string[] {
    const settled: string[] = [];
    for (const [botId, entry] of this.entries) {
      if (!entry.pleas.some((plea) => plea.ref.messageId === messageId)) continue;
      entry.pleas = entry.pleas.filter((plea) => plea.ref.messageId !== messageId);
      if (entry.heldSinceMs === null && !entry.pleas.length) this.entries.delete(botId);
      settled.push(botId);
      this.changed(botId);
    }
    return settled;
  }

  forget(botId: string): void {
    if (this.entries.delete(botId)) this.onChange(botId, NO_CONTROL);
  }

  private drop(botId: string, entry: Entry): void {
    if (entry.pleas.length) this.entries.set(botId, { heldSinceMs: null, pleas: entry.pleas, controlLeaseId: null, heardAtMs: null });
    else this.entries.delete(botId);
  }

  private changed(botId: string): ControlSnapshot {
    const snapshot = this.snapshot(botId);
    this.onChange(botId, snapshot);
    return snapshot;
  }
}

export function createControlSilenceSweeper(
  control: Pick<ComputerControl, "hasTimedLease" | "releaseSilent">,
  silenceMs: number,
  onRelease: (key: string) => void,
): () => void {
  const sweepMs = Math.min(CONTROL_SILENCE_SWEEP_MS, Math.ceil(silenceMs / 5));
  let timer: ReturnType<typeof setInterval> | null = null;
  const sync = (): void => {
    if (control.hasTimedLease()) {
      if (timer) return;
      timer = setInterval(() => {
        for (const key of control.releaseSilent(silenceMs)) onRelease(key);
        sync();
      }, sweepMs);
      timer.unref();
      return;
    }
    if (!timer) return;
    clearInterval(timer);
    timer = null;
  };
  return sync;
}
