import { describe, expect, it } from "vite-plus/test";

import { onThreadSeen, personAsks, sawThread } from "./thread-presence.ts";

describe("thread presence", () => {
  it("tells listeners when a person opens or reads a conversation, but not when they ask in it", () => {
    const heard: string[] = [];
    const stop = onThreadSeen((threadId) => heard.push(threadId));
    sawThread("opened");
    personAsks.set("asked", 2_000);
    expect(heard).toEqual(["opened"]);
    stop();
    sawThread("later");
    expect(heard).toEqual(["opened"]);
  });

  it("still tells the others when a listener throws", () => {
    const heard: string[] = [];
    const stops = [onThreadSeen(() => { throw new Error("listener failed"); }), onThreadSeen((threadId) => heard.push(threadId))];
    sawThread("t");
    expect(heard).toEqual(["t"]);
    for (const stop of stops) stop();
  });
});
