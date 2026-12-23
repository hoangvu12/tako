import { t } from "@/lib/i18n";
import { currentTaskBot, useStore } from "@/state/store";
import { LocalBrowserSection } from "../bot-panel/LocalBrowser";
import { Gone } from "./Gone";
import type { TabOf } from "./tab-kinds";

export function BrowserTab({ tab: { botId, threadId } }: { tab: TabOf<"browser"> }) {
  const { state } = useStore();
  const bot = state.bots.find((one) => one.id === botId);
  if (!bot) return state.hydrated && <Gone>{t("side.browser.gone")}</Gone>;
  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-y-auto px-3 pb-3">
      <LocalBrowserSection bot={currentTaskBot({ ...bot, threadId })} wide />
    </div>
  );
}
