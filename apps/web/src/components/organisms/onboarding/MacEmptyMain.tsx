import { useCallback, useState, useSyncExternalStore } from "react";
import type { ElsewherePlace } from "@/lib/bots-elsewhere";
import { t } from "@/lib/i18n";
import { usePlaces } from "@/lib/places";
import { Dialog } from "@/components/molecules/Dialog";
import { Button } from "@/components/atoms/Button";
import { Icon } from "@/components/atoms/icons/Icon";
import { deviceWord } from "@/components/organisms/computers/vps-link-parts";
import { savedHere } from "@/lib/saved";

const SEEN = "tako-mac-empty-seen";
const watchers = new Set<() => void>();
function seenPlaces(): string {
  try { return savedHere().getItem(SEEN) ?? "[]"; } catch { return "[]"; }
}
export function seenIds(raw: string): string[] {
  try {
    const list: unknown = JSON.parse(raw);
    return Array.isArray(list) ? list.filter((entry): entry is string => typeof entry === "string") : [];
  } catch { return []; }
}
function markSeen(id: string): void {
  try {
    const list = seenIds(seenPlaces()).filter((entry) => entry !== id);
    savedHere().setItem(SEEN, JSON.stringify([...list, id].slice(-20)));
  } catch {}
  for (const watch of watchers) watch();
}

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
    const workspaces = window.takoDesktop?.workspaces;
    const go = rail.places.some((place) => place.id === from.id) && workspaces?.open ? workspaces.open(from.id) : window.takoDesktop?.elsewhere?.open(from.id);
    if (!go) return;
    setBusy(true); setError("");
    void Promise.resolve(go).then((opened) => { if (opened === false) setError(t("macEmpty.failed", { name })); }, () => setError(t("macEmpty.failed", { name }))).finally(() => setBusy(false));
  };
  return (
    <Dialog
      data-mac-empty={from.id}
      size="list"
      art={<Icon name="server" size={24} className="text-ink-secondary" />}
      title={<span title={name}>{t("macEmpty.title", { name })}</span>}
      description={t("macEmpty.bodyOpen", { device })}
      onClose={onClose}
      footer={
        <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-2 drawer:contents">
          <Button data-mac-empty-later="" onClick={onClose}>{t("macEmpty.notNow")}</Button>
          <Button look="primary" busy={busy} data-mac-empty-open="" data-autofocus="" onClick={switchThere}>{t("macEmpty.open", { name })}</Button>
        </div>
      }
    >
      {error && <p role="alert" className="m-0 px-2.5 text-label text-danger drawer:px-1 drawer:text-lead [overflow-wrap:anywhere]">{error}</p>}
    </Dialog>
  );
}
