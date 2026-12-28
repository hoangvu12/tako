import { createRoot } from "react-dom/client";
import { ComputerFilesPane } from "../../apps/web/src/components/organisms/bot-panel/ComputerFilesPane";
import { BotEditorStore, initialState, type Bot } from "../../apps/web/src/state/store";
import { applySkin } from "../../apps/web/src/lib/skins";
import { setLocale } from "../../apps/web/src/lib/i18n";
import "../../apps/web/src/styles.css";

setLocale("en");
applySkin(new URLSearchParams(location.search).get("skin") === "atelier" ? "atelier" : "midnight");
const bot: Bot = await fetch("/__computer-files-fixture").then((response) => response.json());
const value = {
  state: { ...initialState, bots: [bot], selectedId: bot.id },
  dispatch: () => {},
  flushBotPatches: async () => null,
  refreshInstances: async () => {},
  refreshModels: async () => {},
};
createRoot(document.getElementById("root")!).render(
  <BotEditorStore value={value}>
    <main className="mx-auto flex min-h-screen max-w-md flex-col bg-app pt-6 text-ink">
      <h1 className="mb-4 px-5 text-lg font-medium">File reviewer · Files</h1>
      <ComputerFilesPane bot={bot} />
    </main>
  </BotEditorStore>,
);
