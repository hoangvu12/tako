import { t } from "@/lib/i18n";
import { canCheckSteps, modeOptions } from "@/lib/permission-settings";
import { useStore } from "@/state/store";
import { permissionModeOf, type PermissionMode } from "../../../../../../packages/shared/permissions";
import { AdminOnly } from "@/components/organisms/settings/AdminOnly";
import { useConfigSave } from "@/components/organisms/settings/AppSettingsRows";
import { ModelOrAutomatic, useModelOrAutomatic } from "@/components/organisms/model-picker/ModelOrAutomatic";
import { ComputersGroup } from "./PermissionComputers";
import { RuleLists } from "./PermissionRuleLists";
import { SettingRow, SettingsGroup, SettingsRows } from "@/components/molecules/SettingsPrimitives";
import { SettingsSelect } from "@/components/atoms/SettingsSelect";

export function PermissionsPane() {
  const { state } = useStore();
  const saved = state.config?.permissions;
  const mode = permissionModeOf(saved?.mode);
  const { saving, save, message } = useConfigSave("permissionMode.error");
  const checkingModel = saved?.checkingModel ?? null;
  const { account } = useModelOrAutomatic(checkingModel);
  return (
    <AdminOnly>
      <SettingsGroup label={t("permissionMode.group")} block="permissions">
        <SettingsRows>
          <SettingRow title={t("permissionMode.title")} subtitle={t(`permissionMode.${mode}.hint`)} message={message}>
            <SettingsSelect
              value={mode}
              disabled={saving}
              aria-label={t("permissionMode.title")}
              data-settings-select="permission-mode"
              menuClassName="w-[420px] max-w-[calc(100vw-16px)]"
              options={modeOptions()}
              onChange={(event) => void save({ permissions: { mode: event.target.value as PermissionMode } })}
            />
          </SettingRow>
          <SettingRow
            title={t("permissionMode.checkingModel")}
            subtitle={account ? t("permissionMode.checkingModel.fixedHint", { account }) : t("permissionMode.checkingModel.hint")}
          >
            <ModelOrAutomatic
              picked={checkingModel}
              isOffered={canCheckSteps}
              automaticHint={t("permissionMode.checkingModel.automatic.hint")}
              label={t("permissionMode.checkingModel")}
              disabled={saving}
              onPick={(picked) => void save({ permissions: { checkingModel: picked } })}
            />
          </SettingRow>
        </SettingsRows>
      </SettingsGroup>
      {mode !== "auto" && <p role="note" data-permission-rules-rest="" className="-mt-[18px] -mb-1 px-3 text-[13px] leading-[18px] tracking-[0.015em] text-warning">{t("permissionMode.rules.onlyAuto")}</p>}
      <RuleLists resting={mode !== "auto"} />
      <ComputersGroup />
    </AdminOnly>
  );
}
