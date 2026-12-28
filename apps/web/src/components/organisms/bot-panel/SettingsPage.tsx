import type { ReactNode } from "react";

import { automaticBackupList } from "@/lib/automatic-backups";
import { t } from "@/lib/i18n";
import { memoriesOf } from "@/lib/memory-library";
import { shortPath } from "@/lib/short-path";
import { useBotMemory } from "@/state/server-data/bot-memory";
import { useStore, type Bot } from "@/state/store";
import type { useBotSettingsDerived } from "./useBotSettingsDerived";
import { useDeleteAllThreads } from "@/components/organisms/sidebar/BotMenuDelete";
import { useDesktopCapabilities } from "@/components/organisms/app-frame/DesktopCapabilities";
import { SoulField } from "./SoulField";
import { LIMIT_MODES, THREADS_USE } from "../../../../../../packages/shared/wire";
import { ApprovalsRow } from "./ApprovalsRow";
import { BackupAis, MAX_BACKUPS } from "./BackupAis";
import { RadioGroup } from "@/components/atoms/Radio";
import { BotConversations } from "./Conversations";
import type { SheetPage } from "@/components/organisms/bot-panel/modals/panel-modal";
import { Card } from "@/components/molecules/RowGroup";
import { ChoiceRow } from "@/components/molecules/ControlRows";
import { ItemRow, NavRow } from "@/components/molecules/Row";
import { Dropdown } from "@/components/molecules/Dropdown";
import { useJobsLine } from "@/components/organisms/jobs/use-jobs-line";
import { useSkillsLine } from "@/components/organisms/skills/use-skills";
import { memoryCount } from "./MemoryLibrary";
import { loadedLine } from "./loaded-line";

type Derived = ReturnType<typeof useBotSettingsDerived>;

const THREADS_USE_WORDS = { engine: "appSkills.threads.engine", bot: "appSkills.threads.bot" } as const;

function useMemoryLine(bot: Bot): string | undefined {
  const memoryOn = bot.memoryEnabled !== false;
  const memory = useBotMemory(bot.id, memoryOn);
  if (!memoryOn) return t("botPanel.memory.off");
  return loadedLine(memory, (view) => {
    const count = memoriesOf(view, "own").length;
    return count ? memoryCount(count) : t("botPanel.memory.nothingYet");
  });
}

