import { useState, type Ref } from "react";
import { BookOpen, ChevronDown, RefreshCw, RotateCcw, Shrink, Sparkles, SquarePen, Target, Wand2, type GlyphIcon } from "@/icons";
import { useAskOnBotDevice } from "@/components/organisms/app-frame/AskConfirm";
import { startChatOver } from "@/lib/composer-chat-commands";
import { composerSlashTrigger, replaceComposerSlashTrigger, skillSlashCommands, slashMenuRows, type ComposerSlashCommand, type ComposerSlashCommandId } from "@/lib/composer-commands";
import { t } from "@/lib/i18n";
import { useSlashSkills } from "@/lib/use-slash-skills";
import { useStore, type Bot } from "@/state/store";
import { SuggestionList, type SuggestionKeys, type SuggestionRow } from "./SuggestionList";
import { useLateRowsOnTop } from "./late-rows";
import type { ComposerField } from "./use-composer-field";
import { useHasFocus } from "./use-has-focus";
import { useTrigger } from "./use-trigger";

const COMMAND_ICON: Record<ComposerSlashCommandId, GlyphIcon> = {
  goal: Target, learn: BookOpen, setup: Wand2, new: SquarePen, clear: RotateCcw, compact: Shrink,
};
const TAKES_WORDS: ReadonlySet<ComposerSlashCommandId> = new Set(["goal", "learn", "setup", "compact"]);

type CommandRow = SuggestionRow & { command: ComposerSlashCommand };

function commandRow(command: ComposerSlashCommand): CommandRow {
  const Glyph = command.kind === "command" ? COMMAND_ICON[command.id] : command.kind === "skill" ? Sparkles : command.kind === "more" ? ChevronDown : RefreshCw;
  return {
    command,
    id: `${command.kind}:${command.id}`,
    name: command.label,
    description: command.description,
    tag: command.kind === "skill" ? t("composer.command.skillTag") : undefined,
    isRetry: command.kind === "retry",
    opensMore: command.kind === "more",
    icon: () => <span className="flex size-4 items-center justify-center text-ink-secondary"><Glyph size={16} aria-hidden="true" /></span>,
  };
}

export function CommandList({ keys, field, bot, threadId, builtIn, onPicked }: {
  keys: Ref<SuggestionKeys>;
  field: ComposerField;
  bot: Bot | undefined;
  threadId: string;
  builtIn: readonly ComposerSlashCommand[];
  onPicked: () => void;
}) {
  const { dispatch } = useStore();
  const ask = useAskOnBotDevice();
  const slash = useTrigger(field, composerSlashTrigger);
  const [closedAt, setClosedAt] = useState<number | null>(null);
  const [allSkillsAt, setAllSkillsAt] = useState<number | null>(null);
  const isOpen = slash !== null && slash.start !== closedAt, showsAll = isOpen && allSkillsAt === slash.start;
  const { skills, failed, askAgain } = useSlashSkills(bot, threadId, { isWanted: isOpen, isTyping: useHasFocus(field) });

  const offered = () => {
    if (!isOpen) return [];
    const atStart = slash.start === 0 ? builtIn : [];
    const found = slashMenuRows(atStart, skillSlashCommands(skills), slash.query, showsAll,
      () => ({ label: t("composer.commands.more"), description: t("composer.commands.moreHint") }));
    if (failed) found.push({ kind: "retry", id: "retry", label: t("appSkills.loadFailed"), description: t("common.tryAgain") });
    return found.map(commandRow);
  };
  const rows = useLateRowsOnTop(isOpen ? `${slash.key} ${showsAll}` : null, offered());

  const pick = ({ command }: CommandRow) => {
    if (!slash) return;
    if (command.kind === "retry") return void askAgain();
    if (command.kind === "more") return setAllSkillsAt(slash.start);
    const text = field.read(), after = text.slice(slash.end);
    setClosedAt(slash.start);
    if (command.kind === "command" && command.id === "clear" && !after.trim()) {
      if (bot) startChatOver(ask, bot.id, threadId, dispatch, field.clear);
      return;
    }
    const space = command.kind === "skill" ? (/^\s/.test(after) ? "" : " ") : TAKES_WORDS.has(command.id) ? " " : "";
    const next = replaceComposerSlashTrigger(text, slash, command.label + space);
    field.write(next.text);
    field.placeCaret(next.caret);
    onPicked();
  };

  return (
    <SuggestionList keys={keys} look="commands" label={t("composer.commands.aria")} title={t("composer.commands.title")}
      trigger={slash && slash.key} rows={rows}
      onPick={pick} onClose={() => setClosedAt(slash && slash.start)} onTyped={() => setClosedAt(null)} />
  );
}
