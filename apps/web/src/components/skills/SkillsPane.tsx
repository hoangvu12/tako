import { useState } from "react";
import { AnimatePresence } from "motion/react";

import { t } from "@/lib/i18n";
import { useDeviceApi } from "@/lib/other-device";
import { friendlyError } from "@/lib/plain-error";
import type { Bot } from "@/state/store";
import { ENGINES_WITH_SKILL_SWITCH, usesEngineSkills } from "../../../../../packages/shared/app-skills";
import type { useBotSettingsDerived } from "../bot-settings/useBotSettingsDerived";
import { Card, FormDialog, FormField, NavRow, NoteRow, OpenRow, SwitchRow, useSubPage } from "../ListRows";
import { textFieldCls } from "../ui/GrokDialog";
import { Toggle } from "../ui/Toggle";
import { Description, LoadFailed, SaveFailed, SkillHint } from "./parts";
import { SkillPage } from "./SkillPage";
import { useBotSkills, useSkillSaves, type BotSkill, type SkillSaves } from "./use-skills";

export function SkillsPane({ bot, derived }: { bot: Bot; derived: ReturnType<typeof useBotSettingsDerived> }) {
  const { at } = useSubPage();
  const { value, failed, reload } = useBotSkills(bot);
  const saves = useSkillSaves(bot, reload, at);
  const [adding, setAdding] = useState(false);
  const driverKind = derived.engine?.driverKind;

  if (at) {
    const skill = value?.skills.find((one) => !one.project && one.name === at);
    return skill ? <SkillPage key={at} bot={bot} skill={skill} saves={saves} /> : value && <Card><NoteRow>{t("appSkills.notThere")}</NoteRow></Card>;
  }
  const own = value?.skills.filter((skill) => !skill.project) ?? [], project = value?.skills.filter((skill) => skill.project) ?? [];
  return (
    <>
      {driverKind && ENGINES_WITH_SKILL_SWITCH.includes(driverKind) && (
        <Card>
          <SwitchRow data-panel-row="engine-skills" title={t("appSkills.engine.title")} hint={t("appSkills.engine.hint", { app: derived.engine!.displayName })}
            checked={usesEngineSkills(bot, driverKind)} onChange={() => derived.patch({ engineSkills: !usesEngineSkills(bot, driverKind) })} />
        </Card>
      )}
      <Card label={t("appSkills.own")}>
        {!value && failed && <LoadFailed reload={reload} />}
        {value && !own.length && <NoteRow>{t("appSkills.own.none")}</NoteRow>}
        {own.map((skill) => <OwnSkillRow key={skill.name} skill={skill} saves={saves} />)}
        {value && <NavRow drill={false} title={t("appSkills.link.row")} onClick={() => setAdding(true)} />}
      </Card>
      {project.length > 0 && (
        <Card label={t("appSkills.fromProject")}>
          {project.map((skill) => [
            <SwitchRow key={skill.name} data-panel-row={`skill:${skill.name}`} title={skill.name} hint={<Description of={skill} />} checked={skill.enabled} disabled={saves.busy(skill.name)}
              onChange={() => void saves.patch(skill.name, { enabled: !skill.enabled })} />,
            <SaveFailed key={`${skill.name} failed`} saves={saves} of={skill.name} />,
          ])}
        </Card>
      )}
      <AnimatePresence>{adding && <AddSkillLink key="link" bot={bot} onClose={() => { setAdding(false); void reload(); }} />}</AnimatePresence>
    </>
  );
}

function OwnSkillRow({ skill, saves }: { skill: BotSkill; saves: SkillSaves }) {
  const { open } = useSubPage();
  return (
    <>
      <OpenRow data-panel-row={`skill:${skill.name}`} title={skill.name} hint={<SkillHint of={skill} />} onOpen={() => open(skill.name, skill.name)}>
        <Toggle checked={skill.enabled} disabled={saves.busy(skill.name) || skill.waiting === "read"} aria-label={t("appSkills.useNamed", { name: skill.name })} onClick={() => void saves.patch(skill.name, { enabled: !skill.enabled })} />
      </OpenRow>
      <SaveFailed saves={saves} of={skill.name} />
    </>
  );
}

function AddSkillLink({ bot, onClose }: { bot: Bot; onClose: () => void }) {
  const api = useDeviceApi();
  const [source, setSource] = useState("");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setAdding(true);
    try {
      const { errors } = await api<{ errors: string[] }>(`/api/bots/${bot.id}/skills`, { method: "POST", body: JSON.stringify({ source: source.trim() }) });
      if (!errors.length) return onClose();
      setError(errors.join(" "));
    } catch (cause) {
      setError(friendlyError(cause, t("appSkills.link.failed")));
    }
    setAdding(false);
  }

  return (
    <FormDialog data-panel-modal="skill-link" title={t("appSkills.link.title")} saveLabel={adding ? t("appSkills.link.adding") : t("common.add")} canSave={Boolean(source.trim())} busy={adding}
      error={error} onSave={save} onClose={onClose}>
      <FormField label={t("appSkills.link.label")}>
        <input data-autofocus value={source} placeholder={t("appSkills.link.placeholder")} onChange={(event) => { setSource(event.target.value); setError(null); }} className={textFieldCls} />
      </FormField>
    </FormDialog>
  );
}
