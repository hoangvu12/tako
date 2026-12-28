import { useEffect, useState, type RefObject } from "react";

import { TeamLibraryPanel } from "@/components/organisms/app-frame/lazy-screens";
import { onOpenTemplates } from "@/components/organisms/onboarding/SidebarTemplates";
import { t } from "@/lib/i18n";
import { sayAboutBots } from "./bot-archive";

export function SidebarTeamLibrary({ returnFocusRef }: { returnFocusRef: RefObject<HTMLButtonElement | null> }) {
  const [library, setLibrary] = useState<{ installFrom?: string } | null>(null);
  useEffect(() => window.takoDesktop?.onPackageInstall?.((url) => setLibrary({ installFrom: url })), []);
  useEffect(() => onOpenTemplates(() => setLibrary({})), []);
  if (!library) return null;
  return (
    <TeamLibraryPanel
      returnFocusRef={returnFocusRef}
      initialUrl={library.installFrom}
      onClose={() => setLibrary(null)}
      onImported={({ members, presets, connections }) => {
        setLibrary(null);
        const added = members === 0 && presets ? t("sidebar.presetsImported", { count: presets })
          : members === 1 ? t("sidebar.teamImportedOne") : t("sidebar.teamImportedMany", { count: members });
        sayAboutBots(added + (connections ? ` · ${t("sidebar.connectionsToFinish", { count: connections })}` : ""));
      }}
    />
  );
}
