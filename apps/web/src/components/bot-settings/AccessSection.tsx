import { useState } from "react";

import type { Bot } from "@/state/store";
import { useBotEditor } from "./BotEditorContext";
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
