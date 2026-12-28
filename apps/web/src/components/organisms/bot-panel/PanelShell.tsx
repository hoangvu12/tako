import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";

import { useMotionReduced } from "@/components/molecules/SheetMotion";
import { ANY_DIALOG } from "@/lib/dialogs";
import { t } from "@/lib/i18n";
import { PANEL_PUSH } from "@/lib/motion-presets";
import { phoneApp } from "@/lib/store-app";
import { useBotDocumentsAhead } from "@/state/server-data/bot-documents";
import { useDesignsAhead } from "@/state/server-data/designs";
import type { Bot, BotSettingsSection } from "@/state/store";
import { TAB_LABEL } from "./page-registry";
import { PanelPageView, pageTitle, PhonePanelPages } from "./PanelPages";
import { PanelShareMenu } from "./PanelShareMenu";
import { PanelTabsView } from "./PanelTabsView";
import { PhonePanelBar } from "./PhonePanelBar";
import { usePanelPlace } from "./use-panel-place";
import type { useBotSettingsDerived } from "./useBotSettingsDerived";

const VIEW = "@container absolute inset-0 flex flex-col overflow-x-hidden overflow-y-auto overscroll-contain scroll-pt-11 bg-app px-4 pb-8 [scrollbar-gutter:stable] in-[.tako-mobile]:[scrollbar-width:none]";

const WIPE_VARIANTS = {
  enter: (direction: number) => ({ x: direction > 0 ? PANEL_PUSH.pushFrom : PANEL_PUSH.under, opacity: 1, zIndex: direction > 0 ? 1 : 0 }),
  center: { x: "0%", opacity: 1 },
  exit: (direction: number) => (direction > 0 ? { x: PANEL_PUSH.under, opacity: 0, zIndex: 0 } : { x: PANEL_PUSH.pushFrom, opacity: 1, zIndex: 1 }),
};

function PanelAhead({ bot }: { bot: Bot }) {
  useBotDocumentsAhead(bot);
  useDesignsAhead(bot);
  return null;
}

function usePushDirection(depth: number): number {
  const nav = useRef({ depth, direction: 1 });
  if (nav.current.depth !== depth) nav.current = { depth, direction: depth > nav.current.depth ? 1 : -1 };
  return nav.current.direction;
}

export function BotPanel({ bot, derived, linkedSection, computerRequest = 0, onClose }: {
  bot: Bot;
  derived: ReturnType<typeof useBotSettingsDerived>;
  linkedSection: BotSettingsSection | null;
  computerRequest?: number;
  onClose: () => void;
}) {
  const place = usePanelPlace({ bot, linkedSection, computerRequest });
  const { tab, stack, page, body, back, backTo, openPage } = place;
  const direction = usePushDirection(stack.length);
  const isReduced = useMotionReduced();
  const setBody = (element: HTMLDivElement | null) => { if (element) body.current = element; };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Escape" || event.defaultPrevented || stack.length === 0) return;
    const dialog = (event.target as Element).closest(ANY_DIALOG);
    if (dialog && !dialog.contains(event.currentTarget)) return;
    back();
    event.preventDefault();
    event.stopPropagation();
  };

  const tabsView = <PanelTabsView bot={bot} derived={derived} place={place} />;
  const desktopView = (): ReactNode => {
    const under = stack.at(-2);
    const content = page === null ? tabsView
      : <PanelPageView page={page} bot={bot} backLabel={under ? pageTitle(under, bot) : t(TAB_LABEL[tab])} onBack={back} onOpen={openPage} />;
    const key = page === null ? "tabs" : `${stack.length}:${page}`;
    if (isReduced) return <div key={key} ref={setBody} className={VIEW}>{content}</div>;
    return (
      <AnimatePresence initial={false} custom={direction}>
        <motion.div
          key={key}
          ref={setBody}
          custom={direction}
          variants={WIPE_VARIANTS}
          initial="enter"
          animate="center"
          exit="exit"
          transition={{ duration: PANEL_PUSH.duration, ease: PANEL_PUSH.ease }}
          className={VIEW}
        >
          {content}
        </motion.div>
      </AnimatePresence>
    );
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col" onKeyDown={onKeyDown}>
      <PanelAhead bot={bot} />
      <span id="bot-settings-title" className="sr-only">{bot.name}</span>
      {phoneApp() && <PhonePanelBar onClose={onClose}><PanelShareMenu bot={bot} /></PhonePanelBar>}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        {phoneApp() ? (
          <>
            <div ref={setBody} className={VIEW}>{tabsView}</div>
            <PhonePanelPages stack={stack} bot={bot} onOpen={openPage} onBackTo={backTo} />
          </>
        ) : desktopView()}
      </div>
    </div>
  );
}
