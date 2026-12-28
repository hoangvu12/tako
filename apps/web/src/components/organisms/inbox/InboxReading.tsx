import { Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, ExternalLink, MoreHorizontal, UserRound, X } from "@/icons";
import type { InboxRow } from "../../../../../../packages/shared/inbox";
import { t } from "@/lib/i18n";
import { readInboxLine } from "@/state/inbox";
import { TextButton } from "@/components/atoms/TextButton";
import { IconButton } from "@/components/atoms/IconButton";
import { Button } from "@/components/atoms/Button";
import { ChatMarkdown } from "@/components/organisms/chat/ChatMarkdown";
import { InboxSender } from "./InboxLine";
import { Menu, MenuTrigger, type MenuRow } from "@/components/molecules/Menu";
import { threadUpdatedLabel } from "@/components/organisms/sidebar/SidebarThreadRow";
import { InboxAnswer } from "./InboxAnswer";
import { answerKindOf, headlineOf, singleQuestion } from "./inbox-answer";
import { askOf, closeResponse, senderLabel } from "./inbox-view";
import { useInboxActions } from "./use-inbox-actions";
import { useSaidBefore } from "@/state/server-data/before-a-question";

const BACK_ARROW = <ChevronLeft className="rtl:rotate-180" />;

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
  const menu: MenuRow[] = [
    { key: "open", label: t("inbox.action.openInChat"), icon: <ExternalLink size={16} />, onSelect: () => openInChat(row) },
    ...(row.tab === "info" ? [{ key: "done", label: t("common.done"), icon: <Check size={16} />, onSelect: () => run(row, "done") }] : []),
    ...(askOf(row) === "question" ? [{ key: "close", label: t("inbox.action.closeQuestion"), icon: <X size={16} />, onSelect: () => answer(row, closeResponse(row)) }] : []),
  ];
  const place = row.origin.title || senderLabel(row);
  return (
    <article data-inbox-reading={row.id} aria-label={`${senderLabel(row)} · ${headline}`} className="flex min-h-0 flex-1 flex-col">
      <header className="flex items-center gap-1 px-2 py-1.5">
        <Button look="quiet" size="row" icon={BACK_ARROW} aria-label={t("inbox.action.back")} title={t("inbox.action.back")} onClick={() => readInboxLine(null)}>{t("inbox.panel.title")}</Button>
        <span className="flex-1" />
        {position && <span data-inbox-position className="px-1 text-[12px] tabular-nums text-ink-tertiary">{t("inbox.position", { index: position.index + 1, count: position.count })}</span>}
        <IconButton square size="row" label={t("inbox.action.previous")} disabled={!position || position.index === 0} onClick={() => onStep(-1)}><ChevronUp size={16} /></IconButton>
        <IconButton square size="row" label={t("inbox.action.next")} disabled={!position || position.index >= position.count - 1} onClick={() => onStep(1)}><ChevronDown size={16} /></IconButton>
        <Menu label={t("inbox.action.more")} rows={menu}>
          <MenuTrigger render={<IconButton square size="row" label={t("inbox.action.more")}><MoreHorizontal size={16} /></IconButton>} />
        </Menu>
      </header>
      <nav aria-label={t("inbox.breadcrumb")} className="flex min-w-0 items-center gap-1 border-b border-transparent px-3.5 pb-2 text-[12px] text-ink-tertiary">
        <TextButton size="small" data-inbox-action="open" onClick={() => openInChat(row)} title={t("inbox.action.openInChat")} className="-ms-1.5 min-w-0 max-w-[45%] shrink">{place}</TextButton>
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
              {failed && !saidBefore && <TextButton size="small" onClick={() => void askAgain()} aria-label={`${t("common.loadFailed")} ${t("common.tryAgain")}`} title={t("common.loadFailed")} className="ms-auto">{t("common.tryAgain")}</TextButton>}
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
