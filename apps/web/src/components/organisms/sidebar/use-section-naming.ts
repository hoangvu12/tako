import { useState } from "react";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { nextRename } from "@/lib/rename";
import { unusedName } from "@/lib/sidebar-bot-drop";
import { useStoreRef } from "@/state/store-ref";
import { sayAboutBots } from "./bot-archive";
import { departmentNames, moveBotsToSection, renameDepartment } from "./bot-sections";
import { NEW_DEPARTMENT } from "./sidebar-order";
import { useNewSectionAsked } from "./sidebar-requests";

export type SectionNaming = { value: string; label: string; onCommit: (name: string) => void; onCancel: () => void };

type Naming = { kind: "new"; botId: string; name: string } | { kind: "rename"; section: string };

export function useSectionNaming({ onNamed, onRenamed, onCancelled }: {
  onNamed: (name: string) => void;
  onRenamed: (from: string, to: string) => void;
  onCancelled: () => void;
}) {
  const store = useStoreRef();
  const [naming, setNaming] = useState<Naming | null>(null);
  useNewSectionAsked((botId) => setNaming({ kind: "new", botId, name: unusedName(t("sidebar.grok.newSection"), departmentNames(store.state())) }));

  const commit = (current: Naming, draft: string) => {
    setNaming(null);
    if (current.kind === "new") {
      const name = draft.trim() || current.name;
      if (store.state().bots.some((bot) => bot.id === current.botId && !bot.hidden)) moveBotsToSection(store.dispatch, [current.botId], name);
      onNamed(name);
      return;
    }
    const to = nextRename(current.section, draft);
    if (to) renameDepartment(store.dispatch, current.section, to).then(() => onRenamed(current.section, to), (cause) => sayAboutBots(friendlyError(cause), "error"));
  };
  const cancel = (current: Naming) => {
    setNaming(null);
    if (current.kind === "rename") onNamed(current.section);
    else onCancelled();
  };

  return {
    joining: naming?.kind === "new" ? naming.botId : null,
    startRename: (section: string) => setNaming({ kind: "rename", section }),
    fieldFor: (section: string | null): SectionNaming | undefined => {
      if (!naming || section !== (naming.kind === "new" ? NEW_DEPARTMENT : naming.section)) return undefined;
      return {
        value: naming.kind === "new" ? naming.name : naming.section,
        label: t(naming.kind === "new" ? "sidebar.grok.newSection" : "sidebar.grok.renameSection"),
        onCommit: (draft) => commit(naming, draft),
        onCancel: () => cancel(naming),
      };
    },
  };
}
