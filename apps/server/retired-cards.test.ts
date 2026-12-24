import { rmSync } from "node:fs";
import { beforeEach, expect, it } from "vite-plus/test";

import { DATA_DIR } from "./config.ts";
import { closeMessageDb } from "./message-db.ts";
import { removeRetiredSuggestions } from "./retired-cards.ts";
import { Store } from "./store.ts";

const open = () => new Store(() => ({ instanceId: "claude", model: "claude-sonnet-5" }));

beforeEach(() => {
  closeMessageDb();
  rmSync(DATA_DIR, { recursive: true, force: true });
});

it("takes the old add-a-key message out of a conversation and leaves every other message as it was", () => {
  const store = open();
  const { threadId } = store.createBot({ name: "Scout" });
  const say = (role: "user" | "bot", text: string, more = {}) => store.appendMessage(threadId, { role, kind: "text", text, ...more });
  const suggest = () => say("bot", "Want me to sort your email? Add a Jev key or an OpenRouter key for decisions.", { setupSuggestion: { kind: "helperKey" } });
  say("user", "Good morning");
  suggest();
  say("user", "What is on today?");
  say("bot", "Want me to watch your day?", { setupSuggestion: { kind: "watch" } });
  const kept = store.activePath(threadId).map((row) => row.text).filter((text) => !text?.includes("Jev"));
  suggest();

  removeRetiredSuggestions(store);

  const restarted = open();
  expect(restarted.activePath(threadId).map((row) => row.text)).toEqual(kept);
  expect(restarted.messagesFor(threadId)).toHaveLength(kept.length);
});
