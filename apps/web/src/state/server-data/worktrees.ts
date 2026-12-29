import { useState } from "react";

import { THIS_DEVICE } from "@/lib/device-facts";
import { t } from "@/lib/i18n";
import { useOtherDevice } from "@/lib/other-device";
import { friendlyError } from "@/lib/plain-error";
import type { WorktreeSettings } from "../../../../../packages/shared/worktree-clearing";
import { useStore, type ConfigStatus } from "../store";
import { sendTo } from "./changes";

export function useWorktreeSettings(): { saved: WorktreeSettings | undefined; error: string; save(change: Partial<WorktreeSettings>): Promise<void>; saveOrThrow(change: Partial<WorktreeSettings>): Promise<void> } {
  const { state, dispatch } = useStore();
  const device = useOtherDevice()?.id ?? THIS_DEVICE;
  const [error, setError] = useState("");
  const saveOrThrow = async (change: Partial<WorktreeSettings>) => {
    const config = await sendTo<ConfigStatus>(device, { path: "/api/config", method: "PATCH", body: { worktrees: change } });
    dispatch({ type: "configStatus", config });
  };
  return {
    saved: state.config?.worktrees,
    error,
    saveOrThrow,
    async save(change) {
      setError("");
      await saveOrThrow(change).catch((cause: unknown) => setError(friendlyError(cause, t("settings.worktrees.error"))));
    },
  };
}
