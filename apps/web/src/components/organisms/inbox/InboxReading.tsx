import { Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, ExternalLink, MoreHorizontal, UserRound, X } from "@/icons";
import type { InboxRow } from "../../../../../../packages/shared/inbox";
import { t } from "@/lib/i18n";
import { readInboxLine } from "@/state/inbox";
import { ChatMarkdown } from "@/components/organisms/chat/ChatMarkdown";
import { InboxSender } from "./InboxLine";
import { SidebarPopoverMenu, type SidebarMenuItem } from "@/components/molecules/SidebarPopoverMenu";
import { threadUpdatedLabel } from "@/components/organisms/sidebar/SidebarThreadRow";
import { InboxAnswer } from "./InboxAnswer";
import { answerKindOf, headlineOf, singleQuestion } from "./inbox-answer";
import { askOf, closeResponse, senderLabel } from "./inbox-view";
import { useInboxActions } from "./use-inbox-actions";
import { useSaidBefore } from "@/state/server-data/before-a-question";

const NAV_BUTTON = "flex size-7 shrink-0 items-center justify-center rounded-md text-ink-secondary hover:bg-raised hover:text-ink disabled:pointer-events-none disabled:opacity-35 pointer-coarse:size-9";

function settledLabel(row: InboxRow): string {
  if (row.kind !== "ask") return t("common.done");
  const card = row.card;
  if (card?.stopped) return t("ask.settled.stopped");
  if (card?.expired) return t(card.tool ? "approval.status.expired" : "ask.settled.expired");
  if (card?.answered === "allow") return t("approval.status.allowed");
  if (card?.answered === "deny") return t("approval.status.denied");
  return card?.answered === "answer" && !card.dismissed ? t("question.status.answered") : t("question.status.closed");
}

function ownWords(row: InboxRow): string | null {
  if (row.secret || row.signIn || row.connector) return null;
  if (row.kind !== "ask") return row.text;
  if (row.card?.tool) return null;
  const question = singleQuestion(row);
  return question ? question.question : row.card?.questionRequest ? null : row.card?.subtitle || row.text;
}

export function InboxReading({ row, now, position, onStep }: {
  row: InboxRow;
  now: number;
  position: { index: number; count: number } | null;
  onStep(by: -1 | 1): void;
}) {
  const { answer, openInChat, run, askerOf } = useInboxActions();
  const asker = askerOf(row);
  const { value: saidBefore, failed, askAgain } = useSaidBefore(row);
  const kind = answerKindOf(row);
  const headline = headlineOf(row);
  const words = ownWords(row);
  const said = (saidBefore ?? []).filter((message) => message.text?.trim() !== words?.trim());
  const menu: SidebarMenuItem[] = [
    { key: "open", label: t("inbox.action.openInChat"), icon: <ExternalLink size={16} />, onSelect: () => openInChat(row) },
    ...(row.tab === "info" ? [{ key: "done", label: t("common.done"), icon: <Check size={16} />, onSelect: () => run(row, "done") }] : []),
    ...(askOf(row) === "question" ? [{ key: "close", label: t("inbox.action.closeQuestion"), icon: <X size={16} />, onSelect: () => answer(row, closeResponse(row)) }] : []),
  ];
  const place = row.origin.title || senderLabel(row);
  return (
    <article data-inbox-reading={row.id} aria-label={`${senderLabel(row)} · ${headline}`} className="flex min-h-0 flex-1 flex-col">
      <header className="flex items-center gap-1 px-2 py-1.5">
        <button type="button" onClick={() => readInboxLine(null)} aria-label={t("inbox.action.back")} title={t("inbox.action.back")}
          className="flex h-7 shrink-0 items-center gap-0.5 rounded-md pe-2 ps-1 text-[13px] font-medium text-ink hover:bg-raised pointer-coarse:h-9">
          <ChevronLeft size={16} aria-hidden="true" className="rtl:rotate-180" />{t("inbox.panel.title")}
        </button>
        <span className="flex-1" />
        {position && <span data-inbox-position className="px-1 text-[12px] tabular-nums text-ink-tertiary">{t("inbox.position", { index: position.index + 1, count: position.count })}</span>}
        <button type="button" onClick={() => onStep(-1)} disabled={!position || position.index === 0} aria-label={t("inbox.action.previous")} title={t("inbox.action.previous")} className={NAV_BUTTON}>
          <ChevronUp size={16} aria-hidden="true" />
        </button>
        <button type="button" onClick={() => onStep(1)} disabled={!position || position.index >= position.count - 1} aria-label={t("inbox.action.next")} title={t("inbox.action.next")} className={NAV_BUTTON}>
          <ChevronDown size={16} aria-hidden="true" />
        </button>
        {menu.length > 0 && (
          <SidebarPopoverMenu items={menu} ariaLabel={t("inbox.action.more")} placement="below" align="end" triggerClassName="rounded-md" triggerTitle={t("inbox.action.more")}
            renderTrigger={() => <span className={NAV_BUTTON}><MoreHorizontal size={16} aria-hidden="true" /></span>} />
        )}
      </header>
      <nav aria-label={t("inbox.breadcrumb")} className="flex min-w-0 items-center gap-1 border-b border-transparent px-3.5 pb-2 text-[12px] text-ink-tertiary">
        <button type="button" data-inbox-action="open" onClick={() => openInChat(row)} title={t("inbox.action.openInChat")}
          className="min-w-0 max-w-[45%] shrink truncate rounded hover:text-ink hover:underline">{place}</button>
        <ChevronRight size={12} aria-hidden="true" className="shrink-0 rtl:rotate-180" />
        <span className="min-w-0 truncate font-medium text-ink-secondary">{headline}</span>
      </nav>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3.5 py-3">
        <section aria-label={senderLabel(row)} className="flex gap-2.5">
          <span className="mt-0.5 shrink-0" aria-hidden="true"><InboxSender from={row.from} size={22} /></span>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2">
              <span className="min-w-0 truncate text-[13px] font-semibold text-ink">{senderLabel(row)}</span>
              <span className="shrink-0 text-[11px] tabular-nums text-ink-tertiary">{threadUpdatedLabel(row.at, now)}</span>
              {failed && !saidBefore && <button type="button" onClick={() => void askAgain()} aria-label={`${t("common.loadFailed")} ${t("common.tryAgain")}`} title={t("common.loadFailed")} className="ms-auto shrink-0 rounded text-[11px] text-ink-secondary hover:text-ink hover:underline">{t("common.tryAgain")}</button>}
            </div>
            <div data-inbox-words className="mt-1 space-y-2 text-[14px] leading-6 text-ink">
              {said.map((message) => <ChatMarkdown key={message.id} text={message.text!} />)}
              {words && <ChatMarkdown text={words} />}
            </div>
          </div>
        </section>
        <section data-inbox-you aria-label={t("inbox.you")} className="flex gap-2.5">
          <span aria-hidden="true" className="mt-0.5 flex size-[22px] shrink-0 items-center justify-center rounded-full bg-ink/[0.08] text-ink-secondary"><UserRound size={13} /></span>
          <div className="min-w-0 flex-1 space-y-2">
            <div className="text-[13px] font-semibold text-ink">{t("inbox.you")}</div>
            {row.tab === "done" && <p className="flex items-center gap-1.5 text-[13px] text-ink-secondary"><Check size={14} aria-hidden="true" />{settledLabel(row)}</p>}
            <InboxAnswer key={row.id} kind={kind} row={row} asker={asker} />
          </div>
        </section>
      </div>
    </article>
  );
}
