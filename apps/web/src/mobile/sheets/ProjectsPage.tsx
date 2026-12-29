import { useCallback, useEffect, useState } from "react";

import { PanelSections } from "@/components/molecules/RowGroup";
import { SubPageContext, type SubPage, type SubPageNav } from "@/components/molecules/sub-page";
import { ProjectsPane } from "@/components/organisms/projects/ProjectsPane";
import { t } from "@/lib/i18n";
import { closesOnBack } from "../back-layers";
import { Sheet } from "../Sheet";

export function ProjectsPage({ onClose }: { onClose: () => void }) {
  const [pages, setPages] = useState<readonly SubPage[]>([]);
  const back = useCallback(() => setPages((opened) => opened.slice(0, -1)), []);
  const isOnSubPage = pages.length > 0;
  useEffect(() => (isOnSubPage ? closesOnBack(back) : undefined), [isOnSubPage, back]);
  const nav: SubPageNav = { at: pages.at(-1)?.id, stack: pages, back, to: setPages, open: (id, title) => setPages([...pages.filter((page) => page.id !== id), { id, title }]) };
  return (
    <Sheet open onClose={onClose} back={isOnSubPage ? back : undefined} title={pages.at(-1)?.title ?? t("settings.pane.projects")}>
      <div data-settings-look="simple" className="px-4 pb-6 pt-2">
        <SubPageContext.Provider value={nav}><PanelSections className="gap-6"><ProjectsPane addRow /></PanelSections></SubPageContext.Provider>
      </div>
    </Sheet>
  );
}
