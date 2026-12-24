import type { ReactNode } from "react";

import { automaticBackupList } from "@/lib/automatic-backups";
import { t } from "@/lib/i18n";
import { shortPath } from "@/lib/short-path";
import { useStore, type Bot } from "@/state/store";
import { BotApiCard } from "../bot-settings/BotApiCard";
import type { useBotSettingsDerived } from "../bot-settings/useBotSettingsDerived";
import { useDeleteAllThreads } from "../BotMenuDelete";
import { useDesktopCapabilities } from "../DesktopCapabilities";
import { SoulField } from "../SoulField";
import { LIMIT_MODES, THREADS_USE } from "../../../../../packages/shared/wire";
import { BackupAis, MAX_BACKUPS } from "./BackupAis";
import { radioArrows, CheckRow, PillRow } from "./rows";
import { BotConversations } from "./Conversations";
import type { SheetPage } from "./modals/panel-modal";
import { Card, NavRow } from "../ListRows";
import { SelectPill } from "../ui/SelectPill";
import { useSkillsOnLine } from "../skills/use-skills";
import { useConnectedChatApps } from "./use-chat-apps";
import { useMemoryCount } from "./use-memory-library";
import { usePlaceChoices } from "./use-place-choices";

type Derived = ReturnType<typeof useBotSettingsDerived>;

const THREADS_USE_WORDS = { engine: "appSkills.threads.engine", bot: "appSkills.threads.bot" } as const;

function useMemoryLine(bot: Bot): string {
  const notes = useMemoryCount(bot) ?? 0;
  if (bot.memoryEnabled === false) return t("botPanel.memory.off");
  return notes === 0 ? t("botPanel.memory.nothingYet") : notes === 1 ? t("botPanel.memory.note") : t("botPanel.memory.notes", { count: notes });
}

/** The bot's settings as Grok-style list rows: what it knows, then what it can reach, each row opening its page of the
 * bot's settings in Settings (its Bots page); then its rare actions. The Advanced tab draws it; the model lives on Details. */
