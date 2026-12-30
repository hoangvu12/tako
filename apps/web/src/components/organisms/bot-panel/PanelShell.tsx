import { phoneApp } from "@/lib/store-app";
import { useDesignsAhead } from "@/state/server-data/designs";
import { useLibraryAhead } from "@/state/server-data/library";
import type { Bot, BotSettingsSection } from "@/state/store";
import { PanelShareMenu } from "./PanelShareMenu";
import { PanelTabsView } from "./PanelTabsView";
import { PhonePanelBar } from "./PhonePanelBar";
import { usePanelPlace } from "./use-panel-place";
import type { useBotSettingsDerived } from "./useBotSettingsDerived";

const VIEW = "@container absolute inset-0 flex flex-col overflow-x-hidden overflow-y-auto overscroll-contain scroll-pt-11 bg-app px-4 pb-8 [scrollbar-gutter:stable] in-[.tako-mobile]:[scrollbar-width:none]";

function PanelAhead({ bot }: { bot: Bot }) {
  useLibraryAhead(bot);
  useDesignsAhead(bot);
  return null;
}

export function BotPanel({ bot, derived, linkedSection, computerRequest = 0, onClose }: {
  bot: Bot;
  derived: ReturnType<typeof useBotSettingsDerived>;
  linkedSection: BotSettingsSection | null;
  computerRequest?: number;
  onClose: () => void;
}) {
  const place = usePanelPlace({ bot, linkedSection, computerRequest });
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <PanelAhead bot={bot} />
      <span id="bot-settings-title" className="sr-only">{bot.name}</span>
      {phoneApp() && <PhonePanelBar onClose={onClose}><PanelShareMenu bot={bot} /></PhonePanelBar>}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <div ref={place.body} className={VIEW}><PanelTabsView bot={bot} derived={derived} place={place} /></div>
      </div>
    </div>
  );
}
