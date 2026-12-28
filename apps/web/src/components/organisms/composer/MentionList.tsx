import { useState, type Ref } from "react";
import { File, FileText, MessageSquare, RefreshCw } from "@/icons";
import { LazyMenuAvatar } from "@/components/molecules/LazyMenuAvatar";
import { useThreadRefs } from "@/components/organisms/chat/ThreadRefs";
import { t } from "@/lib/i18n";
import { mentionPicksFor } from "@/lib/mention-picks";
import { useCardMention, useRefMentions, type RefChoice } from "@/lib/mention-refs";
import { mentionChoicesForQuery, mentionQueryAt } from "@/lib/mentions";
import { useStore, visibleMessages, type Bot } from "@/state/store";
import { SuggestionList, type SuggestionKeys, type SuggestionRow } from "./SuggestionList";
import type { ComposerField } from "./use-composer-field";
import { useTrigger } from "./use-trigger";

type MentionRow = SuggestionRow & { bot?: Bot; ref?: RefChoice };

const SECTION_TITLE = { made: "composer.mention.made", chats: "composer.mention.chats", files: "composer.mention.files" } as const;
const REF_KINDS = {
  document: { Glyph: FileText, kind: "composer.mention.document" },
  thread: { Glyph: MessageSquare, kind: "composer.mention.chat" },
  file: { Glyph: File, kind: "composer.mention.file" },
} as const;

const botRow = (bot: Bot, place: number): MentionRow => ({
  id: bot.id, name: bot.name, bot,
  description: bot.title.trim() || (bot.chiefOfStaff ? t("chat.chiefOfStaff") : undefined),
  kind: t("composer.mention.agent"),
  icon: (highlighted) => <LazyMenuAvatar row={place} selected={highlighted} bot={bot} size={24} animated={highlighted} />,
});

function refRow({ id, name, ref }: { id: string; name: string; ref: RefChoice }, before: RefChoice | undefined): MentionRow {
  const { Glyph, kind } = REF_KINDS[ref.value.kind];
  return {
    id, name, ref,
    heading: before?.section === ref.section ? undefined : t(SECTION_TITLE[ref.section]),
    description: ref.detail,
    kind: t(kind),
    icon: () => <span className="flex size-6 items-center justify-center rounded-full bg-raised text-ink-secondary"><Glyph size={14} aria-hidden="true" /></span>,
  };
}

const retryRow = (): MentionRow => ({
  id: "retry-files", name: t("documents.error.list"), description: t("common.tryAgain"), isRetry: true,
  icon: () => <span className="flex size-6 items-center justify-center text-ink-secondary"><RefreshCw size={14} aria-hidden="true" /></span>,
});

export function MentionList({ keys, field, bot, threadId }: {
  keys: Ref<SuggestionKeys>;
  field: ComposerField;
  bot: Bot | undefined;
  threadId: string;
}) {
  const { state } = useStore();
  const { threads } = useThreadRefs();
  const mention = useTrigger(field, mentionQueryAt);
  const [closedAt, setClosedAt] = useState<number | null>(null);
  const asked = mention && mention.start !== closedAt ? mention.query : null;
  const refs = useRefMentions({
    draftId: field.draftId, threadId, folder: bot?.cwd ?? undefined, query: asked,
    messages: bot ? visibleMessages(bot) : undefined, names: state.bots.map((one) => one.name), threads,
  });

  useCardMention(threadId, (ref) => {
    const text = field.read(), lead = `${text}${text && !/\s$/.test(text) ? " " : ""}`, next = `${lead}@${ref.label} `;
    refs.picks.pick(ref);
    field.write(next);
    field.placeCaret(next.length);
    setClosedAt(lead.length);
  });

  const rows = () => {
    if (asked === null) return [];
    const others = state.bots.filter((one) => one.id !== bot?.id && !one.hidden && !one.sidebarHidden);
    const found = [
      ...mentionChoicesForQuery(others, asked).map(botRow),
      ...refs.choices.map((choice, index) => refRow(choice, refs.choices[index - 1]?.ref)),
    ];
    return refs.filesFailed ? [...found, retryRow()] : found;
  };

  const pick = (row: MentionRow) => {
    if (!mention) return;
    if (row.ref) refs.picks.pick(row.ref.value);
    else if (row.bot) mentionPicksFor(field.draftId).pick(row);
    else return void refs.askForFiles();
    const text = field.read();
    field.write(`${text.slice(0, mention.start)}@${row.name} ${text.slice(mention.end)}`);
    field.placeCaret(mention.start + row.name.length + 2);
    setClosedAt(mention.start);
  };

  return (
    <SuggestionList keys={keys} look="mentions" label={t("composer.mention.aria")}
      trigger={mention && mention.key} rows={rows()} isWaiting={refs.isWaitingForFiles} isNarrowed={Boolean(mention?.query)}
      onPick={pick} onClose={() => setClosedAt(mention && mention.start)} onMoved={refs.enterGate.moved}
      onTyped={(rowsShown) => { setClosedAt(null); refs.enterGate.typed(rowsShown); }} enterTakes={(row) => refs.enterGate.takes(row)} />
  );
}
