import { useEffect, useState } from "react";
import { PHONE_AREAS, notesForUpdate, updateToTell, updateTold, updatedThisLaunch, type Release } from "@/lib/release-notes";
import { useReleaseNotes } from "@/state/server-data/updates";
import { usePlatform } from "./platform";
import { WhatsNewPage } from "./sheets/UpdatesPage";
import { savedHere } from "@/lib/saved";

const RELEASE_KEY = "tako-whats-new:phone-release";
const UNREAD_CHANGELOG_KEY = "tako-whats-new:phone-changelog-unread";

export function PhoneUpdatedLine() {
  const platform = usePlatform();
  const [notes, setNotes] = useState<Release[] | null>(null);
  const [untold, setUntold] = useState<{ updated: boolean; said: string | null } | null>(null);
  const { value: all } = useReleaseNotes(untold !== null);
  useEffect(() => {
    let updated = Boolean(updatedThisLaunch("phone", platform.appVersion));
    let said: string | null = null;
    try {
      said = savedHere().getItem(RELEASE_KEY);
      if (updated) savedHere().setItem(UNREAD_CHANGELOG_KEY, "1");
      else updated = savedHere().getItem(UNREAD_CHANGELOG_KEY) === "1";
    } catch {}
    if (updated || updateToTell("phone", null, null)) setUntold({ updated, said });
  }, [platform.appVersion]);
  useEffect(() => {
    const newest = all?.[0]?.version;
    if (!untold || !newest) return;
    setUntold(null);
    const due = updateToTell("phone", untold.updated ? newest : null, untold.said);
    if (untold.updated) { try { savedHere().setItem(RELEASE_KEY, newest); savedHere().removeItem(UNREAD_CHANGELOG_KEY); } catch {} }
    if (!due) return;
    const releases = notesForUpdate(all, PHONE_AREAS, due.from, due.to);
    if (!releases.length) return;
    updateTold("phone", due.to);
    setNotes(releases);
  }, [untold, all]);
  if (!notes) return null;
  return <WhatsNewPage notes={notes} updatedTo={platform.appVersion} onClose={() => setNotes(null)} />;
}
