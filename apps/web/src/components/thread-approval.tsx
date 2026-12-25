import { useState, type ComponentProps, type ReactNode } from "react";

import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { useStore, type Bot } from "@/state/store";
import { approvalModeFor, type ApprovalMode } from "../../../../packages/shared/approval-mode";
import type { ApprovalModeSelector } from "./ApprovalModeSelector";
import { CommandAllowlistDialog } from "./CommandAllowlistDialog";
import { useDesktopCapabilities } from "./DesktopCapabilities";

export type ApprovalChoice = ComponentProps<typeof ApprovalModeSelector>;

export function useThreadApproval(bot: Bot | undefined): { choice: ApprovalChoice | undefined; dialogs: ReactNode } {
  const { state, dispatch } = useStore();
  const { capabilities } = useDesktopCapabilities();
  const ownerOrAdmin = useOwnerOrAdmin();
  const [allowlist, setAllowlist] = useState<{ botId: string; botName: string; threadId: string } | null>(null);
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
    onManageCommandAllowlist: ownerOrAdmin === true ? () => setAllowlist({ botId: bot.id, botName: bot.name, threadId: bot.threadId }) : undefined,
  } : undefined;
  const dialogs = allowlist && <CommandAllowlistDialog key={`${allowlist.botId}:${allowlist.threadId}`} {...allowlist} onClose={() => setAllowlist(null)} />;
  return { choice, dialogs };
}
