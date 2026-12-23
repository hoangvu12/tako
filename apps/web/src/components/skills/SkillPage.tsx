import { cn } from "@/lib/cn";
import { listOf } from "@/lib/event-of";
import { t } from "@/lib/i18n";
import { switchSet, type AppSkillWire } from "../../../../../packages/shared/app-skills";
import { askConfirm } from "../ConfirmDialog";
import { Card, ItemRow, NavRow, NoteRow, pillCls, pillPrimaryCls, rowCls, RowText, SwitchRow, useSubPage } from "../ListRows";
import { Toggle } from "../ui/Toggle";
import { BotFace, LoadFailed, SaveFailed, Warnings } from "./parts";
import type { SkillsView } from "./SkillsPane";
import { skillAppName, switchKey, switchLocked, useSkillsRead } from "./use-skills";

export function SkillPage({ skill, view: { bots, saves } }: { skill: AppSkillWire; view: SkillsView }) {
  const { open, back } = useSubPage();
  const { name, update, everyBot } = skill;
  const busy = saves.busy(skill.id);
  const users = bots.filter((bot) => switchSet(bot, skill));

  async function remove() {
    const body = everyBot ? t("appSkills.remove.fromEvery") : users.length ? t("appSkills.remove.from", { names: listOf(users.map((bot) => bot.name)) }) : t("appSkills.remove.fromNone");
    if (await askConfirm({ title: t("appSkills.remove.title", { name }), body, confirmLabel: t("confirm.remove") }) && await saves.remove(skill)) back();
  }

  return (
    <>
      <Card>
        <NavRow title={skill.description} value={t("appSkills.read")} onClick={() => open(`read:${skill.id}`, name)} />
        {update && (
          <ItemRow title={update.app === "folder" ? t("appSkills.changedInFolder") : t("appSkills.changedIn", { app: skillAppName(update.app) })}>
            <button type="button" className={cn(pillCls, "shrink-0")} disabled={busy} onClick={() => void saves.update(skill)}>{t("appSkills.update")}</button>
          </ItemRow>
        )}
        {skill.waiting === "read" && <NoteRow tone="warn">{t("appSkills.waits.read")}</NoteRow>}
        {skill.waiting === "files" && <NoteRow>{t("appSkills.waits.files")}</NoteRow>}
        {skill.personOnly && <NoteRow>{t("appSkills.personOnly", { command: `/${name}` })}</NoteRow>}
        <SaveFailed saves={saves} of={skill.id} />
      </Card>
      <Card label={t("appSkills.bots")}>
        <SwitchRow title={t("appSkills.everyBot")} hint={t("appSkills.everyBotHint")} checked={everyBot === true} disabled={busy || (skill.waiting === "read" && !everyBot)} onChange={() => void saves.setEveryBot(skill, !everyBot)} />
        {bots.flatMap((bot) => {
          const on = switchSet(bot, skill), key = switchKey(bot, skill.id);
          return [
            <div key={bot.id} data-panel-row={`bot:${bot.name}`} className={rowCls}>
              <BotFace bot={bot} />
              <RowText title={bot.name} hint={bot.deviceOffline && t("otherDevice.offline.row", { device: bot.device?.name ?? "" })} />
              <Toggle checked={on} disabled={switchLocked(bot, skill) || saves.busy(key)} aria-label={bot.name} onClick={() => void saves.setForBot(bot, skill, !on)} />
            </div>,
            <SaveFailed key={key} saves={saves} of={key} />,
          ];
        })}
      </Card>
      <Card><NavRow title={t("appSkills.remove.row")} drill={false} disabled={busy} onClick={() => void remove()} /></Card>
    </>
  );
}

/** A skill's own text and files, as written: nothing in it is drawn or followed. */
export function ReadSkill({ skill, view }: { skill: AppSkillWire; view: SkillsView }) {
  const { back } = useSubPage();
  const { value, failed, reload } = useSkillsRead<{ text: string | null; files: Array<{ path: string; content: string }> }>(`/api/app-skills/${skill.id}`, view.deviceId);
  if (!value) return failed && <LoadFailed reload={reload} />;
  const waits = skill.waiting === "read";
  return (
    <>
      {waits && <Card label={t("appSkills.found")}><Warnings of={skill} /></Card>}
      {value.text === null ? !waits && <Card><NoteRow>{t("appSkills.unreadable")}</NoteRow></Card> : <SkillText text={value.text} />}
      {value.files.map((file) => <SkillText key={file.path} path={file.path} text={file.content} />)}
      {waits && value.text !== null && (
        <div className="flex flex-col items-end gap-2">
          <SaveFailed saves={view.saves} of={skill.id} />
          <button type="button" className={pillPrimaryCls} disabled={view.saves.busy(skill.id)} onClick={() => void view.saves.markRead(skill).then((saved) => { if (saved) back(); })}>{t("appSkills.haveRead")}</button>
        </div>
      )}
    </>
  );
}

function SkillText({ path, text }: { path?: string; text: string }) {
  return <Card label={path}><pre className="m-0 whitespace-pre-wrap px-2 py-1.5 font-mono text-[12px] leading-[18px] text-ink [overflow-wrap:anywhere]">{text}</pre></Card>;
}
