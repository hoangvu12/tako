import { useEffect, useRef, useState } from "react";
import { builtInBrowserEnabled } from "@/lib/feature-flags";
import { t } from "@/lib/i18n";
import { effectivePlace, hasOwnComputer } from "@/lib/place";
import { useOtherServerName } from "@/lib/other-server";
import { useStore, type Bot } from "@/state/store";
import { BotOnDevice } from "../device-screen/BotOnDevice";
import { LocalBrowserSection } from "./LocalBrowser";
import { OwnComputer } from "./OwnComputer";
import { openBotSettings } from "./panel-link";
import { Card, NavRow } from "./rows";
import { useComputerChoices } from "./use-computer-choices";

export function ComputerTab({ bot }: { bot: Bot }) {
  const { state, dispatch } = useStore();
  const { chosenLabel } = useComputerChoices(bot);
  const setTo = effectivePlace(bot), surface = bot.tasks?.find((task) => task.threadId === bot.threadId)?.surface;
  const otherServer = useOtherServerName();
  const local = !otherServer;
  const ownScreen = setTo === "vm" || surface === "vm" || hasOwnComputer(bot, state.config) || (!local && setTo !== "browser");
  const signInBrowser = state.signInFocus?.botId === bot.id && !state.signInFocus.consumed && state.signInFocus.place === "browser";
  const helpBrowser = state.computerControl[bot.id]?.help?.place === "browser";
  const [hasComputer, setHasComputer] = useState(true);
  const [browserTakeover, setBrowserTakeover] = useState(signInBrowser);
  useEffect(() => { setBrowserTakeover(false); }, [bot.id, bot.threadId]);
  useEffect(() => { if (signInBrowser) setBrowserTakeover(true); }, [signInBrowser]);
  const wasHelpBrowser = useRef(helpBrowser);
  useEffect(() => {
    if (wasHelpBrowser.current && !helpBrowser) setBrowserTakeover(false);
    wasHelpBrowser.current = helpBrowser;
  }, [helpBrowser]);
  const browserOn = builtInBrowserEnabled(state.config);
  const showBrowser = browserOn && (!ownScreen || helpBrowser || browserTakeover);
  const browserOnly = browserOn && !showBrowser && !hasComputer;

  return (
    <div data-panel-tabpanel="computer">
      <BotOnDevice bot={bot}>
      {!showBrowser && !browserOnly && !local && setTo !== "off" && bot.browser !== false && browserOn
        && <div className="mb-3 empty:hidden"><LocalBrowserSection bot={bot} onlyWhileOpen /></div>}
      {showBrowser ? <LocalBrowserSection bot={bot} onBrowserClosed={ownScreen ? () => setBrowserTakeover(false) : undefined} /> : <>
        {browserOnly && <LocalBrowserSection bot={bot} />}
        {setTo !== "local" && <OwnComputer key={bot.id} bot={bot} wakeOnOpen={ownScreen && setTo !== "off"} quiet={browserOn} onHasComputer={setHasComputer} />}
      </>}
      </BotOnDevice>
      <Card><NavRow data-panel-row="use-computer" title={t("botPanel.useComputer")} value={chosenLabel} onClick={() => openBotSettings(dispatch, "access", { botId: bot.id })} /></Card>
    </div>
  );
}
