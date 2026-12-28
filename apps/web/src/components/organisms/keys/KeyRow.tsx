import { useId, useState, type ReactNode } from "react";
import { WindowPresence } from "@/components/molecules/Window";
import { CircleAlert, ExternalLink } from "@/icons";
import { useStore } from "@/state/store";
import { t } from "@/lib/i18n";
import { Spinner } from "@/components/atoms/Spinner";
import { Button } from "@/components/atoms/Button";
import { KeptVersions } from "@/components/organisms/settings/KeptRows";
import { FormDialog } from "@/components/molecules/FormDialog";
import { fieldLabelCls } from "@/components/molecules/GrokDialog";
import { keyedInAllModels, type KeyId } from "./key-catalog";
import { KeyEngineMissing, useKeyEngine } from "./KeyEngineMissing";
import { KeyInput } from "./KeyInput";
import { CheckAgain, KeyMessages } from "./KeyMessages";
import { KeyActionLabel, KeyMarkIcon, KeyPlainRow, MaskedWords, maskOf } from "./parts";
import { useKeyEditing, type KeyEditing } from "./use-key-editing";

function KeyState({ editing, isQuiet }: { editing: KeyEditing; isQuiet: boolean }) {
  const { state } = useStore();
  const { entry, row, saved, label, busy, status, failure, checkedBad } = editing;
  if (busy && !isQuiet) return <span className="inline-flex items-center gap-1"><Spinner size="note" />{status?.text}</span>;
  if (!saved.configured) return t(keyedInAllModels(row.id, state.instances ?? []) ? "keys.row.inAllModels" : "keys.row.notConnected");
  const masked = <><span aria-hidden="true"> · </span><span data-key-masked className="font-mono text-small"><MaskedWords saved={saved} label={label} /></span></>;
  if ((failure || checkedBad) && !isQuiet) {
    return <><span className="inline-flex items-center gap-1 align-[-2px] text-danger"><CircleAlert size={12} aria-hidden="true" />{t("keys.row.didntWork")}</span>{masked}</>;
  }
  return <>{status?.text}{masked}{state.config?.apiKeys?.onlyHere.includes(entry.id) && ` · ${t("keys.onlyHere")}`}</>;
}

function KeyWindow({ editing, onClose, children }: { editing: KeyEditing; onClose: () => void; children?: ReactNode }) {
  const { row, target, label, saved, draft, replacing, busy, isSaving, other, save } = editing;
  const fieldId = useId();
  return (
    <FormDialog
      data-panel-modal="key"
      title={label}
      description={t(row.purposeKey)}
      canSave={Boolean(draft.trim()) && (busy === null || isSaving)}
      busy={isSaving}
      onSave={() => save(draft)}
      onClose={onClose}
      cancelLabel={children ? t("common.done") : undefined}
    >
      <div data-key-dialog={row.id} className="flex flex-col gap-3">
        {saved.configured && (
          <div className="flex min-w-0 items-center gap-2 px-2.5 text-label text-ink-secondary">
            <span className="shrink-0">{t("keys.row.current")}</span>
            <span className="min-w-0 truncate font-mono text-small" aria-hidden="true">{maskOf(saved)}</span>
            {target.test && <CheckAgain editing={editing} className="-my-1 -me-1.5 ms-auto" />}
          </div>
        )}
        <div className="flex flex-col gap-1">
          <label htmlFor={fieldId} className={fieldLabelCls}>{replacing ? t("keys.row.newKey") : label}</label>
          <KeyInput editing={editing} inWindowAs={fieldId} />
        </div>
        <KeyMessages editing={editing} className="px-2.5">
          {other && <p className="m-0 text-ink-secondary">{t("keys.row.looksLike", { label: t(other.labelKey) })}</p>}
          {target.href && (
            <a href={target.href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 self-start rounded-sm text-ink-secondary transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus">
              {t("keys.row.getKey")}<ExternalLink size={11} aria-hidden="true" />
            </a>
          )}
        </KeyMessages>
        {children}
      </div>
    </FormDialog>
  );
}

export function KeyRow({ id, row: rowId, setUp = false, children }: {
  id: KeyId;
  row?: KeyId;
  setUp?: boolean;
  children?: ReactNode;
}) {
  const titleId = useId();
  const [isOpen, setOpen] = useState(false);
  const editing = useKeyEditing({ id, row: rowId, onSaved: () => setOpen(false) });
  const { entry, row, saved, isPointer, busy, failure, check, verdict, target, startEditing, dropDraft, replaceRef, remove } = editing;
  const engine = useKeyEngine(entry.id, saved.configured);
  const hasNews = !isOpen && ((saved.configured && (failure || check)) || verdict || engine.missing);
  const name = t(row.labelKey);
  const action = saved.configured ? t("keys.row.change") : setUp ? t("keys.row.setUp") : t("keys.row.add");
  const close = () => {
    if (busy === "saving") return;
    setOpen(false);
    dropDraft();
  };

  return (
    <KeyPlainRow data-key-row={row.id} data-api-key-row={isPointer ? undefined : entry.id} data-key-state={saved.configured ? "saved" : "empty"}
      titleId={titleId} mark={<KeyMarkIcon entry={row} />} title={name}
      hint={<span aria-live="polite"><KeyState editing={editing} isQuiet={isOpen} /></span>}
      actions={<>
        {saved.configured && !isPointer && (
          <Button size="row" busy={busy === "removing"} data-key-remove disabled={busy !== null} onClick={() => void remove()} aria-label={`${t("keys.row.remove")}: ${name}`}>{t("keys.row.remove")}</Button>
        )}
        <Button size="row" ref={replaceRef} {...(saved.configured ? { "data-key-replace": "" } : { "data-key-add": "" })}
          disabled={busy !== null && !isOpen} onClick={() => { startEditing(); setOpen(true); }} aria-label={`${action}: ${name}`}><KeyActionLabel>{action}</KeyActionLabel></Button>
      </>}
    >
      {!isPointer && <KeptVersions of="key" entry={entry.id} insideRow />}
      {hasNews && (
        <div className="flex flex-col gap-1.5 ps-[calc(24px+var(--row-gap,8px))] pt-1">
          <KeyMessages editing={editing}><KeyEngineMissing of={engine} /></KeyMessages>
          {saved.configured && target.test && <CheckAgain editing={editing} className="-ms-1.5 self-start" />}
        </div>
      )}
      <WindowPresence>{isOpen && <KeyWindow key="key" editing={editing} onClose={close}>{children}</KeyWindow>}</WindowPresence>
    </KeyPlainRow>
  );
}
