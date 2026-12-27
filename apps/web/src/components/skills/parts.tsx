import { t } from "@/lib/i18n";
import { ItemRow, NoteRow, pillCls } from "../ListRows";
import { skillWarning, type BotSkill, type SkillSaves } from "./use-skills";

export function LoadFailed({ reload }: { reload: () => Promise<void> }) {
  return <ItemRow title={t("appSkills.loadFailed")}><button type="button" className={pillCls} onClick={() => void reload()}>{t("common.tryAgain")}</button></ItemRow>;
}

export function SaveFailed({ saves: { failed }, of }: { saves: SkillSaves; of: string }) {
  return failed?.name === of && <NoteRow tone="danger">{failed.text}</NoteRow>;
}

export const Warnings = ({ of: { warnings } }: { of: BotSkill }) => warnings.map((warning) => <NoteRow key={warning} tone="warn">{skillWarning(warning)}</NoteRow>);

export const Description = ({ of: { description } }: { of: { description: string } }) => <span data-tip-clipped={description} className="block truncate">{description}</span>;

export const SkillHint = ({ of: skill }: { of: BotSkill }) =>
  skill.waiting === "read" && skill.warnings[0] ? <span className="block whitespace-normal text-warning [overflow-wrap:anywhere]">{skillWarning(skill.warnings[0])}</span> : <Description of={skill} />;
