import { useId, type FormEvent, type ReactNode } from "react";
import { t } from "@/lib/i18n";
import { Button } from "@/components/atoms/Button";
import { Dialog } from "./Dialog";
import { FIELD_LABEL } from "@/components/atoms/field-look";
import { Problem } from "./Problem";

export function FormDialog({ title, description, saveLabel = t("common.save"), busyLabel, cancelLabel, canSave = true, busy = false, error, onSave, onClose, children, ...rest }: {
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
  children: ReactNode;
  [hook: `data-${string}`]: string | undefined;
}) {
  const formId = useId();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!onSave) onClose();
    else if (canSave && !busy) void onSave();
  };
  return (
    <Dialog
      {...rest}
      title={title}
      description={description}
      onClose={onClose}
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

export function FormField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 drawer:gap-1.5">
      <span className={FIELD_LABEL}>{label}</span>
      {children}
    </label>
  );
}
