import { useCallback, useEffect, useState } from "react";

import { Pressable } from "@/components/atoms/Pressable";
import { useConfigSave } from "@/components/organisms/settings/AppSettingsRows";
import { ModelOrAutomatic, useModelOrAutomatic } from "@/components/organisms/model-picker/ModelOrAutomatic";
import { InstanceProviderMark } from "@/components/atoms/icons/ProviderIcons";
import { computerMayOptions, stateOfComputer } from "@/lib/computer-use";
import { useComputerChoice } from "@/state/server-data/computer-use";
import { useDevices } from "@/state/server-data/devices";
import { t } from "@/lib/i18n";
import { canCheckSteps, modeOptions } from "@/lib/permission-settings";
import { modelNameBesideLogo } from "@/lib/simple-model-menu";
import { useStore } from "@/state/store";
import type { WireDevice } from "../../../../../packages/shared/device-link";
import { permissionModeOf } from "../../../../../packages/shared/permissions";
import { Check } from "../../icons";
import { haptic } from "../haptics";
import { closesOnBack } from "../back-layers";
import { Sheet } from "../Sheet";
import { PhoneRuleLists } from "./PermissionRuleLists";
import { PRESSABLE_SETTINGS_ROW, SettingsRow, SettingsRowFace, SettingsSection } from "./SettingsRow";

type Picking = "mode" | { computer: string };

function Choice({ label, hint, picked, onPick }: { label: string; hint?: string; picked: boolean; onPick: () => void }) {
  return (
    <Pressable aria-pressed={picked} onClick={() => { haptic("pick"); onPick(); }} className="mobile-row flex min-h-[52px] w-full items-center gap-3 px-4 py-3 text-left text-ink">
      <span className="min-w-0 flex-1">
        <span className="block text-[16px] font-medium leading-[22px]">{label}</span>
        {hint && <span className="block text-[14px] leading-5 text-ink-secondary">{hint}</span>}
      </span>
      {picked && <Check aria-hidden size={20} className="shrink-0" />}
    </Pressable>
  );
}

function ComputerRow({ device, onPick }: { device: WireDevice; onPick: () => void }) {
  const view = useComputerChoice(device).value;
  return <SettingsRow label={device.name} detail={stateOfComputer(device, view)} value={view?.may ? t(`permissionComputers.${view.may}`) : undefined} onClick={view?.may ? onPick : undefined} />;
}

function ComputerChoices({ device }: { device: WireDevice }) {
  const { value: view, change, notChanged } = useComputerChoice(device);
  return (
    <SettingsSection card hint={notChanged}>
      {computerMayOptions().map((option) => <Choice key={option.value} label={option.label} hint={option.hint} picked={option.value === view?.may} onPick={() => void change(option.value)} />)}
    </SettingsSection>
  );
}

export function PermissionsPage({ onClose }: { onClose: () => void }) {
  const { state } = useStore();
  const [picking, setPicking] = useState<Picking | null>(null);
  const back = useCallback(() => setPicking(null), []);
  useEffect(() => (picking ? closesOnBack(back) : undefined), [picking, back]);
  const { save, error } = useConfigSave("permissionMode.error");
  const saved = state.config?.permissions;
  const mode = permissionModeOf(saved?.mode);
  const checkingModel = saved?.checkingModel ?? null;
  const { instance, name, account } = useModelOrAutomatic(checkingModel);
  const devices = useDevices().value?.devices ?? [];
  const computer = typeof picking === "object" ? devices.find(({ id }) => id === picking?.computer) : undefined;
  const title = picking === "mode" ? t("permissionMode.title") : computer?.name ?? t("settings.pane.permissions");
  return (
    <Sheet open onClose={onClose} back={picking ? back : undefined} title={title}>
      <div data-phone-permissions={computer ? "computer" : typeof picking === "string" ? picking : "page"} className="flex flex-col pb-6">
        {picking === "mode" && (
          <SettingsSection card hint={error ? <span role="alert" className="text-danger">{error}</span> : undefined}>
            {modeOptions().map((option) => <Choice key={option.value} label={option.label} hint={option.hint} picked={option.value === mode} onPick={() => void save({ permissions: { mode: option.value } })} />)}
          </SettingsSection>
        )}
        {computer && <ComputerChoices device={computer} />}
        {!picking && <>
          <SettingsSection card title={t("permissionMode.group")} hint={error ? <span role="alert" className="text-danger">{error}</span> : undefined}>
            <SettingsRow label={t("permissionMode.title")} detail={t(`permissionMode.${mode}.hint`)} value={t(`permissionMode.${mode}`)} onClick={() => setPicking("mode")} />
            <ModelOrAutomatic
              picked={checkingModel}
              isOffered={canCheckSteps}
              automaticHint={t("permissionMode.checkingModel.automatic.hint")}
              label={t("permissionMode.checkingModel")}
              onPick={(picked) => void save({ permissions: { checkingModel: picked } })}
              className={PRESSABLE_SETTINGS_ROW}
            >
              <SettingsRowFace label={t("permissionMode.checkingModel")} detail={account} chevron
                value={checkingModel && instance ? (
                  <span className="flex items-center gap-1.5 whitespace-normal leading-5 [&>svg]:shrink-0">
                    <InstanceProviderMark instance={instance} size={14} />
                    <span className="min-w-0 wrap-break-word">{modelNameBesideLogo(instance, checkingModel.model)}</span>
                  </span>
                ) : name} />
            </ModelOrAutomatic>
          </SettingsSection>
          {mode !== "auto" && <p role="note" data-permission-rules-rest="" className="px-8 pt-2.5 text-[14px] leading-5 text-warning">{t("permissionMode.rules.onlyAuto")}</p>}
          <div className="mt-7"><PhoneRuleLists resting={mode !== "auto"} /></div>
          {devices.length > 0 && (
            <SettingsSection card title={t("permissionComputers.title")} subtitle={t("permissionComputers.hint")}>
              {devices.map((device) => <ComputerRow key={device.id} device={device} onPick={() => setPicking({ computer: device.id })} />)}
            </SettingsSection>
          )}
        </>}
      </div>
    </Sheet>
  );
}
