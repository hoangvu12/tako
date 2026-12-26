import { readFileSync } from "node:fs";
import { join } from "node:path";
import { writeFileAtomic } from "./atomic.ts";

export const SELF_UPDATE_FILE = "self-update.json";

export interface SelfUpdatePending { from: string; to: string; at: number }
export interface SelfUpdateState {
  v: 1;
  automatic: boolean;
  pending: SelfUpdatePending | null;
  refused: string[];
}

const VERSION = /^\d+\.\d+\.\d+$/;
const empty = (): SelfUpdateState => ({ v: 1, automatic: true, pending: null, refused: [] });

export function readSelfUpdate(dataDir: string): SelfUpdateState {
  try {
    const raw = JSON.parse(readFileSync(join(dataDir, SELF_UPDATE_FILE), "utf8")) as Partial<SelfUpdateState>;
    if (raw?.v !== 1) return empty();
    const pending = raw.pending && typeof raw.pending === "object" && VERSION.test(String(raw.pending.from)) && VERSION.test(String(raw.pending.to)) && Number.isFinite(raw.pending.at)
      ? { from: raw.pending.from, to: raw.pending.to, at: raw.pending.at } : null;
    return { v: 1, automatic: raw.automatic !== false, pending, refused: Array.isArray(raw.refused) ? raw.refused.filter((value) => VERSION.test(String(value))).slice(-10) : [] };
  } catch {
    return empty();
  }
}

export function updateSelfUpdate(dataDir: string, change: (state: SelfUpdateState) => void): SelfUpdateState {
  const state = readSelfUpdate(dataDir);
  change(state);
  state.refused = [...new Set(state.refused)].slice(-10);
  writeFileAtomic(join(dataDir, SELF_UPDATE_FILE), JSON.stringify(state) + "\n", { mode: 0o600 });
  return state;
}

export function automaticOff(env: NodeJS.ProcessEnv, dataDir: string): "env" | "setting" | null {
  if (/^(0|off|false|no)$/i.test(env.TAKO_AUTO_UPDATE?.trim() ?? "")) return "env";
  return readSelfUpdate(dataDir).automatic ? null : "setting";
}

export const SERVE_PARENT_ENV = "TAKO_SERVE_PARENT";
