import { describe, expect, it, vi } from "vite-plus/test";
import { createNotificationTaps, fromBotHost, tappedChat, type NativeAction } from "./notification-taps";

/** Capacitor keeps an event fired with no listener and hands it to the first listener added, only. */
function capacitorEvent() {
  const listeners: Array<(event: NativeAction) => void> = [];
  let retained: NativeAction[] = [];
  return {
    fire(event: NativeAction) {
      if (!listeners.length) { retained.push(event); return; }
      for (const listener of listeners) listener(event);
    },
    addListener(listener: (event: NativeAction) => void) {
      listeners.push(listener);
      if (listeners.length === 1) { const kept = retained; retained = []; for (const event of kept) listener(event); }
    },
  };
}

const androidTap: NativeAction = { actionId: "tap", data: { kind: "done", botId: "bot-1", threadId: "thread-1", id: "n1" } };

describe("notification taps", () => {
  it("opens the bot's chat from a tap that cold-started the app", () => {
    const native = capacitorEvent();
    const taps = createNotificationTaps();
    native.fire(androidTap);
    native.addListener(taps.feed);
    const opened = vi.fn();
    taps.onOpen(opened);
    const actions: NativeAction[] = [];
    taps.onAction((action) => actions.push(action));
    expect(opened).not.toHaveBeenCalled();
    expect(actions.map((action) => tappedChat(action.data))).toEqual([{ threadId: "thread-1", botId: "bot-1" }]);
  });

  it("keeps the source place, and ignores data it cannot route", () => {
    expect(tappedChat({ ...androidTap.data, environmentId: "env-cloud" })).toEqual({ botId: "bot-1", threadId: "thread-1", environmentId: "env-cloud" });
    expect(tappedChat({})).toBeNull();
    expect(tappedChat({ botId: "b/1", threadId: "t1" })).toBeNull();
  });

  it("hands a warm tap to the listener at once and an older link's tap to the open listener", () => {
    const taps = createNotificationTaps();
    const opened = vi.fn();
    const acted = vi.fn();
    taps.onOpen(opened);
    taps.onAction(acted);
    taps.feed(androidTap);
    taps.feed({ actionId: "tap", data: { bot: "bot-9", thread: "thread-9" } });
    expect(acted).toHaveBeenCalledExactlyOnceWith(androidTap);
    expect(opened).toHaveBeenCalledExactlyOnceWith({ botId: "bot-9", threadId: "thread-9" });
  });

  it("tells a bot host push from an older link's", () => {
    expect(fromBotHost(androidTap.data)).toBe(true);
    expect(fromBotHost({ bot: "b", thread: "t" })).toBe(false);
    expect(fromBotHost({ threadId: "t", botId: "b" })).toBe(false);
  });
});
