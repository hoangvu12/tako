import { ExternalLink, TriangleAlert } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { Button } from "@/components/atoms/Button";
import type { KeyId } from "./key-catalog";
import { KeyEngineMissing, useKeyEngine } from "./KeyEngineMissing";
import { KeyInput } from "./KeyInput";
import { CheckAgain, KeyMessages } from "./KeyMessages";
import { KeyStatusChip, MaskedKey } from "./parts";
import { useKeyEditing } from "./use-key-editing";

export function KeyField({ id, rejected, className }: { id: KeyId; rejected?: boolean; className?: string }) {
  const editing = useKeyEditing({ id, rejected });
  const { entry, target, saved, label, draft, replacing, startEditing, cancelReplace, replaceRef, busy, isSaving, status, other, save, remove } = editing;
  const isFieldShown = !saved.configured || replacing;
  const engine = useKeyEngine(entry.id, saved.configured);

  return (
    <div role="group" data-key-row={entry.id} data-api-key-row={entry.id} data-key-state={saved.configured ? "saved" : "empty"}
      className={cn("flex scroll-mt-24 flex-col gap-1.5 px-2 py-1.5", className)}>
      {status && <KeyStatusChip status={status} className="gap-1.5 px-2.5" />}
      <div className="flex flex-wrap items-center gap-2">
        {isFieldShown ? <KeyInput editing={editing} /> : <MaskedKey saved={saved} label={label} />}
        <span className="ms-auto flex shrink-0 items-center gap-2">
          {isFieldShown ? <>
            <Button look="primary" data-key-save busy={isSaving} disabled={!draft.trim() || busy !== null} onClick={() => void save(draft)}>{t("common.save")}</Button>
            {replacing && <Button onClick={cancelReplace}>{t("common.cancel")}</Button>}
          </> : <>
            <Button ref={replaceRef} data-key-replace disabled={busy !== null} onClick={startEditing}>{t("keys.row.replace")}</Button>
            <Button busy={busy === "removing"} data-key-remove disabled={busy !== null} onClick={() => void remove()}>{t("keys.row.remove")}</Button>
          </>}
        </span>
      </div>
      <KeyMessages editing={editing} className="px-2.5">
        {other && (
          <p className="m-0 flex gap-1.5 text-warning">
            <TriangleAlert size={13} aria-hidden="true" className="mt-px shrink-0" />
            <span>{t("keys.row.looksLike", { label: t(other.labelKey) })}</span>
          </p>
        )}
        <KeyEngineMissing of={engine} />
        {target.noteKey && isFieldShown && <p className="m-0 text-ink-secondary">{t(target.noteKey)}</p>}
      </KeyMessages>
      {isFieldShown && target.href && (
        <a href={target.href} target="_blank" rel="noopener noreferrer" className="mx-2.5 inline-flex items-center gap-1 self-start text-small font-medium text-accent-text hover:underline">
          {t("keys.row.getKey")}
          <ExternalLink size={11} aria-hidden="true" />
        </a>
      )}
      {!isFieldShown && target.test && <CheckAgain editing={editing} className="ms-1 self-start" />}
    </div>
  );
}
