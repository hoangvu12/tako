import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import type { AppSkillWire } from "../../../../../packages/shared/app-skills";
import { Search } from "../../icons";
import { BotAvatar } from "../Avatar";
import { Card, ItemRow, NoteRow, pillCls } from "../ListRows";
import { textFieldCls } from "../ui/GrokDialog";
import { skillWarning, type SkillSaves } from "./use-skills";

export function LoadFailed({ reload }: { reload: () => Promise<void> }) {
  return <Card><ItemRow title={t("appSkills.loadFailed")}><button type="button" className={pillCls} onClick={() => void reload()}>{t("common.tryAgain")}</button></ItemRow></Card>;
}

export function SaveFailed({ saves: { failed }, of }: { saves: SkillSaves; of: string }) {
  return failed?.key === of && <NoteRow tone="danger">{failed.text}</NoteRow>;
}

export function SearchSkills({ value, onChange, label = t("appSkills.search") }: { value: string; onChange: (value: string) => void; label?: string }) {
  return (
    <div className="relative min-w-0 flex-1">
      <Search size={13} aria-hidden="true" className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-ink-secondary" />
      <input type="search" value={value} onChange={(event) => onChange(event.target.value)} className={cn(textFieldCls, "h-[30px] ps-8 touch:h-10 [&::-webkit-search-cancel-button]:hidden")} placeholder={label} aria-label={label} />
    </div>
  );
}

export const matchesSearch = (query: string) => (skill: { name: string; description: string }) => `${skill.name} ${skill.description}`.toLowerCase().includes(query.trim().toLowerCase());

export function NoMatches({ query, onClear }: { query: string; onClear: () => void }) {
  return <Card><ItemRow title={t("appSkills.noMatch", { query: query.trim() })}><button type="button" className={pillCls} onClick={onClear}>{t("appSkills.clearSearch")}</button></ItemRow></Card>;
}

export const Warnings = ({ of: { warnings } }: { of: AppSkillWire }) => warnings.map((warning) => <NoteRow key={warning} tone="warn">{skillWarning(warning)}</NoteRow>);

export const Description = ({ of: { description } }: { of: { description: string } }) => <span data-tip-clipped={description} className="block truncate">{description}</span>;

export const SkillHint = ({ of: skill }: { of: AppSkillWire }) =>
  skill.waiting === "read" && skill.warnings[0] ? <span className="block whitespace-normal text-warning [overflow-wrap:anywhere]">{skillWarning(skill.warnings[0])}</span> : <Description of={skill} />;

export function SameWidth({ words, shown }: { words: readonly string[]; shown: string | undefined }) {
  return <span className="grid justify-items-center">{words.map((word) => <span key={word} aria-hidden={word !== shown || undefined} className={cn("[grid-area:1/1]", word !== shown && "invisible")}>{word}</span>)}</span>;
}

export const BotFace = ({ bot }: { bot: Bot }) => <BotAvatar bot={bot} size={20} animated={false} trackPointer={false} />;
