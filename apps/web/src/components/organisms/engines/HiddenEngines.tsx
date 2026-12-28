import { useEffect, useState } from "react";
import { KeyRound } from "@/icons";
import { useStore } from "@/state/store";
import { t } from "@/lib/i18n";
import { Button } from "@/components/atoms/Button";
import { ConfirmDialog } from "@/components/molecules/ConfirmDialog";
import { ItemRow, NoteRow } from "@/components/molecules/Row";
import { Card } from "@/components/molecules/RowGroup";
import { useSteadyRows } from "@/lib/use-steady-rows";
import { friendlyError } from "@/lib/plain-error";
import { LoadFailed, NotRefreshed } from "@/components/molecules/LoadFailed";
import { useAiAppActions, useHiddenAiRemovals, useHiddenAis, type HiddenAi } from "@/state/server-data/ai-apps";

export const NONE: ReadonlySet<string> = new Set();

export function HiddenEngines({ onReconnected }: { onReconnected?: (ids: ReadonlySet<string>) => void }) {
  const { refreshInstances } = useStore();
  const { value, failed, askAgain } = useHiddenAis();
  const { remove, failed: notRemoved } = useHiddenAiRemovals();
  const { bringBack } = useAiAppActions();
  const [busy, setBusy] = useState<{ id: string; doing: "reconnecting" | "removing" } | null>(null);
  const [removing, setRemoving] = useState<HiddenAi | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [back, setBack] = useState<ReadonlySet<string>>(NONE);
  const rows = useSteadyRows(value?.instances ?? [], (entry) => entry.instanceId, back);
  useEffect(() => { onReconnected?.(back); }, [onReconnected, back]);
  useEffect(() => () => onReconnected?.(NONE), [onReconnected]);
  if (rows.length === 0) return failed ? <Card><LoadFailed askAgain={askAgain}>{t("engines.disconnected.failed")}</LoadFailed></Card> : null;
  const unhide = (instanceId: string) => {
    setBusy({ id: instanceId, doing: "reconnecting" });
    setError(null);
    bringBack(instanceId)
      .then(() => {
        setBack((ids) => new Set([...ids, instanceId]));
        return refreshInstances();
      })
      .catch((e: unknown) => setError(friendlyError(e)))
      .finally(() => setBusy(null));
  };
  const removeAsked = async ({ instanceId }: HiddenAi) => {
    setRemoving(null);
    setBusy({ id: instanceId, doing: "removing" });
    setError(null);
    if (await remove(instanceId)) await refreshInstances();
    setBusy(null);
  };
  const problem = error ?? rows.map((entry) => notRemoved(entry.instanceId)).find(Boolean);
  return (
    <div data-hidden-engines="" className="contents"><Card label={t("engines.disconnected.title", { count: String(rows.filter((entry) => !back.has(entry.instanceId)).length) })} footnote={t("engines.disconnected.hint")}
      action={<NotRefreshed of={{ failed, askAgain }} />}>
      {rows.map((entry) => back.has(entry.instanceId) ? <ItemRow key={entry.instanceId} title={entry.displayName} value={<span role="status">{t("chat.line.reconnected")}</span>} /> : (
        <ItemRow key={entry.instanceId} title={entry.displayName}>
          <div className="flex items-center gap-2">
            {entry.removable && (
              <Button size="row" busy={busy?.id === entry.instanceId && busy.doing === "removing"} data-remove-engine={entry.instanceId} disabled={busy !== null} onClick={() => setRemoving(entry)}>
                {t("accounts.remove")}
              </Button>
            )}
            <Button size="row" busy={busy?.id === entry.instanceId && busy.doing === "reconnecting"} busyLabel={t("engines.reconnecting")} data-unhide-engine={entry.instanceId} disabled={busy !== null} onClick={() => unhide(entry.instanceId)}>
              {t("engines.reconnect")}
            </Button>
          </div>
        </ItemRow>
      ))}
      {problem && <NoteRow tone="danger">{problem}</NoteRow>}
    </Card>
    <ConfirmDialog open={removing !== null} art={<KeyRound size={24} className="text-ink-secondary" />} title={t("accounts.removeTitle", { name: removing?.displayName ?? "" })}
      body={t("confirm.accountRemove")} confirmLabel={t("accounts.remove")} tone="neutral"
      onCancel={() => setRemoving(null)} onConfirm={() => { if (removing) void removeAsked(removing); }} /></div>
  );
}
