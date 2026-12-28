import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";
import { DocumentPage } from "./DocumentPage";
import { Gone } from "@/components/molecules/EmptyNote";
import { tabId, type TabOf } from "@/components/organisms/right-side/tab-kinds";

export function DocumentTab({ tab }: { tab: TabOf<"document"> }) {
  const { state, dispatch } = useStore();
  const author = state.bots.find((one) => one.id === tab.botId);
  if (!author) return state.hydrated && <Gone>{t("side.document.gone")}</Gone>;
  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-y-auto px-4 pb-4 pt-1">
      <DocumentPage bot={author} id={tab.documentId} name={tab.name} keepEditsFor={tabId(tab)} onTitle={(name) => { if (name !== tab.name) dispatch({ type: "renameTab", id: tabId(tab), name }); }} />
    </div>
  );
}
