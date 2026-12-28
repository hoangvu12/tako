import { useState } from "react";

import type { Bot } from "@/state/store";
import { useBotEditor } from "./BotEditorContext";
import { friendlyError } from "@/lib/plain-error";
import { useThisComputerFolderPicker } from "@/lib/other-device";

export function useWorkingFolder(bot: Pick<Bot, "id" | "cwd">) {
  const { request: api } = useBotEditor();
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const pickFolder = useThisComputerFolderPicker();
  const canPick = pickFolder !== undefined;

  const save = async (cwd: string | null): Promise<string | null> => {
    setSaving(true);
    setError(null);
    try {
      await api(`/api/bots/${bot.id}`, { method: "PATCH", body: JSON.stringify({ cwd }) });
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
  return { error, saving, canPick, save, pick };
}