export function SettingsPage({ bot, derived, onOpen, more }: {
  bot: Bot;
  derived: Derived;
  onOpen?: (page: SheetPage) => void;
  /** rows that join the rest under More settings */
  more?: ReactNode;
}) {
  const { state, dispatch } = useStore();
  const skillsLine = useSkillsOnLine(bot, { on: "botPanel.skills.on", none: "botPanel.none" });
  const { capabilities } = useDesktopCapabilities();
  const memoryLine = useMemoryLine(bot);
  const { currentLabel } = usePlaceChoices(bot);
  const clearThreads = useDeleteAllThreads(true);
  const chatApps = useConnectedChatApps(bot);
  const open = (page: SheetPage) => () => onOpen?.(page);

  const backupChain = bot.fallback ?? automaticBackupList(bot, state.instances, MAX_BACKUPS);
  const backups = backupChain.length === 0 ? t("botPanel.none")
    : bot.fallback ? t("botPanel.backups.count", { count: backupChain.length }) : t("botPanel.backupModel.automatic");
  const editable = bot.yourAccess !== "view";

  return (
    <div data-panel-settings className="contents">
      <Card label={t("botPanel.section.thisBot")} anchor="uses">
        {/* grok's one-line rows: what it is on the left, its value on the right, as the Voice row is */}
        <NavRow data-panel-page="identity" title={t("botPanel.ui.botSettingsSectionsIdentity")} value={bot.title?.trim() || undefined} onClick={open("identity")} />
        <NavRow data-panel-page="instructions" title={t("botPanel.ui.botSettingsSimpleInstructions")} value={(bot.soul ?? "").trim() ? undefined : t("botPanel.none")} onClick={open("instructions")} />
        <NavRow data-panel-page="memory" title={t("botPanel.memoryRow")} value={memoryLine} onClick={open("memory")} />
        <NavRow data-panel-page="skills" title={t("botPanel.ui.botSettingsSimpleSkills")} value={skillsLine} onClick={open("skills")} />
        <PillRow row="threads-use" label={t("appSkills.threads.title")}>
          <SelectPill data-panel-select="threads-use" aria-label={t("appSkills.threads.title")} value={bot.threadsUse ?? "engine"} disabled={!editable}
            options={THREADS_USE.map((value) => ({ value, label: t(THREADS_USE_WORDS[value]) }))} onChange={(threadsUse) => derived.patch({ threadsUse })} />
        </PillRow>
      </Card>

        <Card label={t("botPanel.ui.botSettingsSectionsAccess")} anchor="access">
          <NavRow data-panel-page="where" title={t("botPanel.ui.computerSimpleWhereWorks", { name: bot.name })} value={currentLabel} onClick={open("where")} />
          <NavRow data-panel-page="tools" title={t("botPanel.page.tools")} value={bot.toolScope !== undefined ? t("botPanel.tools.custom") : undefined} onClick={open("tools")} />
          <NavRow data-panel-page="permissions" title={t("botPanel.ui.botSettingsSectionsPermissions")} value={bot.chiefOfStaff ? t("botPanel.ui.permissionsChiefTitle") : undefined} onClick={open("permissions")} />
          <NavRow data-panel-page="chatApps" title={t("chatApps.title")} value={chatApps} onClick={open("chatApps")} />
          <NavRow data-panel-page="folder" title={t("botPanel.page.folder")} value={bot.cwd ? shortPath(bot.cwd, capabilities.host?.homeDir) : t("botPanel.folder.private")} tooltip={bot.cwd ?? undefined} onClick={open("folder")} />
          <NavRow data-panel-page="backups" title={t("botPanel.page.backups")} value={backups} onClick={open("backups")} />
        </Card>

        {editable && (
          <Card label={t("botPanel.section.actions")} anchor="actions">
            <NavRow data-panel-row="duplicate" drill={false} title={t("botPanel.actions.duplicate")} onClick={() => dispatch({ type: "duplicateBot", botId: bot.id })} />
            <NavRow data-panel-row="delete-all" drill={false} danger title={t("botPanel.ui.taskDeleteAllConversations")} onClick={() => clearThreads.ask(bot.id)} />
          </Card>
        )}
        {more}
      {clearThreads.dialog}
    </div>
  );
}

/** Instructions on their own page: the bot's soul, saved as it is typed. */
export function InstructionsPage({ bot, derived }: { bot: Bot; derived: Derived }) {
  return (
    <Card>
      <div className="px-2 py-1.5">
        <SoulField
          bot={bot}
          onPatch={derived.patch}
          simple={{ label: t("botPanel.ui.botSettingsSimpleInstructions"), placeholder: t("botPanel.ui.botSettingsSimpleInstructionsPlaceholder", { name: bot.name }) }}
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

/** "When the AI hits a limit": wait for the reset, ask, or the free model. */
export function LimitModeCard({ bot, derived }: { bot: Bot; derived: Derived }) {
  const mode = bot.limitMode ?? "wait";
  const editable = bot.yourAccess !== "view";
  return (
    <Card label={t("botPanel.limitMode.title")} anchor="limit-mode" data-sheet-group="limit-mode" footnote={t("botPanel.limitMode.hint")}>
      <div role="radiogroup" aria-label={t("botPanel.limitMode.title")} onKeyDown={radioArrows} className="contents">
        {LIMIT_MODES.map((choice) => (
          <CheckRow
            role="radio"
            key={choice}
            data-panel-choice={`limit-${choice}`}
            title={t(LIMIT_MODE_TEXT[choice].title)}
            hint={t(LIMIT_MODE_TEXT[choice].hint)}
            checked={mode === choice}
            tabIndex={mode === choice ? 0 : -1}
            disabled={!editable}
            onClick={() => { if (mode !== choice) derived.patch({ limitMode: choice }); }}
          />
        ))}
      </div>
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

export function ApiPage({ bot }: { bot: Bot }) {
  return <BotApiCard bot={bot} webhooksLink />;
}
