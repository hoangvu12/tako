// Under the inbox's lines: what else is going on, each opening where it is. The conversations at work.
import type { InboxView } from "../../../../../packages/shared/inbox";
import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";
import { AttentionThreadRows, crossBotAttentionThreads } from "../SidebarBotActivity";

export function InboxActive({ view }: { view: InboxView | null }) {
  const { state, dispatch } = useStore();
  const rows = view?.rows ?? [];
  const asked = new Set(rows.filter((row) => row.tab === "needs-you").map((row) => row.origin.threadId));
  const news = new Set(rows.filter((row) => row.tab === "info").map((row) => row.origin.threadId));
  const atWork = (task: { busy?: boolean; activity?: string; queued?: boolean }) => task.busy === true || task.activity === "working" || task.queued === true;
  const entries = crossBotAttentionThreads(state.bots, state.pendingQueued)
    .filter((entry) => !asked.has(entry.task.threadId) && (atWork(entry.task) || !news.has(entry.task.threadId)));
  if (entries.length === 0) return null;
  return (
    <section data-inbox-active aria-label={t("attention.active")} className="border-t border-transparent px-1.5 py-1.5">
      <div className="px-2 py-0.5 text-[12px] font-medium text-ink-secondary">{t("attention.active")}</div>
      <AttentionThreadRows inset entries={entries} onJump={(entry) => dispatch({ type: "switchTask", botId: entry.botId, threadId: entry.task.threadId })} />
    </section>
  );
}
