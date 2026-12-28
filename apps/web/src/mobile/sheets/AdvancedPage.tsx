import { useState } from "react";
import { Bot, Bug, ChartColumn, Hourglass, Layers, ListChecks, SlidersHorizontal, SquareTerminal, Sparkles, Square, Timer, type GlyphIcon } from "../../icons";
import { t } from "@/lib/i18n";
import { SwitchRow } from "@/components/molecules/ControlRows";
import { FoldRow } from "@/components/molecules/Fold";
import { RowIcon } from "@/components/molecules/Row";
import { Card, PanelSections } from "@/components/molecules/RowGroup";
import { useAdvancedSwitches } from "@/components/organisms/settings/AdvancedSettings";
import type { AdvancedFeatureKey } from "../../../../../packages/shared/advanced-features";
import { Sheet } from "../Sheet";

const ICONS: Partial<Record<AdvancedFeatureKey, GlyphIcon>> = {
  advancedSteps: Layers, threadSteps: Bot, advancedModelName: Sparkles, advancedTurnUsage: ChartColumn, advancedTurnTiming: Timer,
  advancedStopStep: Square, advancedStopInComposer: Hourglass, advancedTrace: Bug, acpPlanLines: ListChecks, oneControlTool: Timer,
};

export function AdvancedPage({ onClose }: { onClose: () => void }) {
  const { error, master, toggleMaster, groups } = useAdvancedSwitches();
  const [developerOpen, setDeveloperOpen] = useState(false);
  const switches = (group: (typeof groups)[number]) => group.rows.map((row) => (
    <SwitchRow wholeRow key={row.key} icon={ICONS[row.key]} title={row.title} hint={row.hint} checked={row.on} onChange={row.toggle} data-advanced-switch={row.key} />
  ));
  return (
    <Sheet open onClose={onClose} title={t("settings.pane.advanced")}>
      <PanelSections className="gap-7 px-4 pb-6">
        <Card footnote={error && <span role="alert" className="text-danger">{error}</span>}>
          <SwitchRow wholeRow icon={SlidersHorizontal} title={t("settings.advancedMode.title")} hint={t("settings.advancedMode.subtitle")}
            checked={master} onChange={toggleMaster} data-advanced-switch="advancedMode" />
        </Card>
        {groups.map((group) => group.id === "developer" ? (
          <Card key={group.id}>
            <FoldRow title={group.label} leading={<RowIcon icon={SquareTerminal} />} open={developerOpen} onToggle={() => setDeveloperOpen(!developerOpen)} keepMounted>{switches(group)}</FoldRow>
          </Card>
        ) : <Card key={group.id} label={group.label}>{switches(group)}</Card>)}
      </PanelSections>
    </Sheet>
  );
}
