import { useState } from "react";
import { clearFrames, screenLabels, toggleMeter, useMeterEnabled, useSlowFrames } from "@/components/organisms/app-frame/FrameMeter";
import { api, useStore, type ConfigStatus } from "@/state/store";
import { advancedFeature, advancedModeEnabled } from "@/lib/feature-flags";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import type { LocaleKey } from "@/locales";
import { ADVANCED_FEATURES, advancedModePatch, type AdvancedFeatureKey, type AdvancedGroup } from "../../../../../../packages/shared/advanced-features";
import { Button } from "@/components/atoms/Button";
import { Switch } from "@/components/atoms/Switch";
import { ItemRow, RowMark } from "@/components/molecules/Row";
import { FoldRow, FoldSection } from "@/components/molecules/Fold";
import { Card, RowSection, Rows } from "@/components/molecules/RowGroup";
import type { IconName } from "@/components/atoms/icons/Icon";

const GROUPS: ReadonlyArray<{ id: AdvancedGroup; label: LocaleKey }> = [
  { id: "see", label: "settings.advancedTab.group.see" },
  { id: "controls", label: "settings.advancedTab.group.controls" },
  { id: "developer", label: "settings.advancedTab.group.developer" },
];

const ROWS: Record<AdvancedFeatureKey, { icon: IconName; title: LocaleKey; hint: LocaleKey }> = {
  advancedSteps: { icon: "laptop", title: "settings.advancedTab.steps", hint: "settings.advancedTab.steps.hint" },
  threadSteps: { icon: "robot", title: "settings.advancedTab.threadSteps", hint: "settings.advancedTab.threadSteps.hint" },
  advancedModelName: { icon: "sparkle", title: "settings.advancedTab.model", hint: "settings.advancedTab.model.hint" },
  advancedTurnUsage: { icon: "gauge", title: "settings.advancedTab.usage", hint: "settings.advancedTab.usage.hint" },
  advancedTurnTiming: { icon: "clock", title: "settings.advancedTab.timing", hint: "settings.advancedTab.timing.hint" },
  advancedStopStep: { icon: "lightning", title: "settings.advancedTab.stopStep", hint: "settings.advancedTab.stopStep.hint" },
  advancedStopInComposer: { icon: "device-mobile", title: "settings.advancedTab.stopButton", hint: "settings.advancedTab.stopButton.hint" },
  oneControlTool: { icon: "timer", title: "settings.advancedTab.quicker", hint: "settings.advancedTab.quicker.hint" },
  advancedTrace: { icon: "server", title: "settings.advancedTab.trace", hint: "settings.advancedTab.trace.hint" },
  acpPlanLines: { icon: "chat-bubbles", title: "settings.advancedTab.plans", hint: "settings.advancedTab.plans.hint" },
};

export function useAdvancedSwitches() {
  const { state, dispatch } = useStore();
  const [error, setError] = useState("");
  const config = state.config;
  const save = async (features: Record<string, boolean>) => {
    setError("");
    try {
      const next: ConfigStatus = await api("/api/config", { method: "PATCH", body: JSON.stringify({ features }) });
      dispatch({ type: "configStatus", config: next });
      const kept = next.features as Record<string, unknown> | undefined;
      const isDroppedByAnOlderServer = Object.entries(features).some(([key, on]) => kept?.[key] !== on);
      if (isDroppedByAnOlderServer) setError(t("settings.advancedTab.serverBehind"));
    } catch (cause) {
      setError(friendlyError(cause, t("settings.advancedTab.error")));
    }
  };
  const master = advancedModeEnabled(config);
  const groups = GROUPS.map((group) => ({
    id: group.id,
    label: t(group.label),
    rows: ADVANCED_FEATURES.filter((feature) => feature.group === group.id).flatMap((feature) => {
      const row = ROWS[feature.key];
      const on = advancedFeature(config, feature.key);
      const needed = feature.needs && ROWS[feature.needs];
      return [{
        key: feature.key, icon: row.icon, title: t(row.title), on,
        hint: needed ? `${t(row.hint)} ${t("settings.advancedTab.needs", { name: t(needed.title) })}` : t(row.hint),
        toggle: () => save(!on && feature.needs ? { [feature.key]: true, [feature.needs]: true } : { [feature.key]: !on }),
      }];
    }),
  }));
  return { error, master, toggleMaster: () => save(advancedModePatch(!master)), groups };
}

function FrameSettings() {
  const enabled = useMeterEnabled();
  const frames = useSlowFrames();
  return (
    <>
      <ItemRow icon="gauge" title={t("settings.frameMeter")} hint={t("settings.frameMeter.hint")}>
        <Switch checked={enabled} aria-label={t("settings.frameMeter")} data-frame-switch="" onCheckedChange={toggleMeter} />
      </ItemRow>
      {enabled && frames.length > 0 && (
        <FoldRow title={t("settings.frameMeter.slow")} value={String(frames.length)} leading={<RowMark>{null}</RowMark>}>
          <div className="flex flex-col items-start gap-1 pe-(--row-x) pb-(--row-y) ps-[calc(var(--row-x)+24px+var(--row-gap))] text-label text-ink">
            <Button size="row" data-clear-frames="" onClick={clearFrames}>{t("settings.frameMeter.clear")}</Button>
            <ol className="m-0 max-h-48 w-full list-none overflow-y-auto p-0 tabular-nums">
              {frames.map((frame, i) => <li key={`${frame.at}-${i}`} className="flex flex-wrap items-baseline gap-x-3 py-1.5">
                <time className="text-ink-secondary">{new Date(frame.at).toLocaleTimeString()}</time>
                <span className="font-medium">{frame.ms} ms</span>
                <span>{t(screenLabels[frame.screen])}</span>
                <span>{frame.trigger}</span>
                <span className="basis-full text-ink-secondary">{t("settings.frameMeter.split", { script: frame.script, layout: frame.layout })}</span>
                {frame.source && <span className="break-all text-ink-secondary">{frame.source}</span>}
              </li>)}
            </ol>
          </div>
        </FoldRow>
      )}
    </>
  );
}

export function AdvancedSwitches() {
  const { error, master, toggleMaster, groups } = useAdvancedSwitches();
  const [developer, setDeveloper] = useState(false);
  return (
    <>
      <Card data-settings-block="advanced">
        <ItemRow icon="sliders" title={t("settings.advancedMode.title")} hint={t("settings.advancedMode.subtitle")} error={error}>
          <Switch checked={master} aria-label={t("settings.advancedMode.title")} data-advanced-switch="advancedMode" onCheckedChange={toggleMaster} />
        </ItemRow>
      </Card>
      {groups.map(({ id, label, rows }) => {
        const switches = (
          <Rows>
            {id === "developer" && developer && <FrameSettings />}
            {rows.map((row) => (
              <ItemRow key={row.key} icon={row.icon} title={row.title} hint={row.hint}>
                <Switch checked={row.on} aria-label={row.title} data-advanced-switch={row.key} onCheckedChange={row.toggle} />
              </ItemRow>
            ))}
          </Rows>
        );
        return id === "developer"
          ? <FoldSection key={id} title={label} hint={t("settings.advancedTab.group.developer.hint")} open={developer} onToggle={() => setDeveloper(!developer)}>{switches}</FoldSection>
          : <RowSection key={id} label={label} data-settings-block={`advanced-${id}`}>{switches}</RowSection>;
      })}
    </>
  );
}
