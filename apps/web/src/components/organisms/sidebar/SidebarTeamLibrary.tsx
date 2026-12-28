import { useEffect, useState } from "react";
import { AnimatePresence } from "motion/react";

import { TeamLibraryPanel } from "@/components/organisms/app-frame/lazy-screens";
import { onOpenTemplates } from "@/components/organisms/onboarding/SidebarTemplates";
import { t } from "@/lib/i18n";
import { sayAboutBots } from "./bot-archive";

export function SidebarTeamLibrary() {
  const [library, setLibrary] = useState<{ installFrom?: string } | null>(null);
  useEffect(() => window.takoDesktop?.onPackageInstall?.((url) => setLibrary({ installFrom: url })), []);
  useEffect(() => onOpenTemplates(() => setLibrary({})), []);
  return (
    <AnimatePresence>
      {library && <TeamLibraryPanel
        key="templates"
        initialUrl={library.installFrom}
        onClose={() => setLibrary(null)}
        onImported={({ members, presets, connections }) => {
          setLibrary(null);
          const added = members === 0 && presets ? t("sidebar.presetsImported", { count: presets })
            : members === 1 ? t("sidebar.teamImportedOne") : t("sidebar.teamImportedMany", { count: members });
          sayAboutBots(added + (connections ? ` · ${t("sidebar.connectionsToFinish", { count: connections })}` : ""));
        }}
      />}
    </AnimatePresence>
  );
}
