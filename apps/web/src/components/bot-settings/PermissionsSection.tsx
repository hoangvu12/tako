import { Crown } from "../../icons";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useStore, type Bot } from "@/state/store";
import type { ApprovalMode } from "../../../../../packages/shared/approval-mode";
import { ApprovalModeSelector } from "../ApprovalModeSelector";
import { Switch } from "../SettingsPrimitives";
import { ProposalStatus } from "./ProposalStatus";
import type { useBotSettingsDerived } from "./useBotSettingsDerived";
import { useBotEditor } from "./BotEditorContext";

export type PermissionsPart = "chief" | "peers" | "approval";

export function PermissionsSection({
  bot,
  derived,
  parts,
}: {
  bot: Bot;
  derived: ReturnType<typeof useBotSettingsDerived>;
  parts?: readonly PermissionsPart[];
}) {
  const { patch, engine, canCoordinate, approvalMode, trustedModesAvailable, currentChief } = derived;
  const { state, dispatch } = useStore();
  const { draft } = useBotEditor();
  const shows = (part: PermissionsPart) => !parts || parts.includes(part);
  const applyFullEverywhere = () =>
    dispatch({ type: "updateBot", botId: bot.id, patch: { approvalMode: "full", applyToAllThreads: true } });
  const setApprovalMode = (mode: ApprovalMode) => {
    if (mode === approvalMode) return;
    if (mode === "full") {
      applyFullEverywhere();
      return;
    }
    patch({ approvalMode: mode });
  };

  return (
    <div className="flex flex-col gap-4">
      {shows("chief") && <div
        className={cn(
          "rounded-xl border p-4",
          bot.chiefOfStaff ? "border-accent/40 bg-accent/10" : "border-transparent bg-card",
        )}
      >
        <div className="flex items-center gap-3">
          <span
            className={cn(
              "flex size-8 shrink-0 items-center justify-center rounded-lg",
              bot.chiefOfStaff ? "bg-accent text-white" : "bg-control text-ink-secondary",
            )}
          >
            <Crown size={17} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-medium text-ink">{t("permissions.chief.title")}</div>
            <div className="text-[12px] text-ink-secondary">{t("botPanel.sheet.chiefHint")}</div>
          </div>
          <Switch
            checked={Boolean(bot.chiefOfStaff)}
            aria-label={t("permissions.chief.title")}
            disabled={!bot.chiefOfStaff && !canCoordinate}
            onClick={() => patch({ chiefOfStaff: !bot.chiefOfStaff })}
            title={!bot.chiefOfStaff && !canCoordinate ? t("permissions.cannotCoordinate") : undefined}
            className="disabled:cursor-not-allowed"
          />
        </div>
        <div className="mt-3 text-[13px] leading-relaxed text-ink-secondary">
          {bot.chiefOfStaff && !canCoordinate
            ? t("permissions.chief.unsupportedCurrent")
            : bot.chiefOfStaff
              ? t("permissions.chief.overseesAll")
              : !canCoordinate
                ? t("permissions.chief.unsupported")
                : currentChief && currentChief.id !== bot.id
                  ? t("botPanel.sheet.chiefTakesOver", { current: currentChief.name })
                  : t("permissions.chief.makeChief")}
        </div>
        <ProposalStatus bot={bot} kind="chief" />
        {bot.chiefOfStaff && <ProposalStatus bot={bot} kind="owner" />}
      </div>}

      {shows("peers") && <div className="rounded-xl bg-card p-4">
        {Array.isArray(bot.peers) && <PeersListNote peers={bot.peers} bots={state.bots}
          onOpen={() => patch({ peers: null, acknowledgePeerScope: true })} />}
        <div className="mt-3 flex items-center justify-between gap-4 pt-3">
          <div>
            <div className="text-[14px] font-medium text-ink">{t("permissions.readsOtherChats.title")}</div>
            <div className="mt-0.5 text-[13px] text-ink-secondary">
              {bot.readsOtherChats !== false ? t("permissions.readsOtherChats.on") : t("permissions.readsOtherChats.off")}
            </div>
          </div>
          <Switch
            checked={bot.readsOtherChats !== false}
            aria-label={t("permissions.readsOtherChats.title")}
            onClick={() => patch({ readsOtherChats: bot.readsOtherChats === false })}
          />
        </div>
      </div>}

      {shows("approval") && <div className="rounded-xl bg-card p-4">
        <div className="text-[15px] font-medium text-ink">{t("permissions.approval.title")}</div>
        <div className="mt-0.5 text-[13px] text-ink-secondary">
          {draft ? t("permissions.approval.draftHanded") : t("permissions.approval.helpHanded")}
        </div>
        <ProposalStatus bot={bot} kind="owner" />
        <div className="mt-3">
          <ApprovalModeSelector
            approvalMode={bot.approvalMode}
            autoApprove={bot.autoApprove}
            providerName={engine?.displayName ?? bot.name}
            driverKind={engine?.driverKind ?? ""}
            onSelect={setApprovalMode}
            busy={Boolean(bot.busy)}
            trustedModesAvailable={trustedModesAvailable}
          />
        </div>
        {!draft && approvalMode === "full" && <button
          type="button"
          className="mt-3 text-[13px] text-accent hover:underline disabled:opacity-40"
          onClick={applyFullEverywhere}
        >{t("botPanel.sheet.fullEverywhere")}</button>}
      </div>}
    </div>
  );
}

function PeersListNote({ peers, bots, onOpen }: { peers: readonly string[]; bots: readonly Bot[]; onOpen: () => void }) {
  const names = peers.flatMap((id) => bots.find((other) => other.id === id && !other.hidden)?.name ?? []);
  return (
    <div className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1 border-t border-transparent pt-3 text-[13px] text-ink-secondary">
      <span>{names.length ? t("permissions.peers.limited", { names: names.join(", ") }) : t("permissions.peers.none")}</span>
      <button type="button" className="text-accent hover:underline" onClick={onOpen}>{t("permissions.peers.everyone")}</button>
    </div>
  );
}
