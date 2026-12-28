import type { ReactNode } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { BotSkill, SkillSaves } from "@/state/server-data/bot-skills";
import { Button } from "@/components/atoms/Button";
import { ItemRow, NoteRow, rowCls } from "@/components/molecules/ListRows";
import { skillWarning } from "./use-skills";

export const INSTRUCTIONS_FILE = "SKILL.md";
export const fileLabel = (path: string) => (path === INSTRUCTIONS_FILE ? t("appSkills.instructions") : path);

export const Waiting = () => <div aria-busy="true" className={rowCls} />;

export const UntilLoaded = ({ failed, askAgain }: { failed: boolean; askAgain: () => Promise<void> }) => (
  failed ? <ItemRow title={t("appSkills.loadFailed")}><Button size="row" onClick={() => void askAgain()}>{t("common.tryAgain")}</Button></ItemRow> : <Waiting />
);

export const Warnings = ({ of: { warnings } }: { of: BotSkill }) => warnings.map((warning) => <NoteRow key={warning} tone="warn">{skillWarning(warning)}</NoteRow>);

const OneLine = ({ children, className }: { children: string; className?: string }) => <span data-tip-clipped={children} className={cn("block truncate", className)}>{children}</span>;

export function FailureOr({ of, saves, children }: { of: BotSkill; saves: SkillSaves; children: ReactNode }) {
  const failed = saves.failed(of.name);
  return failed ? <span role="alert"><OneLine className="text-danger">{failed}</OneLine></span> : children;
}

export function SkillHint({ of: skill }: { of: BotSkill }) {
  if (skill.waiting === "read" && skill.warnings[0]) return <span className="block whitespace-normal text-warning [overflow-wrap:anywhere]">{skillWarning(skill.warnings[0])}</span>;
  return <OneLine>{skill.description}</OneLine>;
}
