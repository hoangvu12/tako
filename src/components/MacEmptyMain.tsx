// This computer's own app while it has no bots and the person's live somewhere else: a dialog over the normal chat, once
// per place, saying where they are and switching to that place (as its row on the places hub does).
import { useCallback, useState, useSyncExternalStore } from "react";
import type { ElsewherePlace } from "@/lib/bots-elsewhere";
import { t } from "@/lib/i18n";
import { usePlaces } from "@/lib/places";
import { GrokDialog, mdPrimaryCls, mdSecondaryCls } from "./ui/GrokDialog";
import { Icon } from "./Icon";
import { deviceWord } from "./vps-link/parts";

const SEEN = "dusk-mac-empty-seen";
const watchers = new Set<() => void>();
function seenPlaces(): string {
  try { return localStorage.getItem(SEEN) ?? "[]"; } catch { return "[]"; }
}
/** A damaged saved list reads as none seen: it is read while rendering, so a throw here would crash every launch. */
export function seenIds(raw: string): string[] {
  try {
    const list: unknown = JSON.parse(raw);
    return Array.isArray(list) ? list.filter((entry): entry is string => typeof entry === "string") : [];
  } catch { return []; }
}
function markSeen(id: string): void {
  try {
    const list = seenIds(seenPlaces()).filter((entry) => entry !== id);
    localStorage.setItem(SEEN, JSON.stringify([...list, id].slice(-20)));
  } catch { /* storage full or off */ }
  for (const watch of watchers) watch();
}

/** Whether the dialog for this place is up: once per place, until the person closes it or takes one of its ways on. */
export function useMacEmptyPrompt(from: ElsewherePlace | null): [boolean, () => void] {
  const seen = useSyncExternalStore((watch) => { watchers.add(watch); return () => { watchers.delete(watch); }; }, seenPlaces, () => "[]");
  const id = from?.id ?? null;
  const shown = id !== null && !seenIds(seen).includes(id);
  const dismiss = useCallback(() => { if (id) markSeen(id); }, [id]);
  return [shown, dismiss];
}

export function MacEmptyMain({ from, onClose }: { from: ElsewherePlace; onClose: () => void }) {
  const device = deviceWord();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const name = from.name;
  const rail = usePlaces();
  const switchThere = () => {
    if (busy) return;
    const workspaces = window.duskDesktop?.workspaces;
    const go = rail.places.some((place) => place.id === from.id) && workspaces?.open ? workspaces.open(from.id) : window.duskDesktop?.elsewhere?.open(from.id);
    if (!go) return;
    setBusy(true); setError("");
    void Promise.resolve(go).then((opened) => { if (opened === false) setError(t("macEmpty.failed", { name })); }, () => setError(t("macEmpty.failed", { name }))).finally(() => setBusy(false));
  };
  return (
    <GrokDialog
      data-mac-empty={from.id}
      width={560}
      art={<Icon name={from.why === "cloud" || from.why === "team" ? "cloud" : "server"} size={24} className="text-ink-secondary" />}
      title={<span title={name}>{t("macEmpty.title", { name })}</span>}
      description={t("macEmpty.bodyOpen", { device })}
      onClose={onClose}
      footer={
        <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-2">
          <button type="button" data-mac-empty-later="" className={mdSecondaryCls} onClick={onClose}>{t("macEmpty.notNow")}</button>
          <button type="button" data-mac-empty-open="" data-autofocus="" className={`${mdPrimaryCls} max-w-full min-w-0`} disabled={busy} onClick={switchThere}><span className="truncate">{t("macEmpty.open", { name })}</span></button>
        </div>
      }
    >
      {error && <p role="alert" className="m-0 text-[13px] leading-[18px] text-danger [overflow-wrap:anywhere]">{error}</p>}
    </GrokDialog>
  );
}
