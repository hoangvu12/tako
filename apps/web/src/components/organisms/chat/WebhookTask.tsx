import { Webhook } from "@/icons";
import { t } from "@/lib/i18n";
import type { webhookMessageView } from "@/lib/webhook-message";

export function WebhookTask({ view }: { view: NonNullable<ReturnType<typeof webhookMessageView>> }) {
  return (
    <div className="min-w-[300px] max-w-[520px]">
      <div className="flex items-center gap-2 border-b border-transparent px-4 py-2.5 text-[12px] font-medium text-ink-secondary">
        <Webhook size={13} />
        <span>{t("chat.webhookTask")}</span>
      </div>
      <div className="chat-text px-4 py-3 whitespace-pre-wrap">{view.task}</div>
      {view.payload && (
        <details className="border-t border-transparent bg-inset/25 px-4 py-2.5 text-[12px] text-ink-secondary">
          <summary className="cursor-pointer select-none hover:text-ink">{t("chat.viewPayload")}</summary>
          <pre className="mt-2 max-h-48 overflow-auto rounded-lg border border-transparent bg-black/25 p-3 font-mono text-note leading-relaxed whitespace-pre-wrap text-ink-secondary">{view.payload}</pre>
        </details>
      )}
    </div>
  );
}
