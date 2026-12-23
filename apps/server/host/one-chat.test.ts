import { describe, expect, it } from "vite-plus/test";
import { mainThread } from "../main-thread.ts";
import { Store } from "../store.ts";
import { createOneChat } from "./one-chat.ts";

function setup(options: { confined?: boolean } = {}) {
  const store = new Store(() => ({ instanceId: "codex", model: "gpt-5.5" }));
  const asker = store.createBot({ name: "content" });
  const helper = store.createBot({ name: "dusk bot" });
  const main = store.bot(helper.id)!.threadId;
  const oneChat = createOneChat({
    store, confined: () => options.confined ?? false,
    mainThread: (botId) => mainThread(store.tasks(botId), store.bot(botId)?.threadId),
  });
  return { store, asker, helper, main, oneChat };
}

describe("one chat per bot", () => {
  it("sends a teammate's message to the bot's own chat", () => {
    const { oneChat, asker, helper, main, store } = setup();
    const from = store.bot(asker.id)!.threadId;
    expect(oneChat.home(helper.id, from, "standing", new Set())?.threadId).toBe(main);
    expect(oneChat.home(helper.id, from, "new", new Set())?.threadId).toBe(main);
    expect(oneChat.home(helper.id, from, main, new Set())?.threadId).toBe(main);
  });

  it("keeps the old routing where the bot's chat waits on the sender's work, or another thread is named", () => {
    const { oneChat, asker, helper, main, store } = setup();
    const from = store.bot(asker.id)!.threadId;
    expect(oneChat.home(helper.id, from, "standing", new Set([main]))).toBeUndefined();
    expect(oneChat.home(helper.id, from, "some-other-thread", new Set())).toBeUndefined();
  });

  it("keeps the old thread where work from outside would reach the bot's own chat", () => {
    const outside = setup({ confined: true });
    expect(outside.oneChat.home(outside.helper.id, "from", "standing", new Set())).toBeUndefined();
  });
});
