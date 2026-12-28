import { useDraftPart } from "@/lib/drafts";
import { t } from "@/lib/i18n";
import { compactThread, useResendNotice } from "@/lib/thread-compaction";
import { formatTokens } from "@/lib/usage";
import { useStore, type Task } from "@/state/store";
import { Notice } from "@/components/molecules/Notice";

export function ComposerResendNotice({ botId, task, busy, draftId }: { botId: string; task: Task; busy: boolean; draftId: string }) {
  const { state, dispatch } = useStore();
  const bot = state.bots.find((one) => one.id === botId);
  const instanceId = (task.modelSelection ?? bot?.modelSelection)?.instanceId;
  const claude = state.instances.find((instance) => instance.instanceId === instanceId)?.driverKind === "claudeAgent";
  const isCommand = useDraftPart(draftId, (text) => text.startsWith("/"));
  const notice = useResendNotice(task, claude, busy, isCommand);
  if (!notice) return null;
  return (
    <div className="pointer-events-auto mb-2 w-full" data-resend-notice="">
      <Notice title={t("composer.resend.title", { tokens: formatTokens(notice.tokens) })} onDismiss={notice.dismiss}
        actions={[{ label: t("chat.compact.menu"), onClick: () => compactThread(botId, task.threadId, "", dispatch) }]} />
    </div>
  );
}
