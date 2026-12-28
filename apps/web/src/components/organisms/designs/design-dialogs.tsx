import { useState } from "react";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { nextRename } from "@/lib/rename";
import { useDesignSaves } from "@/state/server-data/designs";
import type { DesignSummary } from "../../../../../../packages/shared/design/design";
import { FormDialog, FormField } from "@/components/molecules/ListRows";
import { ConfirmDialog } from "@/components/molecules/ConfirmDialog";
import { textFieldCls } from "@/components/molecules/GrokDialog";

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
        <input autoFocus dir="auto" value={name} maxLength={120} onFocus={(event) => event.target.select()} onChange={(event) => setName(event.target.value)} className={textFieldCls} />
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
      body={<div className="break-words">{t("design.delete.body", { name: design?.name ?? "" })}{error && <span role="alert" className="mt-2 block text-danger">{error}</span>}</div>}
      confirmLabel={t("common.delete")}
      pending={busy}
      onCancel={close}
      onConfirm={() => { if (design) void remove(design); }}
    />
  );
}
