import { useRef, useState } from "react";
import { AnimatePresence } from "motion/react";

import { TabList, TabPanel, Tabs } from "@/components/atoms/Tabs";
import { MotionDiv, useMotionReduced } from "@/components/molecules/SheetMotion";
import { TabBoundary } from "@/components/molecules/TabBoundary";
import { OfflineLine, OffWhen, OffWhileOffline } from "@/components/organisms/app-frame/OfflineDevice";
import { t } from "@/lib/i18n";
import { SWAP } from "@/lib/motion-presets";
import { panelTabs, phoneApp, screenViewAllowed } from "@/lib/store-app";
import { wakeSystemControls } from "@/lib/system-control";
import { phoneTabFade, phoneTabSlide } from "@/mobile/motion";
import type { Bot } from "@/state/store";
import { AvatarPopover } from "./AvatarPopover";
import { TAB_LABEL, type PanelTab } from "./page-registry";
import { PanelHero } from "./PanelHero";
import { PanelAdvancedTab, PanelComputerTab, PanelDesignsTab, PanelDetailsTab, PanelLibraryTab } from "./panel-screens";
import type { useBotSettingsDerived } from "./useBotSettingsDerived";
import type { usePanelPlace } from "./use-panel-place";

interface TabsViewProps {
  bot: Bot;
  derived: ReturnType<typeof useBotSettingsDerived>;
  place: ReturnType<typeof usePanelPlace>;
}

function Hero({ bot, derived, visit }: Pick<TabsViewProps, "bot" | "derived"> & { visit: number }) {
  const [editorOpenIn, setEditorOpenIn] = useState<number | null>(null);
  const isEditorOpen = editorOpenIn === visit;
  const avatar = useRef<HTMLButtonElement>(null);
  const toggle = () => {
    wakeSystemControls();
    setEditorOpenIn(isEditorOpen ? null : visit);
  };
  const close = (refocus: boolean) => {
    wakeSystemControls();
    setEditorOpenIn(null);
    if (refocus) avatar.current?.focus();
  };
  return (
    <div className="relative pb-3 pt-2">
      <OffWhileOffline>
        <PanelHero bot={bot} patch={derived.patch} avatarRef={avatar} editorOpen={isEditorOpen} onToggleEditor={toggle} />
        <AvatarPopover bot={bot} open={isEditorOpen} onPatch={derived.patch} onClose={close} />
      </OffWhileOffline>
      <OfflineLine name={bot.name} />
    </div>
  );
}

function useTabMove(tab: PanelTab) {
  const move = useRef({ tab, direction: 1, span: 1 });
  if (move.current.tab !== tab) {
    const order = panelTabs();
    const steps = order.indexOf(tab) - order.indexOf(move.current.tab);
    move.current = { tab, direction: steps >= 0 ? 1 : -1, span: Math.max(1, Math.abs(steps)) };
  }
  return move.current;
}

export function PanelTabsView({ bot, derived, place }: TabsViewProps) {
  const { tab, visit, isTabPicked, openTab } = place;
  const isReduced = useMotionReduced();
  const move = useTabMove(tab);
  const content = (
    <OffWhen off={bot.deviceOffline && tab !== "details"}>
      {tab === "details" && <PanelDetailsTab bot={bot} />}
      {tab === "computer" && screenViewAllowed() && <TabBoundary name={bot.name}><PanelComputerTab bot={bot} /></TabBoundary>}
      {tab === "designs" && <PanelDesignsTab bot={bot} />}
      {tab === "library" && <PanelLibraryTab key={bot.id} bot={bot} />}
      {tab === "advanced" && <PanelAdvancedTab bot={bot} derived={derived} />}
    </OffWhen>
  );
  return (
    <Tabs value={tab} onValueChange={openTab} className="contents">
      <div data-panel-head className="contents">
        <Hero bot={bot} derived={derived} visit={visit} />
        <div
          data-panel-tabs
          className="sticky top-0 z-1 -mx-4 flex justify-center bg-app px-4 pb-2.5 pt-1 after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:h-3 after:bg-linear-to-b after:from-app after:to-transparent"
        >
          <TabList label={t("botPanel.ui.botSettingsSimpleTabs")} tabs={panelTabs().map((id) => ({ value: id, label: t(TAB_LABEL[id]) }))} className="-mx-3" />
        </div>
      </div>
      <TabPanel value={tab} label={t(TAB_LABEL[tab])}>
        {phoneApp() ? (
          <AnimatePresence initial={false} mode="popLayout" custom={move}>
            <MotionDiv
              key={tab}
              className="pt-2.5"
              custom={move}
              variants={isReduced ? phoneTabFade : phoneTabSlide}
              initial={isTabPicked ? "enter" : false}
              animate="center"
              exit="exit"
            >
              {content}
            </MotionDiv>
          </AnimatePresence>
        ) : (
          <MotionDiv key={tab} className="pt-2.5" initial={isReduced || !isTabPicked ? false : SWAP.initial} animate={SWAP.animate}>
            {content}
          </MotionDiv>
        )}
      </TabPanel>
    </Tabs>
  );
}
