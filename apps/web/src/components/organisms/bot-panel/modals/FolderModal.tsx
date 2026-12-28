import { useEffect, useState } from "react";
import { WindowPresence } from "@/components/molecules/Window";

import { t } from "@/lib/i18n";
import { shortPath } from "@/lib/short-path";
import type { Bot } from "@/state/store";
import { RadioGroup } from "@/components/atoms/Radio";
import { TextField } from "@/components/atoms/TextField";
import { useDesktopCapabilities } from "@/components/organisms/app-frame/DesktopCapabilities";
import { useWorkingFolder } from "@/components/organisms/bot-panel/AccessSection";
import { Card } from "@/components/molecules/RowGroup";
import { ChoiceRow } from "@/components/molecules/ControlRows";
import { FormDialog, FormField } from "@/components/molecules/FormDialog";
import { NoteRow } from "@/components/molecules/Row";
import { SheetPane } from "@/components/molecules/SheetPane";

export function FolderModal({ bot }: { bot: Bot; onClose: () => void }) {
  const { capabilities } = useDesktopCapabilities();
  const home = capabilities.host?.homeDir;
  const { error, saving, canPick, save, pick } = useWorkingFolder(bot);
  const [typing, setTyping] = useState(false);

  return (
    <SheetPane data-panel-modal="folder" title={t("botPanel.page.folder")}>
      <Card data-sheet-group="folder" footnote={t("botPanel.folder.chats")}>
        <RadioGroup label={t("botPanel.page.folder")} value={bot.cwd ? "pick" : "private"} chooses="on-press" disabled={saving}
          onValueChange={(choice) => { if (choice === "private") void save(null); }} className="contents">
          <ChoiceRow
            value="private"
            data-panel-choice="private"
            title={t("botPanel.folder.own")}
            hint={t("botPanel.folder.ownHint")}
          />
          <ChoiceRow
            value="pick"
            data-panel-choice="pick"
            title={t("botPanel.folder.pick")}
            hint={bot.cwd ? <span data-folder-path title={bot.cwd}>{shortPath(bot.cwd, home)}</span> : t("botPanel.folder.pickHint")}
            onClick={() => (canPick ? void pick() : setTyping(true))}
          />
        </RadioGroup>
        {error && !typing && <NoteRow tone="warn">{error}</NoteRow>}
      </Card>
      <WindowPresence>{typing && (
        <FolderPathDialog key="folder-path-dialog"
          title={t("botPanel.ui.botAccessFolderTitle")}
          initial={bot.cwd ?? ""}
          saving={saving}
          error={error}
          onSave={(path) => save(path)}
          onClose={() => setTyping(false)}
        />
      )}</WindowPresence>
    </SheetPane>
  );
}

export function FolderPathDialog({ title, initial, saving, error, onSave, onClose }: {
  title: string;
  initial: string;
  saving: boolean;
  error: string | null;
  onSave: (path: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const [path, setPath] = useState(initial);
  const [sent, setSent] = useState(false);
  useEffect(() => {
    if (sent && !saving && !error) onClose();
  }, [sent, saving, error, onClose]);
  return (
    <FormDialog
      data-panel-modal="folder-path"
      title={title}
      canSave={Boolean(path.trim()) && path.trim() !== initial}
      busy={saving}
      error={sent ? error : null}
      onSave={() => { setSent(true); return onSave(path.trim()); }}
      onClose={onClose}
      nativeForm={{
        fields: [{
          id: "path",
          label: t("botPanel.ui.botAccessFolderTitle"),
          value: initial,
          placeholder: t("botPanel.ui.botAccessFolderPlaceholder"),
          kind: "text",
          monospaced: true,
          required: true,
          autoFocus: true,
        }],
        onSubmit: async (values) => {
          const trimmed = (values.path ?? "").trim();
          if (!trimmed || trimmed === initial) return null;
          const result = await onSave(trimmed);
          return typeof result === "string" ? result : null;
        },
      }}
    >
      <FormField label={t("botPanel.ui.botAccessFolderTitle")}>
        <TextField
          data-autofocus
          data-panel-form="folder-path"
          dir="auto"
          value={path}
          placeholder={t("botPanel.ui.botAccessFolderPlaceholder")}
          aria-label={title}
          onValueChange={setPath}
        />
      </FormField>
    </FormDialog>
  );
}
