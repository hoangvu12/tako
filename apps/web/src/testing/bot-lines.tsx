import { useEffect, useMemo, useReducer } from "react";
import { createRoot } from "react-dom/client";
import { botWork } from "../../../../scripts/testing/fixtures/bot-work";
import type { BotJobState } from "../../../../packages/shared/bot-work";
import { ChatView } from "../components/organisms/chat/ChatView";
import { DesktopCapabilitiesProvider } from "../components/organisms/app-frame/DesktopCapabilities";
import { RightSide } from "../components/organisms/right-side/RightSide";
import { ThreadRefsProvider } from "../components/organisms/chat/ThreadRefs";
import { loadLocale } from "../lib/i18n";
import { wearSkin } from "../lib/skins";
import { DmScreen } from "../mobile/DmScreen";
import { NavStack } from "../mobile/NavStack";
import { emptyRightSide } from "../state/right-side";
import { BotEditorStore, initialState, reducer, type Action, type AppState, type Message } from "../state/store";
import { publishLiveFrame } from "../lib/live-events";
import type { ServerFrame } from "../../../../packages/shared/wire";
import "../font-faces.css";
import "../styles.css";
import "../styles/motion.css";
import "../components/organisms/chat/chat.css";

const params = new URLSearchParams(location.search);
const phone = params.get("phone") === "1";
const shownBot = params.get("bot") === "juno" ? "juno" : "otto";
const work = botWork();
const transcripts: Record<string, Message[]> = work.transcripts;

const failsOnce = new Set(params.getAll("fail"));
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
const realFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, location.href);
  if (!url.pathname.startsWith("/api/")) return realFetch(input, init);
  const thread = /^\/api\/threads\/([^/]+)\/messages$/.exec(url.pathname);
  if (!thread) return json({});
  const threadId = decodeURIComponent(thread[1]!);
  if (failsOnce.delete(threadId)) return new Response("{}", { status: 500, headers: { "content-type": "application/json" } });
  const rows = transcripts[threadId] ?? [];
  const before = url.searchParams.get("before");
  const end = before ? rows.findIndex((row) => row.id === before) : rows.length;
  const start = Math.max(0, end - (Number(url.searchParams.get("limit")) || 40));
  return json({ messages: rows.slice(start, end), hasMore: start > 0 });
};

function settle(action: Extract<Action, { type: "decideRequest" }>): Message | null {
  const rows = transcripts[action.threadId] ?? [];
  const at = rows.findIndex((row) => row.card?.requestId === action.requestId);
  const asked = rows[at];
  if (!asked?.card) return null;
  const settled = { ...asked, card: { ...asked.card, answered: action.behavior === "deny" ? "deny" : "allow", ...(action.message ? { answeredText: action.message } : {}) } };
  transcripts[action.threadId] = rows.map((row, index) => (index === at ? settled : row));
  return settled;
}

const first: AppState = {
  ...initialState,
  hydrated: true,
  connected: true,
  selectedId: shownBot,
  rightSide: phone ? null : emptyRightSide,
  bots: work.bots.map((bot) => ({ ...bot, messages: transcripts[bot.threadId] ?? [] })),
};

function Page() {
  const [state, send] = useReducer(reducer, first);
  const store = useMemo(() => ({
    state,
    dispatch: (action: Action) => {
      if (action.type !== "decideRequest") return send(action);
      const message = settle(action);
      if (!message) return;
      send({ type: "messagePatched", threadId: action.threadId, message });
      publishLiveFrame({ kind: "message.patch", threadId: action.threadId, message } as ServerFrame);
    },
    flushBotPatches: async () => null,
    refreshInstances: async () => {},
    refreshModels: async () => {},
  }), [state]);
  useEffect(() => {
    if (params.get("dm") !== "1") return;
    const job = params.get("job");
    send({ type: "openDm", botId: "otto", withBotId: "juno", ...(job ? { at: { jobId: job } } : {}) });
  }, []);
  useEffect(() => {
    (window as unknown as { changeJob: (threadId: string, jobId: string, to: BotJobState) => void }).changeJob = (threadId, jobId, to) => {
      const row = transcripts[threadId]?.find((one) => one.botJob?.id === jobId);
      if (row?.botJob) send({ type: "messagePatched", threadId, message: { ...row, botJob: { ...row.botJob, state: to } } });
    };
  }, []);
  const bot = state.bots.find((one) => one.id === state.selectedId) ?? state.bots[0]!;
  const close = () => send({ type: "closeDm" });
  return (
    <DesktopCapabilitiesProvider>
      <BotEditorStore value={store}>
        <ThreadRefsProvider>
          {phone ? (
            <div className="tako-mobile relative h-screen bg-app text-ink">
              <NavStack base={<ChatView bot={bot} />} pageKey={state.dm ? "dm" : null} onBack={close}
                page={state.dm && <DmScreen dm={state.dm} onBack={close} onMessage={(id) => { close(); send({ type: "select", id }); }} />} />
            </div>
          ) : (
            <div className="flex h-screen bg-app text-ink">
              <div className="min-w-0 flex-1"><ChatView bot={bot} /></div>
              {state.rightSide && Object.keys(state.rightSide.chats).length > 0 && <div className="w-[44%] min-w-0 shrink-0"><RightSide bot={bot} chatId={bot.id} /></div>}
            </div>
          )}
        </ThreadRefsProvider>
      </BotEditorStore>
    </DesktopCapabilitiesProvider>
  );
}

wearSkin(params.get("skin") ?? "grok-dark");
if (phone) {
  document.documentElement.dataset.mobileApp = "ios";
  await import("../mobile/mobile.css");
}
await loadLocale(params.get("lang") ?? "en");
if (params.get("dir") === "rtl") document.documentElement.dir = "rtl";
createRoot(document.getElementById("root")!).render(<Page />);
