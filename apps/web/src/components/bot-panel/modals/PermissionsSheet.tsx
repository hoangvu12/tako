
import { approvalModeOptionsFor, approvalModeSelectionRequiresLocalDesktop, shownApprovalMode } from "@/lib/approval-mode-options";
import { t } from "@/lib/i18n";
import { useStore, type Bot } from "@/state/store";
import type { ApprovalMode } from "../../../../../../packages/shared/approval-mode";
import type { useBotSettingsDerived } from "../../bot-settings/useBotSettingsDerived";
import { Card, NavRow, SelectRow, SwitchRow } from "../../ListRows";

type Derived = ReturnType<typeof useBotSettingsDerived>;

export function PermissionsSheet({ bot, derived }: { bot: Bot; derived: Derived }) {
  const { patch, engine, canCoordinate, approvalMode, trustedModesAvailable, currentChief } = derived;
  const { state, dispatch } = useStore();
  const driverKind = engine?.driverKind ?? "";
  const approvalOptions = approvalModeOptionsFor(driverKind, trustedModesAvailable);
  const shownApproval = shownApprovalMode(driverKind, approvalMode);
  const approvalHint = approvalOptions.find((option) => option.mode === shownApproval)?.description;
  const applyFullEverywhere = () => dispatch({ type: "updateBot", botId: bot.id, patch: { approvalMode: "full", applyToAllThreads: true } });
  const setApprovalMode = (mode: ApprovalMode) => {
    if (mode === approvalMode) return;
    if (mode === "full") applyFullEverywhere();
    else patch({ approvalMode: mode });
  };
  const peerNames = Array.isArray(bot.peers) ? bot.peers.flatMap((id) => state.bots.find((other) => other.id === id && !other.hidden)?.name ?? []) : null;
  const otherChief = currentChief && currentChief.id !== bot.id ? currentChief : null;

  return (
    <>
      <Card data-sheet-group="chief">
        <SwitchRow
          data-sheet-row="chief"
          title={t("botPanel.ui.permissionsChiefTitle")}
          hint={!canCoordinate ? t("botPanel.sheet.chiefNoModel")
            : !bot.chiefOfStaff && otherChief ? t("botPanel.sheet.chiefTakesOver", { current: otherChief.name })
              : t("botPanel.sheet.chiefHint")}
          label={t("botPanel.ui.permissionsChiefTitle")}
          checked={Boolean(bot.chiefOfStaff)}
          disabled={!bot.chiefOfStaff && !canCoordinate}
          onChange={() => patch({ chiefOfStaff: !bot.chiefOfStaff })}
        />
      </Card>

      {peerNames && (
        <Card label={t("botPanel.sheet.peers")} data-sheet-group="peers">
          <NavRow
            drill={false}
            data-sheet-row="peers-only"
            title={peerNames.length ? t("botPanel.sheet.peersOnly", { names: peerNames.join(", ") }) : t("permissions.peers.none")}
            value={t("botPanel.sheet.allowAll")}
            onClick={() => patch({ peers: null, acknowledgePeerScope: true })}
          />
        </Card>
      )}

      <Card
        label={t("botPanel.ui.permissionsApprovalTitle")}
        data-sheet-group="approval"
        footnote={<>
          {approvalHint && <span className="block">{approvalHint}</span>}
          {approvalMode !== "full" && <span className="block">{t("botPanel.approval.newChats")}</span>}
        </>}
      >
        <SelectRow
          data-sheet-row="approval"
          title={t("botPanel.sheet.approvalRow")}
          label={t("botPanel.ui.permissionsApprovalTitle")}
          disabled={Boolean(bot.busy) || approvalModeSelectionRequiresLocalDesktop(approvalMode, trustedModesAvailable)}
          value={shownApproval}
          options={approvalOptions.map((option) => ({ value: option.mode, label: option.label, title: option.description }))}
          onChange={setApprovalMode}
        />
        {approvalMode === "full" && (
          <NavRow drill={false} data-sheet-row="full-everywhere" title={t("botPanel.sheet.fullEverywhere")} value={t("botPanel.sheet.apply")} onClick={applyFullEverywhere} />
        )}
      </Card>
    </>
  );
}
