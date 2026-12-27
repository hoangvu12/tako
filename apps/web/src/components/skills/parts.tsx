import type { ReactNode } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { BotSkill, SkillSaves } from "@/state/server-data/bot-skills";
import { ItemRow, NoteRow, pillCls } from "../ListRows";
import { skillWarning } from "./use-skills";

export function LoadFailed({ askAgain }: { askAgain: () => Promise<void> }) {
  return <ItemRow title={t("appSkills.loadFailed")}><button type="button" className={pillCls} onClick={() => void askAgain()}>{t("common.tryAgain")}</button></ItemRow>;
}

export const Warnings = ({ of: { warnings } }: { of: BotSkill }) => warnings.map((warning) => <NoteRow key={warning} tone="warn">{skillWarning(warning)}</NoteRow>);

const OneLine = ({ children, className }: { children: string; className?: string }) => <span data-tip-clipped={children} className={cn("block truncate", className)}>{children}</span>;

export const FailureOr = ({ of, saves: { failed }, children }: { of: BotSkill; saves: SkillSaves; children: ReactNode }) =>
  failed?.of === of.name ? <span role="alert"><OneLine className="text-danger">{failed.text}</OneLine></span> : children;

export function SkillHint({ of: skill }: { of: BotSkill }) {
  if (skill.waiting === "read" && skill.warnings[0]) return <span className="block whitespace-normal text-warning [overflow-wrap:anywhere]">{skillWarning(skill.warnings[0])}</span>;
  return <OneLine>{skill.description}</OneLine>;
}
