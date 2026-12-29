import { t } from "@/lib/i18n";
import { computerCapableEngine } from "@/lib/remote-desktop";
import { DEFAULT_MAX_PENDING_RUNS, MAX_PENDING_RUNS_LIMIT } from "../../../../../../packages/shared/webhooks";
import { webhookMaxPendingRunsInput, type WebhookTrigger } from "@/lib/webhooks";
import { useStore, type Bot } from "@/state/store";
import type { useAutomationActions } from "./actions";
import { Dropdown } from "@/components/molecules/Dropdown";
import { AddressButton } from "./RoutineSettings";
import { useOptimisticPick, type RowSaves } from "./routine-saves";
import { Rows } from "@/components/molecules/RowGroup";
import { ItemRow } from "@/components/molecules/Row";
import { SavedField } from "@/components/molecules/SavedFields";

export function WebhookSettings({ bot, webhook, saves, actions, onMoved }: {
  bot: Bot;
  webhook: WebhookTrigger;
  saves: RowSaves;
  actions: ReturnType<typeof useAutomationActions>;
  onMoved: (botId: string) => void;
}) {
  const { state } = useStore();
  const startsRuns = webhook.delivery !== "post";
  const [runOn, pickRunOn] = useOptimisticPick(webhook.runOn, (next) => saves.webhook("run-on", webhook.id, { runOn: next }));
  const cloudReady = Boolean(state.config?.vps?.configured && computerCapableEngine(state.instances, bot.modelSelection.instanceId)?.snapshot.state === "available");
  const saveLimit = (text: string) => {
    const maxPendingRuns = webhookMaxPendingRunsInput(text);
    if (maxPendingRuns === undefined) return saves.fail("limit", t("automations.editor.app.limitError", { max: MAX_PENDING_RUNS_LIMIT }));
    void saves.webhook("limit", webhook.id, { maxPendingRuns });
  };
  return (
    <Rows look="page" data-routine-card="settings" className="mt-4">
      <ItemRow data-routine-row="address" title={t("routines.address.term")} hint={t("automations.address.title")} error={actions.addressError}>
        <AddressButton actions={actions} offers={t("automations.address.copy")} onClick={() => void actions.copyAddress(webhook.id)} />
      </ItemRow>
      <ItemRow data-routine-row="bot" title={t("automations.editor.app.who")} error={saves.errors.bot}>
        <Dropdown label={t("automations.editor.app.who")} value={webhook.botId}
          options={state.bots.filter((one) => !one.hidden || one.id === webhook.botId).map(({ id, name }) => ({ value: id, label: name }))}
          onValueChange={(botId) => void saves.webhook("bot", webhook.id, { botId }).then((saved) => { if (saved) onMoved(botId); })} />
      </ItemRow>
      {startsRuns && <ItemRow data-routine-row="run-on" title={t("automations.editor.app.runOn")} error={saves.errors["run-on"]}>
        <Dropdown label={t("automations.editor.app.runOn")} value={runOn} onValueChange={pickRunOn}
          options={[{ value: "here", label: t("automations.editor.app.thisComputer") }, { value: "cloud", label: t("automations.editor.app.cloud"), disabled: !cloudReady && runOn !== "cloud" }]} />
      </ItemRow>}
      <ItemRow data-routine-row="events" title={t("automations.editor.app.events")} hint={t("automations.editor.app.eventsHelp")} error={saves.errors.events}>
        <SavedField aria-label={t("automations.editor.app.events")} placeholder="push, workflow_run" value={(webhook.eventTypes ?? []).join(", ")}
          onSave={(text) => void saves.webhook("events", webhook.id, { eventTypes: text.split(",").map((kind) => kind.trim()).filter(Boolean) })} className="w-[min(240px,45cqw)]" />
      </ItemRow>
      {startsRuns && <ItemRow data-routine-row="limit" title={t("automations.editor.app.limit")} hint={t("automations.editor.app.limitHelp", { count: DEFAULT_MAX_PENDING_RUNS })} error={saves.errors.limit}>
        <SavedField inputMode="numeric" aria-label={t("automations.editor.app.limit")} placeholder={String(DEFAULT_MAX_PENDING_RUNS)}
          value={webhook.maxPendingRuns?.toString() ?? ""} onSave={saveLimit} className="w-20" />
      </ItemRow>}
    </Rows>
  );
}
