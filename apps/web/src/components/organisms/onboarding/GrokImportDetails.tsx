import { CalendarClock, ExternalLink, NotebookPen, Plug, Sparkles } from "@/icons";

import { t } from "@/lib/i18n";
import { scheduleLabel } from "@/lib/schedule-label";
import { routineTime, type PendingTeamImport } from "@/lib/team-import";
import type { GrokReview } from "../../../../../../packages/shared/grok-marketplace";
import type { PackageDocument } from "../../../../../../packages/shared/package-format";
import { TextButton } from "@/components/atoms/TextButton";
import { TimeField } from "@/components/molecules/RoutineForm";
import { ImportNote } from "./import-parts";

export function GrokImportDetails({ pending, grok, retimed, onTime, onOpen }: {
  pending: PendingTeamImport;
  grok: GrokReview;
  retimed: ReadonlySet<string>;
  onTime: (key: string, time: string) => void;
  onOpen: (url: string) => void;
}) {
  const routines = (pending.manifest as PackageDocument).package.routines ?? [];
  return (
    <>
      <div className="mt-4 flex flex-wrap items-center gap-2 text-label text-ink-secondary">
        <span>{t("grokImport.madeBy", { name: grok.creator })}</span>
        <TextButton look="accent" onClick={() => onOpen(grok.pageUrl)}>
          <span className="flex items-center gap-1">{t("grokImport.marketplacePage")}<ExternalLink size={12} /></span>
        </TextButton>
      </div>
      <ImportNote icon={NotebookPen} title={t("grokImport.memories", { profile: grok.memories.profile, log: grok.memories.log })}>
        <p className="mt-1">{t("grokImport.avatarShape", { shape: grok.avatarShape })}</p>
      </ImportNote>
      {grok.startingSkill && (
        <ImportNote icon={Sparkles} title={t("grokImport.startingSkill", { skill: grok.startingSkill })}>
          {grok.flaggedSkills.length > 0 && <p className="mt-1">{t("grokImport.flaggedSkills", { names: grok.flaggedSkills.join(", ") })}</p>}
        </ImportNote>
      )}
      {routines.length > 0 && (
        <ImportNote icon={CalendarClock} title={t("grokImport.routines")}>
          <ul className="mt-2 flex flex-col gap-2">
            {routines.map((routine) => {
              const read = grok.routines.find((entry) => entry.key === routine.key);
              const noTime = read?.timing === "none" && !retimed.has(routine.key);
              return (
                <li key={routine.key} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-medium text-ink">{routine.name}</span>
                  <span>{noTime ? t("grokImport.noTime") : scheduleLabel(routine.schedule)}</span>
                  {read?.timing === "words" && !retimed.has(routine.key) && <span>· {t("grokImport.readFromWords")}</span>}
                  {read?.shipsDisabled && <span>· {t("grokImport.shipsDisabled")}</span>}
                  <TimeField label={t("grokImport.routineTime", { name: routine.name })} value={noTime ? "" : routineTime(pending, routine.key)} onChange={(time) => { if (time) onTime(routine.key, time); }} />
                </li>
              );
            })}
          </ul>
        </ImportNote>
      )}
      {grok.plugins.length > 0 && (
        <ImportNote icon={Plug} title={t("grokImport.plugins", { names: grok.plugins.join(", ") })} />
      )}
      {grok.toolMentions.length > 0 && (
        <ImportNote title={t("grokImport.tools")}>
          <ul className="mt-1">
            {grok.toolMentions.map((mention) => (
              <li key={`${mention.kind}-${mention.name}`}>
                {t(mention.kind === "skill" ? "grokImport.toolSkill" : "grokImport.toolMemory", { name: mention.name, tools: mention.tools.join(", ") })}
              </li>
            ))}
          </ul>
        </ImportNote>
      )}
    </>
  );
}
