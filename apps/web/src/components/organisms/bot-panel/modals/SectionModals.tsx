import { useState } from "react";
import { WindowPresence } from "@/components/molecules/Window";

import { DEFAULT_BOT_NAME, myDefaultBot } from "@/lib/default-bot";
import { t } from "@/lib/i18n";
import { phoneApp } from "@/lib/store-app";
import { useStore, type Bot } from "@/state/store";
import { BOT_PROFILE_LIMITS } from "../../../../../../../packages/shared/bot-profile";
import { TextField } from "@/components/atoms/TextField";
import { TextArea } from "@/components/atoms/TextArea";
import type { useBotSettingsDerived } from "@/components/organisms/bot-panel/useBotSettingsDerived";
import { showDefaultBot } from "@/components/organisms/sidebar/DefaultBotControls";
import { Card } from "@/components/molecules/RowGroup";
import { FormDialog, FormField } from "@/components/molecules/FormDialog";
import { NavRow } from "@/components/molecules/Row";
import { SheetPane } from "@/components/molecules/SheetPane";
import { SwitchRow } from "@/components/molecules/ControlRows";
import { PermissionsSheet } from "@/components/organisms/permissions/PermissionsSheet";
import { ToolsSheet } from "./ToolsSheet";

type Derived = ReturnType<typeof useBotSettingsDerived>;

export function ToolsModal({ bot, derived }: { bot: Bot; derived: Derived; onClose: () => void }) {
  return (
    <SheetPane data-panel-modal="tools" title={t("botPanel.page.tools")}>
      <ToolsSheet bot={bot} derived={derived} />
    </SheetPane>
  );
}

export function PermissionsModal({ bot, derived }: { bot: Bot; derived: Derived; onClose: () => void }) {
  return (
    <SheetPane data-panel-modal="permissions" title={t("botPanel.ui.botSettingsSectionsPermissions")}>
      <PermissionsSheet bot={bot} derived={derived} />
    </SheetPane>
  );
}

const PROFILE_FIELDS = ["name", "title", "description"] as const;
type ProfileField = (typeof PROFILE_FIELDS)[number];

export function IdentityModal({ bot, derived }: { bot: Bot; derived: Derived; onClose: () => void }) {
  const { state, dispatch } = useStore();
  const helper = myDefaultBot(state.bots)?.id === bot.id;
  const [editing, setEditing] = useState<ProfileField | null>(null);
  const rows: { field: ProfileField; title: string; value: string }[] = [
    { field: "name", title: t("botPanel.ui.botSettingsIdentityName"), value: bot.name },
    { field: "title", title: t("botPanel.ui.botSettingsIdentityTitle"), value: bot.title?.trim() || t("botPanel.none") },
    { field: "description", title: t("botPanel.sheet.blurb"), value: bot.description?.trim() || t("botPanel.none") },
  ];
  return (
    <SheetPane data-panel-modal="identity" title={t("botPanel.ui.botSettingsSectionsIdentity")}>
      <Card label={t("botPanel.sheet.profile")} data-sheet-group="profile">
        {rows.map((row) => (
          <NavRow key={row.field} data-sheet-row={row.field} title={row.title} value={row.value} onClick={() => setEditing(row.field)} />
        ))}
      </Card>
      {helper && !phoneApp() && (
        <Card>
          <SwitchRow
            data-sheet-row="default-bot-shown"
            title={t("defaultBot.show.title", { name: bot.name || DEFAULT_BOT_NAME })}
            checked={!bot.sidebarHidden}
            onChange={() => showDefaultBot(dispatch, bot, Boolean(bot.sidebarHidden))}
          />
        </Card>
      )}
      <WindowPresence>{editing && <ProfileDialog key="profile-dialog" bot={bot} focus={editing} onSave={(patch) => { derived.patch(patch); setEditing(null); }} onClose={() => setEditing(null)} />}</WindowPresence>
    </SheetPane>
  );
}

function ProfileDialog({ bot, focus, onSave, onClose }: {
  bot: Bot;
  focus: ProfileField;
  onSave: (patch: Partial<Pick<Bot, ProfileField>>) => void;
  onClose: () => void;
}) {
  const [opened] = useState({ name: bot.name, title: bot.title ?? "", description: bot.description ?? "" });
  const [name, setName] = useState(opened.name);
  const [title, setTitle] = useState(opened.title);
  const [description, setDescription] = useState(opened.description);
  const changed = (values: Partial<Record<ProfileField, string>>) => Object.fromEntries(
    PROFILE_FIELDS.flatMap((field) => {
      const value = values[field] ?? "";
      return value === opened[field] || (field === "name" && !value.trim()) ? [] : [[field, value]];
    }),
  );
  const patch = changed({ name, title, description });
  return (
    <FormDialog
      data-panel-modal="identity-form"
      title={t("botPanel.sheet.profile")}
      canSave={Boolean(name.trim()) && Object.keys(patch).length > 0}
      onSave={() => onSave(patch)}
      onClose={onClose}
      nativeForm={{
        fields: [
          {
            id: "name",
            label: t("botPanel.ui.botSettingsIdentityName"),
            value: opened.name,
            required: true,
            maxLength: BOT_PROFILE_LIMITS.name,
            autoFocus: focus === "name",
          },
          {
            id: "title",
            label: t("botPanel.ui.botSettingsIdentityTitle"),
            value: opened.title,
            placeholder: t("botPanel.ui.botSettingsIdentityTitlePlaceholder"),
            maxLength: BOT_PROFILE_LIMITS.title,
            autoFocus: focus === "title",
          },
          {
            id: "description",
            label: t("botPanel.sheet.blurb"),
            value: opened.description,
            placeholder: t("botPanel.sheet.blurbHint"),
            kind: "multiline",
            maxLength: BOT_PROFILE_LIMITS.description,
            autoFocus: focus === "description",
          },
        ],
        onSaved: (values) => {
          const nextPatch = changed(values);
          if (Object.keys(nextPatch).length > 0) onSave(nextPatch);
        },
      }}
    >
      <FormField label={t("botPanel.ui.botSettingsIdentityName")}>
        <TextField data-autofocus={focus === "name" || undefined} aria-label={t("botPanel.ui.botSettingsIdentityName")} maxLength={BOT_PROFILE_LIMITS.name} value={name} onValueChange={setName} />
      </FormField>
      <FormField label={t("botPanel.ui.botSettingsIdentityTitle")}>
        <TextField
          data-autofocus={focus === "title" || undefined}
          aria-label={t("botPanel.ui.botSettingsIdentityTitle")}
          maxLength={BOT_PROFILE_LIMITS.title}
          placeholder={t("botPanel.ui.botSettingsIdentityTitlePlaceholder")}
          value={title}
          onValueChange={setTitle}
        />
      </FormField>
      <FormField label={t("botPanel.sheet.blurb")}>
        <TextArea
          data-autofocus={focus === "description" || undefined}
          aria-label={t("botPanel.ui.botSettingsIdentityBlurb")}
          rows={3}
          maxLength={BOT_PROFILE_LIMITS.description}
          placeholder={t("botPanel.sheet.blurbHint")}
          value={description}
          onValueChange={setDescription}
        />
      </FormField>
    </FormDialog>
  );
}
