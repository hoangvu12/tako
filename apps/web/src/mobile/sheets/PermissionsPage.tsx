import { useCallback, useEffect, useState } from "react";

import { useConfigSave } from "@/components/organisms/settings/AppSettingsRows";
import { ModelOrAutomatic, useModelOrAutomatic } from "@/components/organisms/model-picker/ModelOrAutomatic";
import { InstanceProviderMark } from "@/components/atoms/icons/ProviderIcons";
import { Pressable } from "@/components/atoms/Pressable";
import { computerMayOptions, stateOfComputer } from "@/lib/computer-use";
import { useComputerChoice } from "@/state/server-data/computer-use";
import { useDevices } from "@/state/server-data/devices";
import { t } from "@/lib/i18n";
import { canCheckSteps, modeOptions } from "@/lib/permission-settings";
import { modelNameBesideLogo } from "@/lib/simple-model-menu";
import { useStore } from "@/state/store";
import type { WireDevice } from "../../../../../packages/shared/device-link";
import { permissionModeOf } from "../../../../../packages/shared/permissions";
import { closesOnBack } from "../back-layers";
import { Sheet } from "../Sheet";
import { PhoneRuleLists } from "./PermissionRuleLists";
import { ItemRow, NavRow, rowArrowCls, rowCls, RowText, RowValue } from "@/components/molecules/Row";
import { Card, PanelSections } from "@/components/molecules/RowGroup";
import { ChevronRight } from "../../icons";
import { cn } from "@/lib/cn";
import { PickList } from "./PickList";

type Picking = "mode" | { computer: string };

function ComputerRow({ device, onPick }: { device: WireDevice; onPick: () => void }) {
  const view = useComputerChoice(device).value;
  const row = { title: device.name, hint: stateOfComputer(device, view) };
  return view?.may ? <NavRow {...row} value={t(`permissionComputers.${view.may}`)} onClick={onPick} /> : <ItemRow {...row} />;
}

function ComputerChoices({ device }: { device: WireDevice }) {
  const { value: view, change, notChanged } = useComputerChoice(device);
  return (
    <PickList label={device.name} picked={view?.may ?? null} choices={computerMayOptions()} footnote={notChanged} onPick={(may) => void change(may)} />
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
  const problem = error && <span role="alert" className="block text-danger">{error}</span>;
  return (
    <Sheet open onClose={onClose} back={picking ? back : undefined} title={title}>
      <div data-phone-permissions={computer ? "computer" : typeof picking === "string" ? picking : "page"} className="px-4 pb-6">
        {picking === "mode" && (
          <PickList label={title} picked={mode} choices={modeOptions()} footnote={problem} onPick={(next) => void save({ permissions: { mode: next } })} />
        )}
        {computer && <ComputerChoices device={computer} />}
        {!picking && <PanelSections className="gap-7">
          <Card label={t("permissionMode.group")} footnote={<>
            {problem}
            {mode !== "auto" && <span role="note" data-permission-rules-rest="" className="block text-warning">{t("permissionMode.rules.onlyAuto")}</span>}
          </>}>
            <NavRow title={t("permissionMode.title")} hint={t(`permissionMode.${mode}.hint`)} value={t(`permissionMode.${mode}`)} onClick={() => setPicking("mode")} />
            <ModelOrAutomatic
              picked={checkingModel}
              isOffered={canCheckSteps}
              automaticHint={t("permissionMode.checkingModel.automatic.hint")}
              label={t("permissionMode.checkingModel")}
              onPick={(picked) => void save({ permissions: { checkingModel: picked } })}
              row={(button) => (
                <Pressable {...button} className={cn(rowCls, "w-full text-start")}>
                  <RowText title={t("permissionMode.checkingModel")} hint={account} />
                  <RowValue value={checkingModel && instance ? (
                    <span className="flex items-center gap-1.5 whitespace-normal leading-5 [&>svg]:shrink-0">
                      <InstanceProviderMark instance={instance} size={14} />
                      <span className="min-w-0 wrap-break-word">{modelNameBesideLogo(instance, checkingModel.model)}</span>
                    </span>
                  ) : name} />
                  <ChevronRight aria-hidden size={14} className={rowArrowCls} />
                </Pressable>
              )}
            />
          </Card>
          <PhoneRuleLists resting={mode !== "auto"} />
          {devices.length > 0 && (
            <Card label={t("permissionComputers.title")} hint={t("permissionComputers.hint")}>
              {devices.map((device) => <ComputerRow key={device.id} device={device} onPick={() => setPicking({ computer: device.id })} />)}
            </Card>
          )}
        </PanelSections>}
      </div>
    </Sheet>
  );
}