export function SettingsPage({ bot, derived, onOpen, more }: {
  bot: Bot;
  derived: Derived;
  onOpen?: (page: SheetPage) => void;
  more?: ReactNode;
}) {
  const { state, dispatch } = useStore();
  const skillsLine = useSkillsLine(bot, derived.engine?.driverKind);
  const { capabilities } = useDesktopCapabilities();
  const memoryLine = useMemoryLine(bot);
  const jobsLine = useJobsLine(bot);
  const clearThreads = useDeleteAllThreads();
  const open = (page: SheetPage) => () => onOpen?.(page);

  const backupChain = bot.fallback ?? automaticBackupList(bot, state.instances, MAX_BACKUPS);
  const backups = backupChain.length === 0 ? t("botPanel.none")
    : bot.fallback ? t("botPanel.backups.count", { count: backupChain.length }) : t("botPanel.backupModel.automatic");

  return (
    <div data-panel-settings className="contents">
      <Card label={t("botPanel.section.thisBot")} anchor="uses">
        <NavRow data-panel-page="identity" title={t("botPanel.ui.botSettingsSectionsIdentity")} value={bot.title?.trim() || undefined} onClick={open("identity")} />
        <NavRow data-panel-page="instructions" title={t("botPanel.ui.botSettingsSimpleInstructions")} value={(bot.soul ?? "").trim() ? undefined : t("botPanel.none")} onClick={open("instructions")} />
        <NavRow data-panel-page="memory" title={t("botPanel.memoryRow")} value={memoryLine} onClick={open("memory")} />
        <NavRow data-panel-page="skills" title={t("botPanel.ui.botSettingsSimpleSkills")} value={skillsLine} onClick={open("skills")} />
        <NavRow data-panel-page="jobs" title={t("botPanel.jobs.title")} value={jobsLine} onClick={open("jobs")} />
        <ItemRow data-panel-row="threads-use" data-select-row="" title={t("appSkills.threads.title")}>
          <Dropdown data-panel-select="threads-use" label={t("appSkills.threads.title")} value={bot.threadsUse ?? "engine"}
            options={THREADS_USE.map((value) => ({ value, label: t(THREADS_USE_WORDS[value]) }))} onValueChange={(threadsUse) => derived.patch({ threadsUse })} />
        </ItemRow>
      </Card>

        <Card label={t("botPanel.ui.botSettingsSectionsAccess")} anchor="access">
          <ApprovalsRow bot={bot} onChange={(approvals) => derived.patch({ approvals })} />
          <NavRow data-panel-page="tools" title={t("botPanel.page.tools")} value={bot.toolScope !== undefined ? t("botPanel.tools.custom") : undefined} onClick={open("tools")} />
          <NavRow data-panel-page="permissions" title={t("botPanel.ui.botSettingsSectionsPermissions")} value={bot.chiefOfStaff ? t("botPanel.ui.permissionsChiefTitle") : undefined} onClick={open("permissions")} />
          <NavRow data-panel-page="folder" title={t("botPanel.page.folder")} value={bot.cwd ? shortPath(bot.cwd, capabilities.host?.homeDir) : t("botPanel.folder.private")} tooltip={bot.cwd ?? undefined} onClick={open("folder")} />
          <NavRow data-panel-page="backups" title={t("botPanel.page.backups")} value={backups} onClick={open("backups")} />
        </Card>

        <Card label={t("botPanel.section.actions")} anchor="actions">
          <NavRow data-panel-row="duplicate" drill={false} title={t("botPanel.actions.duplicate")} onClick={() => dispatch({ type: "duplicateBot", botId: bot.id })} />
          <NavRow data-panel-row="delete-all" drill={false} danger title={t("botPanel.ui.taskDeleteAllConversations")} onClick={() => clearThreads.ask(bot.id)} />
        </Card>
        {more}
      {clearThreads.dialog}
    </div>
  );
}

export function InstructionsPage({ bot, derived }: { bot: Bot; derived: Derived }) {
  return (
    <Card>
      <div className="px-2 py-1.5">
        <SoulField
          bot={bot}
          onPatch={derived.patch}
          label={t("botPanel.ui.botSettingsSimpleInstructions")}
          placeholder={t("botPanel.ui.botSettingsSimpleInstructionsPlaceholder", { name: bot.name })}
        />
      </div>
    </Card>
  );
}

const LIMIT_MODE_TEXT = {
  wait: { title: "botPanel.limitMode.wait", hint: "botPanel.limitMode.waitHint" },
  ask: { title: "botPanel.limitMode.ask", hint: "botPanel.limitMode.askHint" },
  free: { title: "botPanel.limitMode.free", hint: "botPanel.limitMode.freeHint" },
} as const;

export function LimitModeCard({ bot, derived }: { bot: Bot; derived: Derived }) {
  const mode = bot.limitMode ?? "wait";
  return (
    <Card label={t("botPanel.limitMode.title")} anchor="limit-mode" data-sheet-group="limit-mode" footnote={t("botPanel.limitMode.hint")}>
      <RadioGroup label={t("botPanel.limitMode.title")} value={mode} onValueChange={(limitMode) => derived.patch({ limitMode })} className="contents">
        {LIMIT_MODES.map((choice) => (
          <ChoiceRow
            key={choice}
            value={choice}
            data-panel-choice={`limit-${choice}`}
            title={t(LIMIT_MODE_TEXT[choice].title)}
            hint={t(LIMIT_MODE_TEXT[choice].hint)}
          />
        ))}
      </RadioGroup>
    </Card>
  );
}

export function BackupsPage({ bot, derived }: { bot: Bot; derived: Derived }) {
  return (
    <>
      <BackupAis bot={bot} onChange={(fallback) => derived.patch({ fallback: fallback.length ? fallback : null })} />
      <LimitModeCard bot={bot} derived={derived} />
    </>
  );
}

export function ThreadsPage({ bot }: { bot: Bot }) {
  return <BotConversations bot={bot} />;
}
