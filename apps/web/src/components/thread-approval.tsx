import type { ComponentProps } from "react";

import { useStore, type Bot } from "@/state/store";
import { approvalModeFor, type ApprovalMode } from "../../../../packages/shared/approval-mode";
import type { ApprovalModeSelector } from "./ApprovalModeSelector";
import { useDesktopCapabilities } from "./DesktopCapabilities";

export type ApprovalChoice = ComponentProps<typeof ApprovalModeSelector>;

export function useThreadApproval(bot: Bot | undefined): { choice: ApprovalChoice | undefined } {
  const { state, dispatch } = useStore();
  const { capabilities } = useDesktopCapabilities();
  const engine = bot ? state.instances.find((instance) => instance.instanceId === bot.modelSelection.instanceId) : undefined;
  const trusted = Boolean(window.takoDesktop?.approvals && capabilities.host.packaged);
  const onSelect = (mode: ApprovalMode) => {
    if (!bot || mode === approvalModeFor(bot)) return;
    if (mode === "custom" && !trusted) return;
    dispatch({ type: "updateTask", botId: bot.id, threadId: bot.threadId, patch: { approvalMode: mode } });
  };
  const choice: ApprovalChoice | undefined = bot && engine ? {
    approvalMode: bot.approvalMode,
    autoApprove: bot.autoApprove,
    providerName: engine.displayName,
    driverKind: engine.driverKind,
    onSelect,
    busy: Boolean(bot.busy),
    trustedModesAvailable: trusted,
  } : undefined;
  return { choice };
}
