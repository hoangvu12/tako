import { useState, type ReactNode } from "react";
import { FolderOpen } from "@/icons";
import { t } from "@/lib/i18n";
import { shortPath } from "@/lib/short-path";
import type { Bot } from "@/state/store";
import { TextField } from "@/components/atoms/TextField";
import { Button } from "@/components/atoms/Button";
import { useDesktopCapabilities } from "@/components/organisms/app-frame/DesktopCapabilities";
import { useWorkingFolder } from "./AccessSection";
import type { useBotSettingsDerived } from "./useBotSettingsDerived";
import { BotRoutines } from "@/components/organisms/routines/BotRoutines";
import { BackupsPage, InstructionsPage, SettingsPage, ThreadsPage } from "./SettingsPage";
import { LibraryPage } from "./LibraryTab";
import { FilesPage } from "@/components/organisms/documents/FilesSection";
import { useOpenDocument } from "@/components/organisms/documents/document-data";
import { DocumentPage } from "@/components/organisms/documents/DocumentPage";
import type { SimplePageId } from "./page-registry";
import { Card } from "@/components/molecules/RowGroup";
import { NoteRow, rowCls } from "@/components/molecules/Row";
import { CheckRow } from "@/components/molecules/ControlRows";
import { MemoryList } from "./MemoryLibrary";
import { useMemoryLibrary } from "./use-memory-library";

type Derived = ReturnType<typeof useBotSettingsDerived>;

export interface PageContext {
  bot: Bot;
  derived: Derived;
}

export function RoutinesPage({ bot }: PageContext) {
  return <BotRoutines bot={bot} label={false} />;
}

export function MemoryPage({ bot }: PageContext) {
  const library = useMemoryLibrary(bot);
  if (!library.memoryOn) return <Card><NoteRow>{t("botPanel.library.memoryOff", { name: bot.name })}</NoteRow></Card>;
  return <MemoryList bot={bot} library={library} place="own" />;
}

export function FolderPage({ bot }: PageContext) {
  const { capabilities } = useDesktopCapabilities();
  const home = capabilities.host?.homeDir;
  const { draft, setDraft, error, saving, canPick, save, pick } = useWorkingFolder(bot);
  const [choosing, setChoosing] = useState(false);
  const chosen = Boolean(bot.cwd) || choosing;

  const choose = () => {
    if (canPick) {
      void pick();
      return;
    }
    setChoosing(true);
  };

  return (
    <>
      <Card>
        <CheckRow
          role="radio"
          data-panel-choice="private"
          title={t("botPanel.folder.own")}
          hint={t("botPanel.folder.ownHint")}
          checked={!chosen}
          disabled={saving}
          onClick={() => {
            setChoosing(false);
            if (bot.cwd) void save(null);
          }}
        />
        <CheckRow
          role="radio"
          data-panel-choice="pick"
          title={t("botPanel.folder.pick")}
          hint={t("botPanel.folder.pickHint")}
          checked={chosen}
          disabled={saving}
          onClick={() => { if (!bot.cwd) choose(); }}
        />
      </Card>
      {chosen && (
        <Card>
          {canPick ? (
            <div className={rowCls}>
              <div data-selectable="" className="min-w-0 flex-1 truncate px-0.5 font-mono text-[13px] leading-[18px] text-ink" title={bot.cwd}>
                {bot.cwd ? shortPath(bot.cwd, home) : <span className="text-ink-secondary">{t("botPanel.ui.botAccessFolderPrivate")}</span>}
              </div>
              <Button size="row" busy={saving} icon={<FolderOpen />} data-panel-action="pick-folder" onClick={() => void pick()}>
                {t("botPanel.ui.botAccessFolderChoose")}
              </Button>
            </div>
          ) : (
            <form
              data-panel-form="folder-path"
              className={rowCls}
              onSubmit={(event) => {
                event.preventDefault();
                const path = (draft ?? bot.cwd ?? "").trim();
                if (path) void save(path);
              }}
            >
              <TextField
                size="row"
                value={draft ?? bot.cwd ?? ""}
                placeholder={t("botPanel.ui.botAccessFolderPlaceholder")}
                aria-label={t("botPanel.ui.botAccessFolderTitle")}
                onValueChange={setDraft}
                className="flex-1"
              />
              <Button size="row" type="submit" busy={saving} disabled={draft === null}>{t("botPanel.ui.botAccessFolderSave")}</Button>
            </form>
          )}
          {error && <NoteRow tone="warn">{error}</NoteRow>}
        </Card>
      )}
    </>
  );
}

export function PageBody({ page, onOpen, editingInstructions: _editing, onEditInstructions: _onEdit, ...context }: PageContext & {
  page: SimplePageId;
  onOpen?: (page: SimplePageId) => void;
  editingInstructions?: boolean;
  onEditInstructions?: (open: boolean) => void;
}): ReactNode {
  switch (page) {
    case "settings":
      return <SettingsPage {...context} />;
    case "routines":
      return <RoutinesPage {...context} />;
    case "memory":
      return <MemoryPage {...context} />;
    case "folder":
      return <FolderPage {...context} />;
    case "instructions":
      return <InstructionsPage {...context} />;
    case "backups":
      return <BackupsPage {...context} />;
    case "threads":
      return <ThreadsPage {...context} />;
    case "library":
      return <LibraryPage bot={context.bot} />;
    case "files":
      return <FilesPage bot={context.bot} onOpen={onOpen ?? (() => {})} />;
    case "document":
      return <OpenedDocument bot={context.bot} />;
  }
}

function OpenedDocument({ bot }: { bot: Bot }) {
  const opened = useOpenDocument();
  const id = opened?.botId === bot.id ? opened.id : null;
  return <DocumentPage key={id} bot={bot} id={id} />;
}
