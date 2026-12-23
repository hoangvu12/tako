import { afterEach, describe, expect, it } from "vite-plus/test";

import { createGoalCards } from "./host/goal-cards.ts";
import "./server-line-packs.ts";
import { setConversationLanguage } from "./server-lines.ts";
import type { Message } from "./store.ts";

const biber = { id: "biber", name: "Biber", color: "red" as const };

describe("what a conversation shows about a goal", () => {
  afterEach(() => setConversationLanguage(() => undefined));

  it("writes a goal's card in its chat's language", () => {
    setConversationLanguage((threadId) => (threadId === "chat" ? "de" : undefined));
    const lines: Message[] = [];
    const store = {
      appendMessage: (_threadId: string, message: Omit<Message, "id" | "at">) => { const full = { id: `m${lines.length + 1}`, at: 1, ...message } as Message; lines.push(full); return full; },
      bot: () => null,
      messagesFor: () => lines,
      patchMessage: (_threadId: string, id: string, patch: Partial<Message>) => { const line = lines.find((one) => one.id === id)!; Object.assign(line, patch); return line; },
    };
    const goals = createGoalCards({ store: store as never, routines: () => null, notify: () => {}, routineSourceOwner: () => null, routineSourceThread: () => null });
    const run = goals.start("chat", biber, "Ship the release", "run-1");
    expect(lines[0]!.text).toBe("Ziel in Arbeit: Biber koordiniert dieses Ziel.");
    expect(lines[0]!.goalRun?.detail).toBe("Biber koordiniert dieses Ziel.");
    goals.finish("chat", run, "needs-input", "Welche Version?", () => true);
    expect(lines[0]!.text).toBe("Ziel braucht deine Eingabe: Welche Version?");
  });
});
