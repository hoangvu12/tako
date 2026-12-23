import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import type { AppSkillWire } from "../../../../../packages/shared/app-skills";
import { BotAvatar } from "../Avatar";
import { Card, ItemRow, NoteRow, pillCls } from "../ListRows";
import { skillWarning, type SkillSaves } from "./use-skills";

export function LoadFailed({ reload }: { reload: () => Promise<void> }) {
  return <Card><ItemRow title={t("appSkills.loadFailed")}><button type="button" className={pillCls} onClick={() => void reload()}>{t("common.tryAgain")}</button></ItemRow></Card>;
}

export function SaveFailed({ saves: { failed }, of }: { saves: SkillSaves; of: string }) {
  return failed?.key === of && <NoteRow tone="danger">{failed.text}</NoteRow>;
}

export const matchesSearch = (query: string) => (skill: { name: string; description: string }) => `${skill.name} ${skill.description}`.toLowerCase().includes(query.trim().toLowerCase());

export function NoMatches({ query, onClear }: { query: string; onClear: () => void }) {
  return <Card><ItemRow title={t("appSkills.noMatch", { query: query.trim() })}><button type="button" className={pillCls} onClick={onClear}>{t("appSkills.clearSearch")}</button></ItemRow></Card>;
}

export const Warnings = ({ of: { warnings } }: { of: AppSkillWire }) => warnings.map((warning) => <NoteRow key={warning} tone="warn">{skillWarning(warning)}</NoteRow>);

export const Description = ({ of: { description } }: { of: { description: string } }) => <span data-tip-clipped={description} className="block truncate">{description}</span>;

export const SkillHint = ({ of: skill }: { of: AppSkillWire }) =>
  skill.waiting === "read" && skill.warnings[0] ? <span className="block whitespace-normal text-warning [overflow-wrap:anywhere]">{skillWarning(skill.warnings[0])}</span> : <Description of={skill} />;

export const BotFace = ({ bot, size }: { bot: Bot; size: number }) => <BotAvatar bot={bot} size={size} animated={false} trackPointer={false} />;
