import { useEffect, useEffectEvent, useId, type FormEvent, type ReactNode } from "react";
import { t } from "@/lib/i18n";
import { plainDialogText, systemDialogs, type SystemFormOptions } from "@/lib/system-dialog";
import { Button } from "@/components/atoms/Button";
import { Dialog } from "./Dialog";
import { FIELD_LABEL } from "@/components/atoms/field-look";
import { useOffReason } from "./StaysOff";
import { Problem } from "./Problem";

type NativeForm = Omit<SystemFormOptions, "title" | "description" | "saveLabel" | "cancelLabel"> & { onSaved?: (values: Record<string, string>) => void };

export function FormDialog({ title, description, saveLabel = t("common.save"), busyLabel, cancelLabel, canSave = true, busy = false, error, onSave, onClose, nativeForm, children, ...rest }: {
  title: ReactNode;
  description?: ReactNode;
  saveLabel?: string;
  busyLabel?: string;
  cancelLabel?: string;
  canSave?: boolean;
  busy?: boolean;
  error?: ReactNode;
  onSave?: () => void | Promise<unknown>;
  onClose: () => void;
  nativeForm?: NativeForm;
  children: ReactNode;
  [hook: `data-${string}`]: string | undefined;
}) {
  const formId = useId();
  const dialogs = systemDialogs();
  const nativeTitle = dialogs && nativeForm ? plainDialogText(title)?.trim() : null;
  if (dialogs && nativeForm && nativeTitle) {
    const nativeDesc = description ? plainDialogText(description)?.trim() || undefined : undefined;
    return (
      <NativeFormDialog
        title={nativeTitle}
        description={nativeDesc}
        saveLabel={saveLabel}
        cancelLabel={cancelLabel}
        nativeForm={nativeForm}
        onClose={onClose}
      />
    );
  }
  const runSave = () => {
    if (!onSave) { onClose(); return; }
    if (!canSave || busy) return;
    void onSave();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    runSave();
  };
  return (
    <Dialog
      {...rest}
      title={title}
      description={description}
      onClose={onClose}
      nativeAction={{
        label: onSave ? (busy && busyLabel) || saveLabel : t("common.done"),
        role: onSave ? "confirm" : "done",
        disabled: Boolean(onSave) && (!canSave || busy),
        onPress: runSave,
      }}
      alwaysOnFooter={onSave
        ? <Button className="drawer:hidden" onClick={onClose}>{cancelLabel ?? t("common.cancel")}</Button>
        : <Button look="primary" type="submit" form={formId}>{t("common.done")}</Button>}
      footer={onSave && (
        <Button className="min-w-0 shrink" look="primary" type="submit" form={formId} disabled={!canSave} busy={busy} busyLabel={busyLabel}>{saveLabel}</Button>
      )}
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-3 drawer:gap-4">
        {children}
        <Problem>{error}</Problem>
      </form>
    </Dialog>
  );
}

function NativeFormDialog({ title, description, saveLabel, cancelLabel, nativeForm, onClose }: {
  title: string;
  description?: string;
  saveLabel?: string;
  cancelLabel?: string;
  nativeForm: NativeForm;
  onClose: () => void;
}) {
  const offReason = useOffReason();
  const asked = useEffectEvent(() => ({ fields: nativeForm.fields, requireChange: nativeForm.requireChange }));
  const submitted = useEffectEvent((values: Record<string, string>) => offReason ?? nativeForm.onSubmit?.(values));
  const answered = useEffectEvent((saved: Record<string, string> | null) => {
    if (saved) nativeForm.onSaved?.(saved);
    onClose();
  });

  useEffect(() => {
    const dialogs = systemDialogs();
    if (!dialogs) return;
    let alive = true;
    void dialogs.form({
      title,
      description,
      saveLabel,
      cancelLabel,
      ...asked(),
      onSubmit: (values) => submitted(values),
    }).then((result) => {
      if (alive) answered(result.saved ? result.values : null);
    });
    return () => {
      alive = false;
      dialogs.dismissForm?.();
    };
  }, [title, description, saveLabel, cancelLabel]);

  return null;
}

export function FormField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 drawer:gap-1.5">
      <span className={FIELD_LABEL}>{label}</span>
      {children}
    </label>
  );
}
