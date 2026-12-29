import { useEffect, useState, type Ref } from "react";
import { File, FileText, MessageSquare, RefreshCw } from "@/icons";
import { LazyMenuAvatar } from "@/components/molecules/LazyMenuAvatar";
import { useThreadRefs } from "@/components/organisms/chat/ThreadRefs";
import { t } from "@/lib/i18n";
import { mentionPicksFor } from "@/lib/mention-picks";
import { useCardMention, useRefMentions, useRefsOffered, type RefChoice } from "@/lib/mention-refs";
import { mentionChoicesForQuery, mentionQueryAt } from "@/lib/mentions";
import { useReferenceFilesAhead } from "@/state/server-data/reference-files";
import { useStore, visibleMessages, type Bot } from "@/state/store";
import { useLateRowsOnTop } from "./late-rows";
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
  kind: t("composer.mention.bot"),
  icon: (highlighted) => <LazyMenuAvatar row={place} selected={highlighted} bot={bot} size={24} animated={highlighted} />,
});

function refRow({ id, name, ref }: { id: string; name: string; ref: RefChoice }): MentionRow {
  const { Glyph, kind } = REF_KINDS[ref.value.kind];
  return {
    id, name, ref,
    heading: t(SECTION_TITLE[ref.section]),
    description: ref.detail,
    kind: t(kind),
    icon: () => <span className="flex size-6 items-center justify-center rounded-full bg-raised text-ink-secondary"><Glyph size={14} aria-hidden="true" /></span>,
  };
}

const retryRow = (): MentionRow => ({
  id: "retry-files", name: t("documents.error.list"), description: t("common.tryAgain"), isRetry: true,
  icon: () => <span className="flex size-6 items-center justify-center text-ink-secondary"><RefreshCw size={14} aria-hidden="true" /></span>,
});

function useHasFocus({ inputRef }: ComposerField): boolean {
  const [hasFocus, setHasFocus] = useState(false);
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    const look = () => setHasFocus(input.ownerDocument.activeElement === input);
    look();
    input.addEventListener("focus", look);
    input.addEventListener("blur", look);
    return () => { input.removeEventListener("focus", look); input.removeEventListener("blur", look); };
  }, [inputRef]);
  return hasFocus;
}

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
  const isTyping = useHasFocus(field), { files: offersFiles } = useRefsOffered();
  useReferenceFilesAhead(bot, isTyping && offersFiles);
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

  const others = state.bots.filter((one) => one.id !== bot?.id && !one.hidden && !one.sidebarHidden);
  const refRows = refs.choices.map(refRow);
  const isFile = (row: MentionRow) => row.ref?.section === "files";
  const rows = useLateRowsOnTop(asked === null ? null : mention && mention.key,
    asked === null ? [] : [...mentionChoicesForQuery(others, asked).map(botRow), ...refRows.filter((row) => !isFile(row))],
    [...refRows.filter(isFile), ...(refs.filesFailed ? [retryRow()] : [])]);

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
      trigger={mention && mention.key} rows={rows}
      onPick={pick} onClose={() => setClosedAt(mention && mention.start)} onMoved={refs.enterGate.moved}
      onTyped={(rowsShown) => { setClosedAt(null); refs.enterGate.typed(rowsShown); }} enterTakes={(row) => refs.enterGate.takes(row)} />
  );
}
