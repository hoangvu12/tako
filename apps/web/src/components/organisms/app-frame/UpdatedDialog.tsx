import { useEffect, useState } from "react";

import { appVersion } from "@/lib/app-links";
import { WHATS_NEW_NOTICE, launchNotice, markLaunchNotice } from "@/lib/notices";
import { DESKTOP_AREAS, notesForUpdate, updateTold, updateToTell, updatedThisLaunch, type PendingUpdate, type Release } from "@/lib/release-notes";
import { useReleaseNotes } from "@/state/server-data/updates";
import { WhatsNewDialog } from "./WhatsNewDialog";

export function UpdatedDialog({ updated, seen }: { updated: string | null; seen: () => void }) {
  const before = updatedThisLaunch("desktop", window.takoDesktop?.app?.version ?? appVersion());
  const [notes, setNotes] = useState<{ version: string; releases: Release[] } | null>(null);
  const [open, setOpen] = useState(false);
  const [untold, setUntold] = useState<PendingUpdate | null>(null);
  const { value: all } = useReleaseNotes(untold !== null);
  useEffect(() => {
    if (updated) seen();
    setUntold(updateToTell("desktop", updated, before));
  }, [updated]);
  useEffect(() => {
    if (!untold || !all) return;
    const releases = notesForUpdate(all, DESKTOP_AREAS, untold.from, untold.to);
    if (!releases.length) return;
    const claimed = launchNotice();
    if (claimed && claimed !== WHATS_NEW_NOTICE) return;
    markLaunchNotice(WHATS_NEW_NOTICE);
    updateTold("desktop", untold.to);
    setNotes({ version: untold.to, releases });
    setOpen(true);
    setUntold(null);
  }, [untold, all]);
  if (!notes) return null;
  return <WhatsNewDialog open={open} releases={notes.releases} version={notes.version} updated onClose={() => setOpen(false)} />;
}
