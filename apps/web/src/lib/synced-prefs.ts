import { api } from "@/state/api";
import { applyChatWidth, readChatWidth } from "@/lib/chat-width";
import { applyFont, readFont } from "@/lib/fonts";
import { languageChoice, setLanguageChoice } from "@/lib/language-preference";
import { applySkinChoice, readSkinChoice } from "@/lib/skins";
import { SYNCED_UI_PREFS, type SyncedUiPref } from "../../../../packages/shared/synced-prefs";
import { savedHereIfAllowed } from "@/lib/saved";

const ROUTE = "/api/settings-sync/ui";
/** What this page and its server last agreed on, per preference: its value and when it changed. */
const AGREED = "tako-prefs-synced";
const LOOK_MS = 60_000;

type Agreed = Record<string, { value: string | null; at: number }>;
type Prefs = Record<string, { value: string | null; at: number }>;

function agreed(): Agreed {
  try { return JSON.parse(savedHereIfAllowed()?.getItem(AGREED) ?? "{}") as Agreed; } catch { return {}; }
}

function agree(name: string, value: string | null, at: number): void {
  const all = agreed();
  all[name] = { value, at };
  try { savedHereIfAllowed()?.setItem(AGREED, JSON.stringify(all)); } catch {}
}

function read(name: SyncedUiPref): string | null {
  if (name === "tako-language") return languageChoice();
  try { return savedHereIfAllowed()?.getItem(name) ?? null; } catch { return null; }
}

function wear(name: SyncedUiPref, value: string | null): void {
  if (name === "tako-language") { if (value !== null) setLanguageChoice(value); return; }
  try {
    if (value === null) savedHereIfAllowed()?.removeItem(name); else savedHereIfAllowed()?.setItem(name, value);
  } catch { return; }
  if (name === "tako-skin") applySkinChoice(readSkinChoice());
  else if (name === "tako-font") applyFont(readFont());
  else if (name === "tako-chat-width") applyChatWidth(readChatWidth());
  // the rest read their storage when it says it changed
  try { window.dispatchEvent(new StorageEvent("storage", { key: name, newValue: value, storageArea: savedHereIfAllowed() as StorageEventInit["storageArea"] ?? null })); } catch {}
}

let off = false;
/** A place that keeps no person's preferences (a phone's link), or a computer whose bots moved away. */
export const keepsNone = (error: unknown): boolean => {
  const { status, body } = error as { status?: number; body?: { code?: unknown } };
  return status === 403 || status === 404 || (status === 409 && body?.code === "moved");
};
let busy = false;
const choicesNotYetSent = new Set<string>();
let pullWaiting: { only: Set<string>; done: Promise<void>; start: () => void } | undefined;
function pullOnceFree(only: readonly string[]): Promise<void> {
  if (!pullWaiting) {
    const names = new Set<string>();
    let start!: () => void;
    const done = new Promise<void>((resolve) => { start = resolve; }).then(() => pullSyncedPrefs([...names]));
    pullWaiting = { only: names, done, start };
  }
  for (const name of only) pullWaiting.only.add(name);
  return pullWaiting.done;
}
function settled(): void {
  busy = false;
  pullWaiting?.start();
  pullWaiting = undefined;
}

/** The server's newer preferences, worn here; `only` limits it to some (a phone keeps its own look and language). */
export async function pullSyncedPrefs(only: readonly string[] = SYNCED_UI_PREFS): Promise<void> {
  if (off) return;
  if (busy) return pullOnceFree(only);
  busy = true;
  try {
    const { prefs } = await api<{ prefs: Prefs }>(ROUTE, { background: true });
    const mine = agreed();
    for (const name of SYNCED_UI_PREFS.filter((one) => only.includes(one))) {
      const there = prefs[name];
      if (!there) continue;
      if (choicesNotYetSent.has(name)) continue;
      const known = mine[name];
      if (known && (there.at < known.at || (there.at === known.at && there.value === known.value))) continue;
      // nothing kept there yet: this page's own goes up instead (pushSyncedPrefs)
      if (!known && there.at === 0 && there.value === null) continue;
      if (read(name) !== there.value) wear(name, there.value);
      agree(name, there.value, there.at);
    }
  } catch (error) {
    if (keepsNone(error)) off = true;
  } finally {
    settled();
  }
}

async function pushSyncedPrefs(only: readonly string[] = SYNCED_UI_PREFS): Promise<void> {
  if (off || busy) return;
  const mine = agreed();
  const changed = SYNCED_UI_PREFS.filter((name) => only.includes(name) && read(name) !== (mine[name]?.value ?? null) && (mine[name] || read(name) !== null));
  for (const name of only) if (!changed.some((one) => one === name)) choicesNotYetSent.delete(name);
  if (!changed.length) return;
  busy = true;
  let stale = false;
  try {
    for (const name of changed) {
      const value = read(name);
      // first met and not chosen just now: kept as this page's own, so it never outranks another place's choice
      const at = mine[name] || choicesNotYetSent.has(name) ? Date.now() : 0;
      const answer = await api<{ ok: boolean; at: number }>(ROUTE, { method: "PUT", background: true, body: JSON.stringify({ name, value, at }) });
      if (read(name) === value) choicesNotYetSent.delete(name);
      if (answer.ok) agree(name, value, answer.at);
      else stale = true;
    }
  } catch (error) {
    if (keepsNone(error)) off = true;
  } finally {
    settled();
  }
  if (stale) await pullSyncedPrefs(only);
}

let soon: ReturnType<typeof setTimeout> | undefined;
/** The person changed these here just now: sent up at once (a moment later, so a run of changes goes as one), so their
 * other screens show it without waiting for this window to lose focus. */
export function pushSyncedPrefsSoon(names: readonly string[]): void {
  for (const name of names) choicesNotYetSent.add(name);
  clearTimeout(soon);
  soon = setTimeout(() => {
    if (busy) { pushSyncedPrefsSoon([]); return; }
    void pushSyncedPrefs([...choicesNotYetSent]);
  }, 250);
}

let started = false;
export function startSyncedPrefs(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  void pullSyncedPrefs().then(() => pushSyncedPrefs());
  setInterval(() => { if (!document.hidden) void pushSyncedPrefs(); }, LOOK_MS);
  window.addEventListener("storage", () => void pushSyncedPrefs());
  window.addEventListener("blur", () => void pushSyncedPrefs());
  window.addEventListener("pagehide", () => void pushSyncedPrefs());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void pullSyncedPrefs().then(() => pushSyncedPrefs());
    else void pushSyncedPrefs();
  });
}
