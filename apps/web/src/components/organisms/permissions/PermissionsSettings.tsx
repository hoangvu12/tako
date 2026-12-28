import { t } from "@/lib/i18n";
import { AUTOMATIC, checkingModelOptions, checkingModelValue, modeOptions } from "@/lib/permission-settings";
import { useStore } from "@/state/store";
import { permissionModeOf, type PermissionMode } from "../../../../../../packages/shared/permissions";
import { AdminOnly } from "@/components/organisms/settings/AdminOnly";
import { useConfigSave } from "@/components/organisms/settings/AppSettingsRows";
import { ComputersGroup } from "./PermissionComputers";
import { RuleLists } from "./PermissionRuleLists";
import { SettingRow, SettingsGroup, SettingsRows } from "@/components/molecules/SettingsPrimitives";
import { SettingsSelect, type SettingsSelectOption } from "@/components/atoms/SettingsSelect";

export function PermissionsPane() {
  const { state } = useStore();
  const saved = state.config?.permissions;
  const mode = permissionModeOf(saved?.mode);
  const { saving, save, message } = useConfigSave("permissionMode.error");
  const models = checkingModelOptions(state.instances, saved?.checkingModel);
  const fixed = models.find((option) => option.value === checkingModelValue(saved?.checkingModel));
  const sameNameTwice = (label: string) => models.filter((option) => option.label === label).length > 1;
  const modelChoices: SettingsSelectOption[] = [
    { value: AUTOMATIC, label: t("permissionMode.checkingModel.automatic"), hint: t("permissionMode.checkingModel.automatic.hint") },
    ...models.map((option, index) => ({
      value: option.value,
      label: option.label,
      ...(sameNameTwice(option.label) ? { note: option.account } : {}),
      ...(index === 0 ? { startsGroup: { label: t("permissionMode.checkingModel.alwaysUse") } } : {}),
    })),
  ];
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
            subtitle={fixed ? t("permissionMode.checkingModel.fixedHint", { account: fixed.account }) : t("permissionMode.checkingModel.hint")}
          >
            <SettingsSelect
              value={fixed?.value ?? AUTOMATIC}
              disabled={saving}
              aria-label={t("permissionMode.checkingModel")}
              data-settings-select="checking-model"
              menuClassName="w-[300px] max-w-[calc(100vw-16px)]"
              options={modelChoices}
              onChange={(event) => void save({ permissions: { checkingModel: models.find((option) => option.value === event.target.value)?.choice ?? null } })}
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
