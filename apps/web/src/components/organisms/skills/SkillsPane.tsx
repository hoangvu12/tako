import { useState } from "react";
import { WindowPresence } from "@/components/molecules/Window";

import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { useAddSkillsFromLink, useBotSkills, useSkillSaves, type BotSkill, type SkillSaves } from "@/state/server-data/bot-skills";
import { useStore, type Bot } from "@/state/store";
import { ENGINES_WITH_SKILL_SWITCH, usesEngineSkills } from "../../../../../../packages/shared/app-skills";
import { TextField } from "@/components/atoms/TextField";
import type { useBotSettingsDerived } from "@/components/organisms/bot-panel/useBotSettingsDerived";
import { Card } from "@/components/molecules/RowGroup";
import { FormDialog, FormField } from "@/components/molecules/FormDialog";
import { NavRow, NoteRow, OpenRow } from "@/components/molecules/Row";
import { SwitchRow } from "@/components/molecules/ControlRows";
import { useSubPage } from "@/components/molecules/sub-page";
import { Switch } from "@/components/atoms/Switch";
import { FailureOr, SkillHint } from "./parts";
import { SkillPage } from "./SkillPage";
import { NotRefreshed, UntilLoaded, Waiting } from "@/components/molecules/LoadFailed";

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
    return <Card>{value ? <NoteRow>{t("appSkills.notThere")}</NoteRow> : <UntilLoaded of={{ failed, askAgain }} failure={t("appSkills.loadFailed")} />}</Card>;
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
      <Card label={t("appSkills.own")} action={<NotRefreshed of={{ value, failed, askAgain }} />}>
        <NavRow drill={false} title={t("appSkills.link.row")} onClick={() => setAdding(true)} />
        {!value && <UntilLoaded of={{ failed, askAgain }} failure={t("appSkills.loadFailed")} />}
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
      <WindowPresence>{adding && <AddSkillLink key="link" bot={bot} onClose={() => setAdding(false)} />}</WindowPresence>
    </>
  );
}

function OwnSkillRow({ skill, saves }: { skill: BotSkill; saves: SkillSaves }) {
  const { open } = useSubPage();
  return (
    <OpenRow data-panel-row={`skill:${skill.name}`} title={skill.name} hint={<FailureOr of={skill} saves={saves}><SkillHint of={skill} /></FailureOr>} onOpen={() => open(skill.name, skill.name)}>
      <Switch checked={skill.enabled} disabled={saves.busy(skill.name) || skill.waiting === "read"} aria-label={t("appSkills.useNamed", { name: skill.name })} onCheckedChange={(on) => void saves.switchTo(skill.name, on)} />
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
    <FormDialog data-panel-modal="skill-link" title={t("appSkills.link.title")} saveLabel={t("common.add")} busyLabel={t("appSkills.link.adding")} canSave={Boolean(source.trim())} busy={adding}
      error={error} onSave={save} onClose={onClose}>
      <FormField label={t("appSkills.link.label")}>
        <TextField data-autofocus value={source} placeholder={t("appSkills.link.placeholder")} onValueChange={(next) => { setSource(next); setError(null); }} />
      </FormField>
    </FormDialog>
  );
}
