import { t } from "@/lib/i18n";
import { canCheckSteps, modeOptions, rulesAreOff, rulesRest } from "@/lib/permission-settings";
import { useCheckIn } from "@/state/server-data/check-in";
import { useStore } from "@/state/store";
import { permissionModeOf } from "../../../../../../packages/shared/permissions";
import { AdminOnly } from "@/components/organisms/settings/AdminOnly";
import { useConfigSave } from "@/components/organisms/settings/AppSettingsRows";
import { ModelOrAutomatic, useModelOrAutomatic } from "@/components/organisms/model-picker/ModelOrAutomatic";
import { ComputersGroup } from "./PermissionComputers";
import { RuleLists } from "./PermissionRuleLists";
import { ItemRow } from "@/components/molecules/Row";
import { Card } from "@/components/molecules/RowGroup";
import { Dropdown } from "@/components/molecules/Dropdown";

export function PermissionsPane() {
  const { state } = useStore();
  const saved = state.config?.permissions;
  const mode = permissionModeOf(saved?.mode);
  const { status: checkIn } = useCheckIn();
  const modeSave = useConfigSave("permissionMode.error"), checkingSave = useConfigSave("permissionMode.error");
  const saving = modeSave.saving || checkingSave.saving;
  const checkingModel = saved?.checkingModel ?? null;
  const { account } = useModelOrAutomatic(checkingModel);
  return (
    <AdminOnly>
      <Card label={t("permissionMode.group")} data-settings-block="permissions">
        <ItemRow title={t("permissionMode.title")} hint={t(`permissionMode.${mode}.hint`)} error={modeSave.error}>
          <Dropdown
            value={mode}
            disabled={saving}
            label={t("permissionMode.title")}
            data-settings-select="permission-mode"
            listClassName="w-[420px] max-w-[calc(100vw-16px)]"
            options={modeOptions()}
            onValueChange={(next) => void modeSave.save({ permissions: { mode: next } })}
          />
        </ItemRow>
        <ItemRow
          title={t("permissionMode.checkingModel")}
          hint={account ? t("permissionMode.checkingModel.fixedHint", { account }) : t("permissionMode.checkingModel.hint")}
          error={checkingSave.error}
        >
          <ModelOrAutomatic
            picked={checkingModel}
            isOffered={canCheckSteps}
            automaticHint={t("permissionMode.checkingModel.automatic.hint")}
            label={t("permissionMode.checkingModel")}
            disabled={saving}
            onPick={(picked) => void checkingSave.save({ permissions: { checkingModel: picked } })}
          />
        </ItemRow>
      </Card>
      {mode !== "auto" && <p role="note" data-permission-rules-rest="" className="-mt-[18px] -mb-1 px-3 text-label tracking-[0.015em] text-warning">{rulesRest(mode)}</p>}
      <RuleLists resting={rulesAreOff(mode, checkIn.enabled)} />
      <ComputersGroup />
    </AdminOnly>
  );
}
