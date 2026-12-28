import { useEffect, useState } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { holdLeaving } from "@/lib/leave-guard";
import { fileSave, useSkillText, type BotSkill, type SkillSaves } from "@/state/server-data/bot-skills";
import type { Bot } from "@/state/store";
import { BareTextArea } from "@/components/atoms/BareField";
import { Button } from "@/components/atoms/Button";
import { askToCloseUnsaved } from "@/components/molecules/ask-unsaved";
import { askConfirm } from "@/components/molecules/ConfirmDialog";
import { Card, LabelAction, NavRow, NoteRow, rowCls, SwitchRow, useSubPage } from "@/components/molecules/ListRows";
import { FailureOr, fileLabel, INSTRUCTIONS_FILE, UntilLoaded, Warnings } from "./parts";
import { changesPageOf } from "./SkillChangesPage";

const textCls = "m-0 min-w-0 flex-1 whitespace-pre-wrap font-mono text-[12px] leading-[18px] text-ink [overflow-wrap:anywhere]";

const ownFolderFirst = <File extends { path: string }>(files: File[]) => files.toSorted((a, b) => Number(a.path.includes("/")) - Number(b.path.includes("/")));

export function SkillPage({ bot, skill, saves }: { bot: Bot; skill: BotSkill; saves: SkillSaves }) {
  const { back, open } = useSubPage();
  const { name } = skill, busy = saves.busy(name), toRead = skill.waiting === "read";
  const { value, isNewest, failed, askAgain } = useSkillText(bot, name);

  async function remove() {
    if (await askConfirm({ title: t("appSkills.delete.title", { name }), body: t("appSkills.delete.body", { bot: bot.name }), confirmLabel: t("confirm.remove") }) && await saves.remove(name)) back();
  }

  return (
    <>
      <Card>
        <SwitchRow title={t("appSkills.use")} hint={<FailureOr of={skill} saves={saves}>{skill.description}</FailureOr>} checked={skill.enabled} disabled={busy || toRead} onChange={() => void saves.switchTo(name, !skill.enabled)} />
        {toRead && <NoteRow tone="warn">{t("appSkills.waits.read")}</NoteRow>}
        {skill.personOnly && <NoteRow>{t("appSkills.personOnly", { command: `/${name}` })}</NoteRow>}
        <NavRow title={t("appSkills.changes")} value={skill.changes || t("botPanel.none")} onClick={() => open(changesPageOf(name), t("appSkills.changes"))} />
        <NavRow title={t("appSkills.delete.row")} drill={false} danger disabled={busy} onClick={() => void remove()} />
      </Card>
      {toRead && (
        <Card label={t("appSkills.found")} action={value?.text && <LabelAction disabled={busy || !isNewest} onClick={() => void saves.markRead(name)}>{t("appSkills.haveRead")}</LabelAction>}>
          <Warnings of={skill} />
        </Card>
      )}
      {value?.text != null
        ? [{ path: INSTRUCTIONS_FILE, content: value.text }, ...ownFolderFirst(value.files)].map((file) => (
          <FileCard key={file.path} skill={name} file={file} saves={saves} isNewest={isNewest} askAgain={failed ? askAgain : undefined} />
        ))
        : (
          <Card label={t("appSkills.instructions")}>
            <div className="min-h-60 max-sm:bg-menu">{value ? <NoteRow>{t("appSkills.unreadable")}</NoteRow> : <UntilLoaded failed={failed} askAgain={askAgain} />}</div>
          </Card>
        )}
    </>
  );
}

function useAskBeforeLosing(name: string, isChanged: boolean, drop: () => void) {
  useEffect(() => {
    if (!isChanged) return;
    let isAsking = false;
    const letGo = holdLeaving({
      holds: () => true,
      leavingWasTried: async (leaveAnyway) => {
        if (isAsking) return;
        isAsking = true;
        const leaves = await askToCloseUnsaved(name);
        isAsking = false;
        if (!leaves) return;
        letGo();
        drop();
        leaveAnyway();
      },
    });
    return letGo;
  }, [name, isChanged]);
}

function FileCard({ skill, file: { path, content }, saves, isNewest, askAgain }: {
  skill: string;
  file: { path: string; content: string };
  saves: SkillSaves;
  isNewest: boolean;
  askAgain?: () => Promise<void>;
}) {
  const [draft, setDraft] = useState<{ from: string; text: string; wasSent?: true } | null>(null);
  const label = fileLabel(path), ofFile = fileSave(skill, path), busy = saves.busy(ofFile), failed = saves.failed(ofFile);
  const isOutdated = draft !== null && !busy && content !== draft.from, problem = isOutdated ? t("appSkills.changedMeanwhile") : !busy && draft?.wasSent && failed;
  useAskBeforeLosing(label, draft !== null && draft.text !== draft.from, () => setDraft(null));

  async function save(sent: { from: string; text: string }) {
    setDraft({ ...sent, wasSent: true });
    if (await saves.writeFile(skill, path, sent.text)) setDraft(null);
  }

  return (
    <Card label={label} action={askAgain ? <LabelAction onClick={() => void askAgain()}>{t("common.notRefreshed")}</LabelAction>
      : draft === null && <LabelAction aria-label={t("appSkills.editNamed", { name: label })} disabled={!isNewest} onClick={() => setDraft({ from: content, text: content })}>{t("appSkills.edit")}</LabelAction>}>
      <div className={cn("max-sm:bg-menu", path === INSTRUCTIONS_FILE && "min-h-60")}>
        <div className={rowCls}>
          {draft === null ? <pre className={textCls}>{content}</pre>
            : <BareTextArea autoFocus aria-label={label} readOnly={busy} value={draft.text} onValueChange={(text) => setDraft({ ...draft, text })} className={textCls} />}
        </div>
        {draft !== null && (
          <div className="flex items-center justify-end gap-2 p-1 ps-[var(--row-x,8px)]">
            {problem && <p role="alert" className="min-w-0 flex-1 text-[13px] leading-[18px] text-danger [overflow-wrap:anywhere]">{problem}</p>}
            <Button size="row" disabled={busy} onClick={() => setDraft(null)}>{t("common.cancel")}</Button>
            <Button look="primary" size="row" busy={busy} disabled={isOutdated || !isNewest || !draft.text.trim() || draft.text === content}
              onClick={() => void save(draft)}>{t("common.save")}</Button>
          </div>
        )}
      </div>
    </Card>
  );
}
