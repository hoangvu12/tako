import { useState } from "react";
import type { InstanceInfo } from "@/state/store";
import { useLeftoverFiles } from "@/state/server-data/ai-apps";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { Button } from "@/components/atoms/Button";
import { Card } from "@/components/molecules/RowGroup";
import { ItemRow, NoteRow } from "@/components/molecules/Row";

type Phase =
  | { kind: "idle" }
  | { kind: "scanning" }
  | { kind: "found"; bytes: number; complete: boolean }
  | { kind: "none" }
  | { kind: "deleting" }
  | { kind: "done"; freedBytes: number; remaining: number };

const BYTES_IN_A_WINDOWS_MB = 1024 ** 2;

export function formatDiskSize(bytes: number): string {
  const mb = bytes / BYTES_IN_A_WINDOWS_MB;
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
  const leftover = useLeftoverFiles(instance.instanceId);

  const scan = async () => {
    setError(null);
    setPhase({ kind: "scanning" });
    try {
      const found = await leftover.measure();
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
      const result = await leftover.remove();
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
            <Button size="row" onClick={() => setPhase({ kind: "idle" })}>{t("common.cancel")}</Button>
            <Button size="row" onClick={() => void remove()}>{t("engines.freeSpace.delete")}</Button>
          </div>
        ) : (
          <Button size="row" busy={busy} onClick={() => void scan()}>
            {t("engines.freeSpace.action")}
          </Button>
        )}
      </ItemRow>
      {error && <NoteRow tone="danger">{error}</NoteRow>}
    </Card>
  );
}
