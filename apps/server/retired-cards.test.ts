import { rmSync } from "node:fs";
import { beforeEach, expect, it } from "vite-plus/test";

import { ASK_FIRST_CARDS } from "../../packages/shared/ask-first.ts";
import { YOUR_COMPUTER_TOOL } from "../../packages/shared/your-computer.ts";
import { DATA_DIR } from "./config.ts";
import { dismissStaleAskFirstCards } from "./ask-first.ts";
import { closeMessageDb } from "./message-db.ts";
import { dismissStalePeerCards } from "./peer-approval.ts";
import { dismissRetiredCards, removeRetiredSuggestions } from "./retired-cards.ts";
import { Store } from "./store.ts";
import { dismissStaleYourComputerCards } from "./your-computer-consent.ts";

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

it("closes every card a previous run left open, the expired and the unnumbered ones too, and no answered one", () => {
  const store = open();
  const { threadId } = store.createBot({ name: "Scout" });
  const ask = (tool: string, more = {}) =>
    store.appendMessage(threadId, { role: "bot", kind: "options", card: { title: "May I?", subtitle: "", options: ["Allow", "Deny"], tool, ...more } }).id;
  const left = [
    ask("ask_bot", { requestId: "peer" }),
    ask("ask_bot", { requestId: "peer-expired", expired: true }),
    ask(YOUR_COMPUTER_TOOL, { requestId: "computer", dismissed: false }),
    ask(ASK_FIRST_CARDS[0], { requestId: "first", expired: true }),
    ask("lending_lift"),
    ask("lending_lift", { answered: "" }),
  ];
  const settled = [
    ask("ask_bot", { requestId: "allowed", answered: "allow" }),
    ask(YOUR_COMPUTER_TOOL, { requestId: "waved-away", dismissed: true }),
    ask("lending_lift", { answered: "allow" }),
    ask("Bash", { requestId: "another-kind" }),
  ];
  const cards = (ids: string[]) => store.messagesFor(threadId).filter((row) => ids.includes(row.id)).map((row) => row.card);
  const before = structuredClone(cards(settled));

  const closed = dismissStalePeerCards({ store, broadcast: () => {}, notify: () => {} }) + dismissStaleYourComputerCards(store) + dismissStaleAskFirstCards(store) + dismissRetiredCards(store);

  expect(closed).toBe(left.length);
  expect(cards(left)).toEqual(left.map(() => expect.objectContaining({ answered: "deny", dismissed: true })));
  expect(cards(settled)).toEqual(before);
});
