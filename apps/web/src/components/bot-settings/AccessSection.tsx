import { useState } from "react";

import { useStore, type Bot } from "@/state/store";
import { useBotEditor } from "./BotEditorContext";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { Card, NoteRow, pillCls, rowCls } from "../ListRows";
import { textAreaCls } from "../ui/GrokDialog";
import { friendlyError } from "@/lib/plain-error";
import { useThisComputerFolderPicker } from "@/lib/other-device";

/**
 * Claude keeps sessions per project folder, so the server pins each task's folder on its first turn. PATCHed directly,
 * not via updateBot: the server validates the path, and a rejected folder must not stick in local state.
 */
export function useWorkingFolder(bot: Pick<Bot, "id" | "cwd">) {
  const { request: api } = useBotEditor();
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const pickFolder = useThisComputerFolderPicker();
  const canPick = pickFolder !== undefined;

  const save = async (cwd: string | null): Promise<string | null> => {
    setSaving(true);
    setError(null);
    try {
      await api(`/api/bots/${bot.id}`, { method: "PATCH", body: JSON.stringify({ cwd }) });
      setDraft(null);
      return null;
    } catch (e) {
      const message = friendlyError(e);
      setError(message);
      return message;
    } finally {
      setSaving(false);
    }
  };
  const pick = async () => {
    const chosen = await pickFolder?.(bot.cwd);
    if (chosen) void save(chosen);
  };
  return { draft, setDraft, error, saving, canPick, save, pick };
}

/**
 * A bot's own VPS server. PATCHed directly, not via updateBot: the server refuses
 * a move while the bot's computer still lives on the old host.
 */
function VpsAliasField({ bot }: { bot: Bot }) {
  const { request: api } = useBotEditor();
  const { state } = useStore();
  const defaultAlias = state.config?.vps?.sshAlias ?? "";
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Set when the old server could not be reached: the move went ahead, and this says what may be left there.
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const save = async (alias: string | null) => {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await api<{ notice?: string }>(`/api/bots/${bot.id}`, { method: "PATCH", body: JSON.stringify({ vpsAlias: alias }) });
      setNotice(saved?.notice ?? null);
      setDraft(null);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setSaving(false);
    }
  };
  const value = draft ?? bot.vpsAlias ?? "";
  return (
    <Card
      label={t("botAccess.cloud.server")}
      footnote={defaultAlias ? t("botAccess.cloud.serverDefault", { alias: defaultAlias }) : t("botAccess.cloud.serverNoDefault")}
    >
      <div className={rowCls}>
        <form
          className="flex min-w-0 flex-1 items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void save(value.trim() || null);
          }}
        >
          <input
            className={cn(textAreaCls, "min-w-0 flex-1 border-0 bg-transparent px-0 font-mono focus:border-0!")}
            placeholder={defaultAlias || t("botAccess.cloud.serverPlaceholder")}
            value={value}
            aria-label={t("botAccess.cloud.server")}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button type="submit" disabled={saving || draft === null} className={pillCls}>{t("botAccess.cloud.serverSave")}</button>
        </form>
      </div>
      {error && <NoteRow tone="danger">{error}</NoteRow>}
      {notice && <div role="status" className={cn(rowCls, "text-[13px] leading-[18px] text-ink-secondary [overflow-wrap:anywhere]")}>{notice}</div>}
    </Card>
  );
}

export function BotServerField({ bot }: { bot: Bot }) {
  const { draft } = useBotEditor();
  if (draft || bot.yourAccess === "view") return null;
  return <VpsAliasField bot={bot} />;
}
