import { useState, type ReactNode } from "react";
import { Bot, Bug, ChartColumn, Hourglass, Layers, ListChecks, SlidersHorizontal, SquareTerminal, Sparkles, Square, Timer } from "../../icons";
import { t } from "@/lib/i18n";
import { useAdvancedSwitches } from "@/components/AdvancedSettings";
import type { AdvancedFeatureKey } from "../../../../../packages/shared/advanced-features";
import { Sheet } from "../Sheet";
import { SettingsRow, SettingsSection, SettingsSwitch } from "./SettingsRow";

const ICONS: Partial<Record<AdvancedFeatureKey, ReactNode>> = {
  advancedSteps: <Layers />, threadSteps: <Bot />, advancedModelName: <Sparkles />, advancedTurnUsage: <ChartColumn />, advancedTurnTiming: <Timer />,
  advancedStopStep: <Square />, advancedStopInComposer: <Hourglass />, advancedTrace: <Bug />, acpPlanLines: <ListChecks />,
};

/** The phone's Settings > Advanced: the desktop tab's switches, which follow the person to every place of theirs. */
export function AdvancedPage({ onClose }: { onClose: () => void }) {
  const { error, master, toggleMaster, groups } = useAdvancedSwitches();
  const [developerOpen, setDeveloperOpen] = useState(false);
  const switches = (group: (typeof groups)[number]) => group.rows.map((row) => (
    <SettingsSwitch key={row.key} icon={ICONS[row.key]} label={row.title} detail={row.hint} checked={row.on}
      onChange={row.toggle} data-advanced-switch={row.key} />
  ));
  return (
    <Sheet open onClose={onClose} title={t("settings.pane.advanced")}>
      <div className="flex flex-col pb-6">
        <SettingsSection card hint={error ? <span role="alert" className="text-danger">{error}</span> : undefined}>
          <SettingsSwitch icon={<SlidersHorizontal />} label={t("settings.advancedMode.title")} detail={t("settings.advancedMode.subtitle")}
            checked={master} onChange={toggleMaster} data-advanced-switch="advancedMode" />
        </SettingsSection>
        {groups.map((group) => group.id === "developer" ? (
          <SettingsSection key={group.id} card>
            <SettingsRow icon={<SquareTerminal />} label={group.label} expanded={developerOpen} onClick={() => setDeveloperOpen(!developerOpen)} />
            <div className="settings-fold -mt-[2px] bg-transparent!" data-open={developerOpen ? "" : undefined} inert={!developerOpen}>
              <div><div className="flex flex-col gap-[2px] pt-[2px] *:bg-menu">{switches(group)}</div></div>
            </div>
          </SettingsSection>
        ) : <SettingsSection key={group.id} card title={group.label}>{switches(group)}</SettingsSection>)}
      </div>
    </Sheet>
  );
}
