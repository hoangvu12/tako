import { useState } from "react";

import { THIS_DEVICE } from "@/lib/device-facts";
import { t } from "@/lib/i18n";
import { useOtherDevice } from "@/lib/other-device";
import { friendlyError } from "@/lib/plain-error";
import type { WorktreeSettings } from "../../../../../packages/shared/worktree-clearing";
import { useStore, type ConfigStatus } from "../store";
import { sendTo } from "./changes";

export function useWorktreeSettings(): { saved: WorktreeSettings | undefined; error: string; save(change: Partial<WorktreeSettings>): Promise<void> } {
  const { state, dispatch } = useStore();
  const device = useOtherDevice()?.id ?? THIS_DEVICE;
  const [error, setError] = useState("");
  return {
    saved: state.config?.worktrees,
    error,
    async save(change) {
      setError("");
      await sendTo<ConfigStatus>(device, { path: "/api/config", method: "PATCH", body: { worktrees: change } })
        .then((config) => dispatch({ type: "configStatus", config }), (cause: unknown) => setError(friendlyError(cause, t("settings.worktrees.error"))));
    },
  };
}
