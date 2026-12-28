import { useState } from "react";
import { AnimatePresence } from "motion/react";

import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { useAddSkillsFromLink, useBotSkills, useSkillSaves, type BotSkill, type SkillSaves } from "@/state/server-data/bot-skills";
import { useStore, type Bot } from "@/state/store";
import { ENGINES_WITH_SKILL_SWITCH, usesEngineSkills } from "../../../../../../packages/shared/app-skills";
import type { useBotSettingsDerived } from "@/components/organisms/bot-panel/useBotSettingsDerived";
import { Card, FormDialog, FormField, LabelAction, NavRow, NoteRow, OpenRow, SwitchRow, useSubPage } from "@/components/molecules/ListRows";
import { textFieldCls } from "@/components/molecules/GrokDialog";
import { Toggle } from "@/components/atoms/Toggle";
import { FailureOr, UntilLoaded, SkillHint, Waiting } from "./parts";
import { SkillPage } from "./SkillPage";

export function SkillsPane({ bot, derived }: { bot: Bot; derived: ReturnType<typeof useBotSettingsDerived> }) {
  const { at } = useSubPage();
  const { state } = useStore();
  const { value, failed, askAgain } = useBotSkills(bot);
  const saves = useSkillSaves(bot);
  const [adding, setAdding] = useState(false);
  const driverKind = derived.engine?.driverKind;
  const hasEngineSwitch = driverKind !== undefined && ENGINES_WITH_SKILL_SWITCH.includes(driverKind);
  const isEngineSwitchOn = driverKind !== undefined && usesEngineSkills(bot, driverKind);

  if (at) {
    const skill = value?.skills.find((one) => !one.project && one.name === at);
    if (skill) return <SkillPage key={at} bot={bot} skill={skill} saves={saves} />;
    return <Card>{value ? <NoteRow>{t("appSkills.notThere")}</NoteRow> : <UntilLoaded failed={failed} askAgain={askAgain} />}</Card>;
  }
  if (!state.instances.length) return <Card><Waiting /></Card>;
  const own = value?.skills.filter((skill) => !skill.project) ?? [], project = value?.skills.filter((skill) => skill.project) ?? [];
  return (
    <>
      {hasEngineSwitch && (
        <Card>
          <SwitchRow data-panel-row="engine-skills" title={t("appSkills.engine.title")} hint={t("appSkills.engine.hint", { app: derived.engine?.displayName ?? "" })}
            checked={isEngineSwitchOn} onChange={() => derived.patch({ engineSkills: !isEngineSwitchOn })} />
        </Card>
      )}
      <Card label={t("appSkills.own")} action={value && failed && <LabelAction onClick={() => void askAgain()}>{t("common.notRefreshed")}</LabelAction>}>
        <NavRow drill={false} title={t("appSkills.link.row")} onClick={() => setAdding(true)} />
        {!value && <UntilLoaded failed={failed} askAgain={askAgain} />}
        {value && !own.length && <NoteRow>{t("appSkills.own.none")}</NoteRow>}
        {own.map((skill) => <OwnSkillRow key={skill.name} skill={skill} saves={saves} />)}
      </Card>
      {project.length > 0 && (
        <Card label={t("appSkills.fromProject")}>
          {project.map((skill) => (
            <SwitchRow key={skill.name} data-panel-row={`skill:${skill.name}`} title={skill.name} hint={<FailureOr of={skill} saves={saves}><SkillHint of={skill} /></FailureOr>} checked={skill.enabled}
              onChange={() => void saves.switchTo(skill.name, !skill.enabled)} />
          ))}
        </Card>
      )}
      <AnimatePresence>{adding && <AddSkillLink key="link" bot={bot} onClose={() => setAdding(false)} />}</AnimatePresence>
    </>
  );
}

function OwnSkillRow({ skill, saves }: { skill: BotSkill; saves: SkillSaves }) {
  const { open } = useSubPage();
  return (
    <OpenRow data-panel-row={`skill:${skill.name}`} title={skill.name} hint={<FailureOr of={skill} saves={saves}><SkillHint of={skill} /></FailureOr>} onOpen={() => open(skill.name, skill.name)}>
      <Toggle checked={skill.enabled} disabled={saves.busy(skill.name) || skill.waiting === "read"} aria-label={t("appSkills.useNamed", { name: skill.name })} onClick={() => void saves.switchTo(skill.name, !skill.enabled)} />
    </OpenRow>
  );
}

function AddSkillLink({ bot, onClose }: { bot: Bot; onClose: () => void }) {
  const addFromLink = useAddSkillsFromLink(bot);
  const [source, setSource] = useState("");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setAdding(true);
    try {
      const { errors } = await addFromLink(source.trim());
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
