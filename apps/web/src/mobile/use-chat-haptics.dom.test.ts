// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vite-plus/test";
import { initialState, type AppState, type Bot, type Message } from "@/state/store";
import { installHaptics } from "./haptics";
import type { HapticKind, MobilePlatform } from "./platform";
import { useChatHaptics } from "./use-chat-haptics";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const said = (id: string, role: "user" | "bot"): Message => ({ id, role, kind: "text", text: id } as Message);

it("taps for a reply that lands in the open chat, not for the history that loads as it opens", async () => {
  const played: HapticKind[] = [];
  await installHaptics({ prefs: { get: async () => null }, haptic: (kind: HapticKind) => { played.push(kind); } } as unknown as MobilePlatform);
  const root = createRoot(document.createElement("div"));
  const Probe = ({ bot }: { bot: Partial<Bot> }) => { useChatHaptics({ ...initialState, bots: [{ id: "nova", threadId: "t1", ...bot } as Bot] } as AppState, "nova"); return null; };
  const show = (bot: Partial<Bot>) => act(() => root.render(createElement(Probe, { bot })));

  show({ messages: [], transcriptLoaded: false });
  const history = [said("ask", "user"), said("answer", "bot")];
  show({ messages: history, transcriptLoaded: true });
  expect(played).toEqual([]);

  show({ messages: [...history, said("ask again", "user"), said("new answer", "bot")], transcriptLoaded: true });
  expect(played).toEqual(["soft"]);
  act(() => root.unmount());
});
