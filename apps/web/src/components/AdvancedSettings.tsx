import { useState } from "react";
import { clearFrames, screenLabels, toggleMeter, useMeterEnabled, useSlowFrames } from "./FrameMeter";
import { api, useStore, type ConfigStatus } from "@/state/store";
import { advancedFeature, advancedModeEnabled } from "@/lib/feature-flags";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import type { LocaleKey } from "@/locales";
import { ADVANCED_FEATURES, advancedModePatch, type AdvancedFeatureKey, type AdvancedGroup } from "../../../../packages/shared/advanced-features";
import { SettingRow, SettingsFold, SettingsGroup, SettingsRows, Switch } from "./SettingsPrimitives";
import type { IconName } from "./Icon";

const GROUPS: ReadonlyArray<{ id: AdvancedGroup; label: LocaleKey }> = [
  { id: "see", label: "settings.advancedTab.group.see" },
  { id: "controls", label: "settings.advancedTab.group.controls" },
  { id: "developer", label: "settings.advancedTab.group.developer" },
];

const ROWS: Partial<Record<AdvancedFeatureKey, { icon: IconName; title: LocaleKey; hint: LocaleKey }>> = {
  advancedSteps: { icon: "laptop", title: "settings.advancedTab.steps", hint: "settings.advancedTab.steps.hint" },
  threadSteps: { icon: "robot", title: "settings.advancedTab.threadSteps", hint: "settings.advancedTab.threadSteps.hint" },
  advancedModelName: { icon: "sparkle", title: "settings.advancedTab.model", hint: "settings.advancedTab.model.hint" },
  advancedTurnUsage: { icon: "gauge", title: "settings.advancedTab.usage", hint: "settings.advancedTab.usage.hint" },
  advancedTurnTiming: { icon: "clock", title: "settings.advancedTab.timing", hint: "settings.advancedTab.timing.hint" },
  advancedStopStep: { icon: "lightning", title: "settings.advancedTab.stopStep", hint: "settings.advancedTab.stopStep.hint" },
  advancedStopInComposer: { icon: "device-mobile", title: "settings.advancedTab.stopButton", hint: "settings.advancedTab.stopButton.hint" },
  advancedTrace: { icon: "server", title: "settings.advancedTab.trace", hint: "settings.advancedTab.trace.hint" },
  acpPlanLines: { icon: "chat-bubbles", title: "settings.advancedTab.plans", hint: "settings.advancedTab.plans.hint" },
};

/** The Advanced switches' state and saving, shared by the desktop's tab and the phone's page. */
export function useAdvancedSwitches() {
  const { state, dispatch } = useStore();
  const [error, setError] = useState("");
  const config = state.config;
  const save = async (features: Record<string, boolean>) => {
    setError("");
    try {
      const next: ConfigStatus = await api("/api/config", { method: "PATCH", body: JSON.stringify({ features }) });
      dispatch({ type: "configStatus", config: next });
      // this page is the desktop app's own build for every place; a place's older server drops keys it does not know
      const kept = next.features as Record<string, unknown> | undefined;
      if (Object.entries(features).some(([key, on]) => kept?.[key] !== on)) setError(t("settings.advancedTab.serverBehind"));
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
      if (!row) return [];
      const on = advancedFeature(config, feature.key);
      const needed = feature.needs && ROWS[feature.needs];
      // a piece that shows alongside another turns that one on with it
      return [{
        key: feature.key, icon: row.icon, title: t(row.title), on,
        hint: needed ? `${t(row.hint)} ${t("settings.advancedTab.needs", { name: t(needed.title) })}` : t(row.hint),
        toggle: () => void save(!on && feature.needs ? { [feature.key]: true, [feature.needs]: true } : { [feature.key]: !on }),
      }];
    }),
  }));
  return { error, master, toggleMaster: () => void save(advancedModePatch(!master)), groups };
}

function FrameSettings() {
  const enabled = useMeterEnabled();
  const frames = useSlowFrames();
  return <SettingRow icon="gauge" title={t("settings.frameMeter")} subtitle={t("settings.frameMeter.hint")} message={enabled && frames.length > 0 && (
    <details className="text-[13px] text-ink sm:ps-10">
      <summary className="cursor-pointer py-2">{t("settings.frameMeter.slow")} ({frames.length})</summary>
      <button type="button" className="ui-button mb-1" data-clear-frames="" onClick={clearFrames}>{t("settings.frameMeter.clear")}</button>
      <ol className="m-0 max-h-48 list-none overflow-y-auto p-0 tabular-nums">
        {frames.map((frame, i) => <li key={`${frame.at}-${i}`} className="flex flex-wrap items-baseline gap-x-3 py-1.5">
          <time className="text-ink-secondary">{new Date(frame.at).toLocaleTimeString()}</time>
          <span className="font-medium">{frame.ms} ms</span>
          <span>{t(screenLabels[frame.screen])}</span>
          <span>{frame.trigger}</span>
          <span className="basis-full text-ink-secondary">{t("settings.frameMeter.split", { script: frame.script, layout: frame.layout })}</span>
          {frame.source && <span className="break-all text-ink-secondary">{frame.source}</span>}
        </li>)}
      </ol>
    </details>
  )}>
    <Switch checked={enabled} aria-label={t("settings.frameMeter")} data-frame-switch="" onClick={toggleMeter} />
  </SettingRow>;
}

/** Settings > Advanced: the top switch that turns on the usual set, then each piece on its own. Off is normal mode. */
export function AdvancedSwitches() {
  const { error, master, toggleMaster, groups } = useAdvancedSwitches();
  const [developer, setDeveloper] = useState(false);
  const alert = error ? <p role="alert" className="text-danger">{error}</p> : null;
  return (
    <>
      <SettingsGroup block="advanced">
        <SettingsRows>
          <SettingRow icon="sliders" title={t("settings.advancedMode.title")} subtitle={t("settings.advancedMode.subtitle")} message={alert}>
            <Switch checked={master} aria-label={t("settings.advancedMode.title")} data-advanced-switch="advancedMode" onClick={toggleMaster} />
          </SettingRow>
        </SettingsRows>
      </SettingsGroup>
      {groups.map(({ id, label, rows }) => {
        const switches = (
          <SettingsRows>
            {id === "developer" && developer && <FrameSettings />}
            {rows.map((row) => (
              <SettingRow key={row.key} icon={row.icon} title={row.title} subtitle={row.hint}>
                <Switch checked={row.on} aria-label={row.title} data-advanced-switch={row.key} onClick={row.toggle} />
              </SettingRow>
            ))}
          </SettingsRows>
        );
        return id === "developer"
          ? <SettingsFold key={id} title={label} hint={t("settings.advancedTab.group.developer.hint")} open={developer} onToggle={() => setDeveloper(!developer)}>{switches}</SettingsFold>
          : <SettingsGroup key={id} label={label} block={`advanced-${id}`}>{switches}</SettingsGroup>;
      })}
    </>
  );
}
