import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useStore, type Bot } from "@/state/store";
import { TriangleAlert } from "@/icons";
import { BOT_APPROVALS, botApprovalsOf, turnModeOf, type BotApprovals } from "../../../../../../packages/shared/permissions";
import { rowCls, RowText } from "@/components/molecules/ListRows";
import { SelectPill } from "@/components/atoms/SelectPill";

const WORDS = { settings: "botPanel.approvals.settings", "read-only": "botPanel.approvals.readOnly" } as const;
const UNCHECKED = { auto: "botPanel.approvals.uncheckedAuto", supervised: "botPanel.approvals.uncheckedSupervised", "read-only": "botPanel.approvals.uncheckedReadOnly" } as const;

export function ApprovalsRow({ bot, onChange }: { bot: Bot; onChange: (approvals: BotApprovals) => void }) {
  const { state } = useStore();
  const approvals = botApprovalsOf(bot.approvals);
  const engine = state.instances.find((instance) => instance.instanceId === bot.modelSelection.instanceId);
  const turn = turnModeOf(state.config?.permissions?.mode, bot.approvals);
  const canRunTheCheck = turn === "read-only" || engine?.capabilities?.permissionCheck !== false;
  const unchecked = turn !== "full" && engine?.snapshot.state === "available" && (!canRunTheCheck || engine.capabilities?.runsStepsWithoutAsking === true)
    ? t(UNCHECKED[turn], { engine: engine.displayName }) : null;
  return (
    <div data-panel-row="approvals" data-select-row="" className={cn(rowCls, "relative gap-1.5")}>
      <div className="min-w-0 flex-1">
        <RowText title={t("botPanel.approvals")} />
        {unchecked && (
          <p role="note" data-approvals-unchecked="" className="mt-0.5 flex gap-1.5 text-pretty text-[13px] leading-[18px] tracking-[0.015em] text-ink">
            <TriangleAlert aria-hidden="true" size={13} className="mt-[2.5px] shrink-0 text-warning" />
            <span>{unchecked}</span>
          </p>
        )}
      </div>
      <SelectPill data-panel-select="approvals" aria-label={t("botPanel.approvals")} value={approvals}
        options={BOT_APPROVALS.map((value) => ({ value, label: t(WORDS[value]) }))} onChange={onChange} />
    </div>
  );
}
