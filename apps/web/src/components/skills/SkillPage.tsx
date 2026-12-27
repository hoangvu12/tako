import { useState } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { askConfirm } from "../ConfirmDialog";
import { Card, LabelAction, NavRow, NoteRow, pillCls, pillPrimaryCls, rowCls, SwitchRow, useSubPage } from "../ListRows";
import { LoadFailed, SaveFailed, Warnings } from "./parts";
import { useSkillsRead, type BotSkill, type SkillSaves } from "./use-skills";

const textCls = "m-0 min-w-0 flex-1 whitespace-pre-wrap font-mono text-[12px] leading-[18px] text-ink [overflow-wrap:anywhere]";

export function SkillPage({ bot, skill, saves }: { bot: Bot; skill: BotSkill; saves: SkillSaves }) {
  const { back } = useSubPage();
  const { name } = skill, busy = saves.busy(name), toRead = skill.waiting === "read";
  const { value, failed, reload } = useSkillsRead<{ text: string | null; files: Array<{ path: string; content: string }> }>(`/api/bots/${bot.id}/skills/${name}`);
  const [draft, setDraft] = useState<string | null>(null);

  async function remove() {
    if (await askConfirm({ title: t("appSkills.delete.title", { name }), body: t("appSkills.delete.body", { bot: bot.name }), confirmLabel: t("confirm.remove") }) && await saves.remove(name)) back();
  }
  async function save(text: string) {
    if (!await saves.patch(name, { text })) return;
    await reload();
    setDraft(null);
  }

  return (
    <>
      <Card>
        <SwitchRow title={t("appSkills.use")} hint={skill.description} checked={skill.enabled} disabled={busy || toRead} onChange={() => void saves.patch(name, { enabled: !skill.enabled })} />
        {toRead && <NoteRow tone="warn">{t("appSkills.waits.read")}</NoteRow>}
        {skill.personOnly && <NoteRow>{t("appSkills.personOnly", { command: `/${name}` })}</NoteRow>}
        <SaveFailed saves={saves} of={name} />
      </Card>
      {toRead && (
        <Card label={t("appSkills.found")} action={value?.text && <LabelAction disabled={busy} onClick={() => void saves.patch(name, { read: true })}>{t("appSkills.haveRead")}</LabelAction>}>
          <Warnings of={skill} />
        </Card>
      )}
      {!value ? failed && <Card><LoadFailed reload={reload} /></Card>
        : value.text === null ? <Card><NoteRow>{t("appSkills.unreadable")}</NoteRow></Card>
        : (
          <Card label={t("appSkills.instructions")} action={draft === null && <LabelAction onClick={() => setDraft(value.text)}>{t("appSkills.edit")}</LabelAction>}>
            <div className={rowCls}>
              {draft === null ? <pre className={textCls}>{value.text}</pre>
                : <textarea autoFocus aria-label={t("appSkills.instructions")} value={draft} onChange={(event) => setDraft(event.target.value)} className={cn(textCls, "field-sizing-content resize-none bg-transparent outline-none")} />}
            </div>
            {draft !== null && (
              <div className="flex justify-end gap-2 p-1">
                <button type="button" className={pillCls} disabled={busy} onClick={() => setDraft(null)}>{t("common.cancel")}</button>
                <button type="button" className={pillPrimaryCls} disabled={busy || !draft.trim() || draft === value.text} onClick={() => void save(draft)}>{t("common.save")}</button>
              </div>
            )}
          </Card>
        )}
      {value?.files.map((file) => <Card key={file.path} label={file.path}><div className={rowCls}><pre className={textCls}>{file.content}</pre></div></Card>)}
      <Card><NavRow title={t("appSkills.delete.row")} drill={false} danger disabled={busy} onClick={() => void remove()} /></Card>
    </>
  );
}
