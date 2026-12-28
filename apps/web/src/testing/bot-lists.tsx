import { createRoot } from "react-dom/client";
import { botWork } from "../../../../scripts/testing/fixtures/bot-work";
import { BotDmsCard } from "../components/organisms/bot-panel/BotDms";
import { ConversationsCard } from "../components/organisms/bot-panel/ConversationsCard";
import { StartedWorkCard, StartedWorkPill } from "../components/organisms/chat/StartedWork";
import { loadLocale } from "../lib/i18n";
import { applySkin, THEME_SKINS } from "../lib/skins";
import { BotEditorStore, initialState, type Action } from "../state/store";
import "../font-faces.css";
import "../styles.css";
import "../styles/motion.css";

const asked = new URLSearchParams(location.search);
const { bots, outputs } = botWork();
const chat = bots[0]!.threadId;

const served = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const output = /\/commands\/([^/]+)\/output/.exec(String(input instanceof Request ? input.url : input));
  if (!output) return served(input, init);
  const found = outputs[decodeURIComponent(output[1]!) as keyof typeof outputs];
  const state = bots[0]!.tasks![0]!.commands!.find((command) => command.id === output[1])?.state;
  return found ? Response.json({ ...found, state }) : Response.json({ error: "gone" }, { status: 404 });
};

function Page() {
  const state = { ...initialState, bots, selectedId: bots[0]!.id };
  const store = { state, dispatch: (action: Action) => console.info("dispatch", action), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  return (
    <BotEditorStore value={store}>
      <main className="mx-auto flex min-h-dvh max-w-[900px] flex-col gap-8 bg-app p-4 text-ink">
        {bots.map((bot) => (
          <section key={bot.id} data-panel-of={bot.id} className="flex w-full max-w-[420px] flex-col gap-[22px]">
            <ConversationsCard bot={bot} />
            <BotDmsCard bot={bot} />
          </section>
        ))}
        <section data-strip="" className="relative mt-auto pt-10">
          <StartedWorkPill threadId={chat} jumpShown={false} jump={null} />
          <StartedWorkCard threadId={chat} botId={bots[0]!.id} joined />
          <div className="h-12 rounded-b-[22px] border-[0.5px] border-ink/[0.12] bg-composer" />
        </section>
      </main>
    </BotEditorStore>
  );
}

applySkin(THEME_SKINS[asked.get("theme") === "light" ? "light" : "dark"]);
void loadLocale(asked.get("lang") ?? "en").then(() => createRoot(document.getElementById("root")!).render(<Page />));
