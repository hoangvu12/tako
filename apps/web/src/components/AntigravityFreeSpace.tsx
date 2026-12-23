// On Windows, Antigravity's runtime unpacks a large set of files on every start and leaves them behind when stopped by
// force.
import { useState } from "react";
import { Loader2 } from "../icons";
import { api, type InstanceInfo } from "@/state/store";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { Card, ItemRow, NoteRow } from "./ListRows";
import { SteadyLabel } from "./ui/SteadyLabel";

type Phase =
  | { kind: "idle" }
  | { kind: "scanning" }
  | { kind: "found"; bytes: number; complete: boolean }
  | { kind: "none" }
  | { kind: "deleting" }
  | { kind: "done"; freedBytes: number; remaining: number };

/** Sizes the way Windows Explorer shows them (1 GB = 1024 MB). */
export function formatDiskSize(bytes: number): string {
  const mb = bytes / 1024 ** 2;
  if (mb < 1) return t("engines.freeSpace.underOneMb");
  if (mb < 1024) return `${Math.round(mb)} MB`;
  return `${(mb / 1024).toFixed(1)} GB`;
}

export function AntigravityFreeSpace({ instance, initial = { kind: "idle" } }: {
  instance: InstanceInfo;
  initial?: Phase;
}) {
  const [phase, setPhase] = useState<Phase>(initial);
  const [error, setError] = useState<string | null>(null);
  const base = `/api/instances/${encodeURIComponent(instance.instanceId)}/leftover-files`;

  const scan = async () => {
    setError(null);
    setPhase({ kind: "scanning" });
    try {
      const found = await api<{ bytes: number; folders: number; complete: boolean }>(base);
      setPhase(found.folders > 0 ? { kind: "found", bytes: found.bytes, complete: found.complete } : { kind: "none" });
    } catch (cause) {
      setError(friendlyError(cause));
      setPhase({ kind: "idle" });
    }
  };

  const remove = async () => {
    setError(null);
    setPhase({ kind: "deleting" });
    try {
      const result = await api<{ freedBytes: number; remaining: number }>(`${base}/remove`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      setPhase({ kind: "done", freedBytes: result.freedBytes, remaining: result.remaining });
    } catch (cause) {
      setError(friendlyError(cause));
      setPhase({ kind: "idle" });
    }
  };

  const busy = phase.kind === "scanning" || phase.kind === "deleting";
  const status = phase.kind === "scanning" ? t("engines.freeSpace.scanning")
    : phase.kind === "deleting" ? t("engines.freeSpace.deleting")
      : phase.kind === "none" ? t("engines.freeSpace.none")
        : phase.kind === "found" ? t(phase.complete ? "engines.freeSpace.found" : "engines.freeSpace.foundAtLeast", { size: formatDiskSize(phase.bytes) })
          : phase.kind === "done" ? <>
            {(phase.freedBytes > 0 || phase.remaining === 0) && <span className="text-success">{t("engines.freeSpace.freed", { size: formatDiskSize(phase.freedBytes) })} </span>}
            {phase.remaining > 0 && t("engines.freeSpace.someLeft")}
          </> : null;
  return (
    <Card>
      <ItemRow title={t("engines.freeSpace.title")}
        hint={<>{t("engines.freeSpace.intro")}{status && <span role="status" className="block">{status}</span>}</>}>
        {phase.kind === "found" ? (
          <div className="flex shrink-0 items-center gap-2">
            <button type="button" className="ui-button" onClick={() => setPhase({ kind: "idle" })}>{t("common.cancel")}</button>
            <button type="button" className="ui-button" onClick={() => void remove()}>{t("engines.freeSpace.delete")}</button>
          </div>
        ) : (
          <button type="button" className="ui-button" onClick={() => void scan()} disabled={busy}>
            <SteadyLabel words={[t("engines.freeSpace.action")]}>
              {busy ? <Loader2 size={12} aria-label={t("engines.freeSpace.action")} className="animate-spin" /> : t("engines.freeSpace.action")}
            </SteadyLabel>
          </button>
        )}
      </ItemRow>
      {error && <NoteRow tone="danger">{error}</NoteRow>}
    </Card>
  );
}
