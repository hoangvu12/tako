import { useState } from "react";

import { t } from "@/lib/i18n";
import { AdminOnly } from "../AdminOnly";
import { SheetPane } from "../ListRows";
import { SkillsPane } from "./SkillsPane";

export function SkillsSheet({ botId: first }: { botId?: string }) {
  const [botId, setBotId] = useState(first);
  return (
    <SheetPane data-panel-modal="skills" title={t("settings.section.skills")}>
      <AdminOnly><SkillsPane botId={botId} onPickBot={setBotId} /></AdminOnly>
    </SheetPane>
  );
}
