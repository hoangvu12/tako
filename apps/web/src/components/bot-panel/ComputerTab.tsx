import { useEffect, useRef, useState } from "react";
import { builtInBrowserEnabled } from "@/lib/feature-flags";
import { t } from "@/lib/i18n";
import { hasOwnComputer } from "@/lib/place";
import { useOtherServerName } from "@/lib/other-server";
import { useStore, type Bot } from "@/state/store";
import { BotOnDevice } from "../device-screen/BotOnDevice";
import { LocalBrowserSection } from "./LocalBrowser";
import { OwnComputer } from "./OwnComputer";
import { openBotSettings } from "./panel-link";
import { Card, LinkRow } from "./rows";
import { usePlaceChoices } from "./use-place-choices";

export function ComputerTab({ bot }: { bot: Bot }) {
  const { state, dispatch } = useStore();
  const { current, currentLabel, liveSurface } = usePlaceChoices(bot);
  const otherServer = useOtherServerName();
  const local = !otherServer;
  const ownScreen = current === "vm" || liveSurface === "vm" || hasOwnComputer(bot, state.config) || (!local && current !== "browser");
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
      {!showBrowser && !browserOnly && !local && current !== "off" && bot.browser !== false && browserOn
        && <div className="mb-3 empty:hidden"><LocalBrowserSection bot={bot} onlyWhileOpen /></div>}
      {showBrowser ? <LocalBrowserSection bot={bot} onBrowserClosed={ownScreen ? () => setBrowserTakeover(false) : undefined} /> : <>
        {browserOnly && <LocalBrowserSection bot={bot} />}
        {current !== "local" && <OwnComputer key={bot.id} bot={bot} wakeOnOpen={ownScreen && current !== "off"} quiet={browserOn} onHasComputer={setHasComputer} />}
      </>}
      </BotOnDevice>
      <Card><LinkRow data-panel-link="where" onClick={() => openBotSettings(dispatch, "access", { botId: bot.id, page: "where" })}>
        {t("botPanel.ui.computerWhereLink", { name: bot.name, place: currentLabel ?? t("botPanel.ui.computerSimpleDestLetItChoose") })}
      </LinkRow></Card>
    </div>
  );
}
