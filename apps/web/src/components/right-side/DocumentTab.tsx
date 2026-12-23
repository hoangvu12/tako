import { useStore, type Bot } from "@/state/store";
import { DocumentPage } from "../documents/DocumentPage";
import { tabId, type TabOf } from "./tab-kinds";

export function DocumentTab({ tab, bot }: { tab: TabOf<"document">; bot: Bot }) {
  const { state, dispatch } = useStore();
  const author = state.bots.find((one) => one.id === tab.botId) ?? bot;
  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-y-auto px-4 pb-4 pt-1">
      <DocumentPage bot={author} id={tab.documentId} onTitle={(name) => { if (name !== tab.name) dispatch({ type: "renameTab", id: tabId(tab), name }); }} />
    </div>
  );
}
