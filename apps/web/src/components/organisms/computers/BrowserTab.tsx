import { t } from "@/lib/i18n";
import { currentTaskBot, useStore } from "@/state/store";
import { LocalBrowserSection } from "./LocalBrowser";
import { BotOnDevice } from "./BotOnDevice";
import { Gone } from "@/components/molecules/EmptyNote";
import type { TabOf } from "@/components/organisms/right-side/tab-kinds";

export function BrowserTab({ tab }: { tab: TabOf<"browser"> }) {
  const { state } = useStore();
  const found = state.bots.find((one) => one.id === tab.botId);
  if (!found) return state.hydrated && <Gone>{t("side.browser.gone")}</Gone>;
  const bot = currentTaskBot(found);
  return (
    <BotOnDevice bot={bot} wide>
      <div className="flex min-w-0 flex-1 flex-col overflow-y-auto px-3 pb-3">
        <LocalBrowserSection bot={bot} wide />
      </div>
    </BotOnDevice>
  );
}
