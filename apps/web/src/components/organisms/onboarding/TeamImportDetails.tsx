import { BookOpen, CalendarClock, Check, Crown, NotebookPen, Plug, Users } from "@/icons";

import { t } from "@/lib/i18n";
import type { PendingTeamImport } from "@/lib/team-import";
import { ImportFact, ImportNote, MemberLetter, PartTitle } from "./import-parts";

export function TeamImportDetails({ pending, importedNames }: {
  pending: PendingTeamImport;
  importedNames: string[];
}) {
  return (
    <>
      {pending.description && (
        <p className="max-w-2xl text-body leading-relaxed text-ink-secondary">{pending.description}</p>
      )}
      {pending.brief && (
        <ImportNote title={t("teamImport.brief")}>
          <p className="mt-1 line-clamp-4 whitespace-pre-wrap break-words">{pending.brief}</p>
        </ImportNote>
      )}
      {pending.kind === "package" && (
        <div className="mt-5 flex flex-wrap gap-2 text-small text-ink-secondary">
          {pending.chiefOfStaff && <ImportFact icon={Crown}>{t("templates.leads", { name: pending.chiefOfStaff })}</ImportFact>}
          {!(pending.library && !pending.playbooks) && <ImportFact icon={BookOpen}>{t("templates.playbooks", { count: pending.playbooks })}</ImportFact>}
          {!pending.library && <ImportFact icon={CalendarClock}>{pending.version === 2 ? t("teamImport.routinesPaused", { count: pending.routines }) : t("templates.pausedRoutines", { count: pending.routines })}</ImportFact>}
          {pending.version !== 2 && <ImportFact icon={Plug}>{t("templates.connections", { count: pending.apps.length })}</ImportFact>}
          {Boolean(pending.connections?.length) && <ImportFact icon={Plug}>{t("teamImport.connections", { count: pending.connections?.length ?? 0 })}</ImportFact>}
          {Boolean(pending.notes) && <ImportFact icon={NotebookPen}>{t("teamImport.notes", { count: pending.notes ?? 0 })}</ImportFact>}
          {Boolean(pending.presets?.length) && <ImportFact icon={Users}>{t("teamImport.presets", { count: pending.presets?.length ?? 0 })}</ImportFact>}
        </div>
      )}
      {Boolean(pending.skills?.length) && (
        <ImportNote title={pending.grok ? t("grokImport.skillsOn") : pending.version === 2 ? t("teamImport.skillsOff") : t("templates.skillsDisabled")}>
          <p className="mt-1 break-words">{pending.skills?.join(", ")}</p>
          {!pending.grok && <p className="mt-1">{pending.version === 2 ? t("teamImport.skillsReview") : t("templates.skillsReview")}</p>}
        </ImportNote>
      )}
      {pending.library && Boolean(pending.presets?.length) && (
        <ImportNote title={t("teamImport.presetList")}>
          <p className="mt-1 break-words">{pending.presets?.join(", ")}</p>
        </ImportNote>
      )}
      {Boolean(pending.offeredSkills?.length) && (
        <ImportNote title={t("teamImport.offeredSkills")}>
          <p className="mt-1 break-words">{pending.offeredSkills?.join(", ")}</p>
        </ImportNote>
      )}
      {Boolean(pending.connections?.length) && (
        <ImportNote title={t("teamImport.connections", { count: pending.connections?.length ?? 0 })}>
          <ul className="mt-1">
            {pending.connections?.map((connection, index) => (
              <li key={`${connection.label}-${index}`} className="truncate">{connection.label} · {connection.url}</li>
            ))}
          </ul>
        </ImportNote>
      )}
      {pending.members.length > 0 && <PartTitle className="mt-6">{t("templates.teamMembers")}</PartTitle>}
      <div className="mt-2 grid grid-cols-1 gap-x-10 md:grid-cols-2">
        {pending.members.map((member, index) => (
          <div key={`${member.name}-${index}`} className="flex min-h-[72px] items-center gap-3 px-1 py-3">
            {pending.pictures?.[index]
              ? <img src={pending.pictures[index]!} alt="" className="size-9 shrink-0 rounded-lg object-cover" />
              : <MemberLetter name={member.name} index={index} />}
            <div className="min-w-0">
              <div className="truncate text-body font-medium text-ink">{importedNames[index]}</div>
              {importedNames[index] !== member.name && <div className="text-small text-ink-secondary">{t("templates.newCopyOf", { name: member.name })}</div>}
              <div className="mt-0.5 truncate text-label text-ink-secondary">{member.title || t("templates.generalAssistant")}</div>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-6 flex items-start gap-2.5 text-label leading-relaxed text-ink-secondary">
        <Check size={15} className="mt-0.5 shrink-0 text-success" />
        <p>
          {pending.library
            ? t("teamImport.librarySafety")
            : pending.grok
            ? t("grokImport.safety")
            : pending.version === 2
            ? t("teamImport.sharedTeamSafety")
            : pending.kind === "package"
            ? t("templates.packageSafety")
            : t("templates.legacySafety")}
        </p>
      </div>
    </>
  );
}
