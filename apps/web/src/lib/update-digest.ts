import { useEffect, useState } from "react";
import { t } from "@/lib/i18n";
import { sendUpdateSeen, useUnseenUpdate } from "@/state/server-data/updates";

const markSeen = () => void sendUpdateSeen().catch(() => {});

export function useUpdateDigest(): { line: string; seen: () => void } | null {
  const update = useUnseenUpdate();
  const [seenAt, setSeenAt] = useState<number | null>(null);
  const updatedAt = update?.kind === "updated" ? update.at : null;
  useEffect(() => { if (updatedAt !== null) markSeen(); }, [updatedAt]);
  if (update?.kind !== "rolled_back" || update.at === seenAt) return null;
  return { line: t("updates.rolledBack"), seen: () => { setSeenAt(update.at); markSeen(); } };
}
