import { useState } from "react";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { nextRename, selectName } from "@/lib/rename";
import { useDesignSaves } from "@/state/server-data/designs";
import type { DesignSummary } from "../../../../../../packages/shared/design/design";
import { TextField } from "@/components/atoms/TextField";
import { FormDialog, FormField } from "@/components/molecules/FormDialog";
import { ConfirmDialog } from "@/components/molecules/ConfirmDialog";
import { Problem } from "@/components/molecules/Problem";

const IDLE = { busy: false, error: "" };

export function RenameDesign({ botId, design, onClose }: { botId: string; design: DesignSummary; onClose: () => void }) {
  const saves = useDesignSaves(botId);
  const [name, setName] = useState(design.name);
  const [{ busy, error }, setAsked] = useState(IDLE);
  const save = async () => {
    const next = nextRename(design.name, name);
    if (!next) return onClose();
    setAsked({ busy: true, error: "" });
    try {
      await saves.rename(design.id, next);
      onClose();
    } catch (reason) {
      setAsked({ busy: false, error: friendlyError(reason, t("design.rename.failed")) });
    }
  };
  return (
    <FormDialog data-panel-modal="rename-design" title={t("design.rename.title")} canSave={Boolean(name.trim())} busy={busy} error={error} onSave={save} onClose={onClose}>
      <FormField label={t("design.rename.name")}>
        <TextField autoFocus dir="auto" value={name} maxLength={120} onFocus={(event) => selectName(event.currentTarget)} onValueChange={setName} />
      </FormField>
    </FormDialog>
  );
}

export function DeleteDesign({ botId, design, onClose }: { botId: string; design: DesignSummary | null; onClose: () => void }) {
  const saves = useDesignSaves(botId);
  const [{ busy, error }, setAsked] = useState(IDLE);
  const close = () => {
    setAsked(IDLE);
    onClose();
  };
  const remove = async ({ id }: DesignSummary) => {
    setAsked({ busy: true, error: "" });
    try {
      await saves.remove(id);
      close();
    } catch (reason) {
      setAsked({ busy: false, error: friendlyError(reason, t("design.delete.failed")) });
    }
  };
  return (
    <ConfirmDialog
      open={design !== null}
      title={t("design.delete.title")}
      body={<div className="break-words">{t("design.delete.body", { name: design?.name ?? "" })}<Problem at="sentence" className="mt-2 block">{error}</Problem></div>}
      confirmLabel={t("common.delete")}
      pending={busy}
      onCancel={close}
      onConfirm={() => { if (design) void remove(design); }}
    />
  );
}
