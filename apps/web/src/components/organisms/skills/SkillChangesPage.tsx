import { useState } from "react";

import { Bot as BotGlyph, User } from "@/icons";
import { cn } from "@/lib/cn";
import { formatTime } from "@/lib/format-time";
import { activeLocale, t } from "@/lib/i18n";
import { foldDiff, lineDiff, type DiffLine } from "@/lib/tool-call-view";
import { dayLabel, localDay } from "@/lib/transcript-derivations";
import { useSkillChanges, useSkillSaves, type SkillSaves } from "@/state/server-data/bot-skills";
import { useStore, type Bot } from "@/state/store";
import { BotAvatar } from "@/components/atoms/Avatar";
import { Button } from "@/components/atoms/Button";
import { askConfirm } from "@/components/molecules/ConfirmDialog";
import { Card } from "@/components/molecules/RowGroup";
import { HintOrError, NoteRow, OpenRow } from "@/components/molecules/Row";
import type { ChangedBy, SkillChange } from "../../../../../../packages/shared/app-skills";
import { fileLabel, INSTRUCTIONS_FILE } from "./parts";
import { UntilLoaded } from "@/components/molecules/LoadFailed";

const PAGE_END = "/changes";
export const changesPageOf = (skill: string) => `${skill}${PAGE_END}`;
export const skillOfChangesPage = (at: string | undefined): string | null => (at?.endsWith(PAGE_END) ? at.slice(0, -PAGE_END.length) : null);

export function SkillChangesPage({ bot, name }: { bot: Bot; name: string }) {
  const { value, failed, askAgain } = useSkillChanges(bot, name);
  const saves = useSkillSaves(bot);
  return (
    <Card footnote={value?.changes.length ? t("appSkills.changes.kept") : undefined}>
      {!value && <UntilLoaded of={{ failed, askAgain }} failure={t("appSkills.loadFailed")} />}
      {value && !value.changes.length && <NoteRow>{t("appSkills.changes.none")}</NoteRow>}
      {value?.changes.map((change, laterChanges) => <ChangeRow key={change.id} bot={bot} skill={name} change={change} laterChanges={laterChanges} saves={saves} />)}
    </Card>
  );
}

function ChangeRow({ bot, skill, change, laterChanges, saves }: { bot: Bot; skill: string; change: SkillChange; laterChanges: number; saves: SkillSaves }) {
  const [isOpen, setOpen] = useState(false);
  const failed = saves.failed(change.id);

  async function rollBack() {
    const body = laterChanges === 0 ? t("appSkills.rollBack.body") : laterChanges === 1 ? t("appSkills.rollBack.body.one") : t("appSkills.rollBack.body.more", { count: laterChanges });
    if (await askConfirm({ title: t("appSkills.rollBack.title"), body, confirmLabel: t("appSkills.rollBack"), tone: "neutral" })) void saves.rollBack(skill, change.id);
  }

  return (
    <div className={cn("rounded-[var(--row-radius,8px)]", isOpen && "bg-ink/[0.04] max-sm:bg-menu")}>
      <OpenRow leading={<ChangedByFace by={change.by} owner={bot} />} title={titleOf(change, skill)} hint={failed ? <HintOrError hint={whenOf(change.at)} error={failed} /> : whenOf(change.at)}
        expanded={isOpen} onOpen={() => setOpen(!isOpen)}>
        {change.canRollBack && <Button size="row" busy={saves.busy(change.id)} onClick={() => void rollBack()}>{t("appSkills.rollBack")}</Button>}
      </OpenRow>
      {isOpen && (
        <div className="flex flex-col gap-2 px-[var(--row-x,8px)] pt-1 pb-2 sm:ps-[calc(var(--row-x,8px)+24px+var(--row-gap,8px))]">
          {change.files?.map((file) => <ChangedLines key={file.path} label={fileLabel(file.path)} lines={linesOf(file)} />)}
          {!change.files && <p className="text-label text-ink-secondary">{t("appSkills.unreadable")}</p>}
        </div>
      )}
    </div>
  );
}

function ChangedByFace({ by, owner }: { by: ChangedBy; owner: Bot }) {
  const { state } = useStore();
  if (by === "person") return <span className="flex size-6 items-center justify-center rounded-full bg-ink/[0.08] text-ink-secondary"><User size={14} /></span>;
  const bot = by.botId === owner.id ? owner : state.bots.find((one) => one.id === by.botId);
  return bot ? <BotAvatar bot={bot} size={24} animated={false} /> : <BotGlyph size={16} />;
}

function titleOf({ by, did, line, files }: SkillChange, skill: string): string {
  if (did === "wrote") return t("appSkills.changes.wrote");
  const isPerson = by === "person";
  if (did === "rolled-back") return t(isPerson ? "appSkills.changes.you.rolledBack" : "appSkills.changes.bot.rolledBack");
  if (line) return line;
  if (files && files.length > 1) return t(isPerson ? "appSkills.changes.you.files" : "appSkills.changes.bot.files", { count: files.length });
  const file = files?.[0]?.path ?? skill;
  if (file === INSTRUCTIONS_FILE) return t(isPerson ? "appSkills.changes.you.instructions" : "appSkills.changes.bot.instructions");
  return t(isPerson ? "appSkills.changes.you.file" : "appSkills.changes.bot.file", { file });
}

function whenOf(at: number): string {
  if (localDay(Date.now()) - localDay(at) < 2) return `${dayLabel(at)} ${formatTime(at)}`;
  return `${new Date(at).toLocaleDateString(activeLocale(), { month: "short", day: "numeric" })}, ${formatTime(at)}`;
}

const withoutLastLineEnd = (text: string) => text.replace(/\r\n/g, "\n").replace(/\n$/, "");
function linesOf({ before, after }: { before: string; after: string }): DiffLine[] {
  const lines = foldDiff(lineDiff(withoutLastLineEnd(before), withoutLastLineEnd(after)));
  return lines.filter((line, at) => line.type !== "fold" || (at > 0 && at < lines.length - 1));
}

const LINE = {
  add: { sign: "+", label: "advanced.added", row: "bg-success/[0.16] text-ink", mark: "text-success" },
  del: { sign: "−", label: "advanced.removed", row: "bg-danger/[0.14] text-ink", mark: "text-danger" },
  ctx: { sign: "", label: undefined, row: "text-ink-secondary", mark: "" },
  fold: { sign: "⋯", label: undefined, row: "text-ink-tertiary", mark: "" },
} as const;

function ChangedLines({ label, lines }: { label: string; lines: readonly DiffLine[] }) {
  return (
    <div>
      <p className="mb-1.5 text-label text-ink-secondary [overflow-wrap:anywhere]">{label}</p>
      <div dir="ltr" className="overflow-hidden rounded-lg bg-ink/[0.04] py-1.5 font-mono text-small leading-4.5">
        {lines.map((line, at) => {
          const { sign, label: said, row, mark } = LINE[line.type];
          return (
            <div key={at} className={cn("flex min-h-[18px] px-2.5", row)}>
              <span aria-label={said && t(said)} className={cn("w-[18px] shrink-0 select-none", mark)}>{sign}</span>
              <span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{line.text}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
