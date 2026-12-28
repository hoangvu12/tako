import { useCallback, useEffect, useState } from "react";

import { useConfigSave } from "@/components/organisms/settings/AppSettingsRows";
import { computerMayOptions, stateOfComputer } from "@/lib/computer-use";
import { useComputerChoice } from "@/state/server-data/computer-use";
import { useDevices } from "@/state/server-data/devices";
import { t } from "@/lib/i18n";
import { checkingModelOptions, checkingModelValue, modeOptions } from "@/lib/permission-settings";
import { useStore } from "@/state/store";
import type { WireDevice } from "../../../../../packages/shared/device-link";
import { permissionModeOf } from "../../../../../packages/shared/permissions";
import { Check } from "../../icons";
import { haptic } from "../haptics";
import { closesOnBack, Sheet } from "../Sheet";
import { PhoneRuleLists } from "./PermissionRuleLists";
import { SettingsRow, SettingsSection } from "./SettingsRow";

type Picking = "mode" | "model" | { computer: string };

function Choice({ label, hint, note, picked, onPick }: { label: string; hint?: string; note?: string; picked: boolean; onPick: () => void }) {
  return (
    <button type="button" aria-pressed={picked} onClick={() => { haptic("pick"); onPick(); }} className="mobile-row flex min-h-[52px] w-full items-center gap-3 px-4 py-3 text-left text-ink">
      <span className="min-w-0 flex-1">
        <span className="block text-[16px] font-medium leading-[22px]">{label}</span>
        {hint && <span className="block text-[14px] leading-5 text-ink-secondary">{hint}</span>}
      </span>
      {note && <span className="max-w-[40%] shrink-0 truncate text-[15px] text-ink-secondary">{note}</span>}
      {picked && <Check aria-hidden size={20} className="shrink-0" />}
    </button>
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
  const { save, message } = useConfigSave("permissionMode.error");
  const saved = state.config?.permissions;
  const mode = permissionModeOf(saved?.mode);
  const models = checkingModelOptions(state.instances, saved?.checkingModel);
  const fixed = models.find((option) => option.value === checkingModelValue(saved?.checkingModel));
  const sameNameTwice = (label: string) => models.filter((option) => option.label === label).length > 1;
  const devices = useDevices().value?.devices ?? [];
  const computer = typeof picking === "object" ? devices.find(({ id }) => id === picking?.computer) : undefined;
  const title = picking === "mode" ? t("permissionMode.title") : picking === "model" ? t("permissionMode.checkingModel") : computer?.name ?? t("settings.pane.permissions");
  return (
    <Sheet open onClose={onClose} back={picking ? back : undefined} title={title}>
      <div data-phone-permissions={computer ? "computer" : typeof picking === "string" ? picking : "page"} className="flex flex-col pb-6">
        {picking === "mode" && (
          <SettingsSection card hint={message ?? undefined}>
            {modeOptions().map((option) => <Choice key={option.value} label={option.label} hint={option.hint} picked={option.value === mode} onPick={() => void save({ permissions: { mode: option.value } })} />)}
          </SettingsSection>
        )}
        {picking === "model" && <>
          <SettingsSection card hint={message ?? undefined}>
            <Choice label={t("permissionMode.checkingModel.automatic")} hint={t("permissionMode.checkingModel.automatic.hint")} picked={!fixed} onPick={() => void save({ permissions: { checkingModel: null } })} />
          </SettingsSection>
          {models.length > 0 && (
            <SettingsSection card title={t("permissionMode.checkingModel.alwaysUse")}>
              {models.map((option) => <Choice key={option.value} label={option.label} note={sameNameTwice(option.label) ? option.account : undefined} picked={option.value === fixed?.value} onPick={() => void save({ permissions: { checkingModel: option.choice } })} />)}
            </SettingsSection>
          )}
        </>}
        {computer && <ComputerChoices device={computer} />}
        {!picking && <>
          <SettingsSection card title={t("permissionMode.group")}>
            <SettingsRow label={t("permissionMode.title")} detail={t(`permissionMode.${mode}.hint`)} value={t(`permissionMode.${mode}`)} onClick={() => setPicking("mode")} />
            <SettingsRow label={t("permissionMode.checkingModel")} detail={fixed ? t("permissionMode.checkingModel.fixedHint", { account: fixed.account }) : undefined}
              value={fixed?.label ?? t("permissionMode.checkingModel.automatic")} onClick={() => setPicking("model")} />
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
