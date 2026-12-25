import { expect, it } from "vite-plus/test";

import { createStopOnDevices, type StopOnDevicesDeps } from "./stop-on-devices.ts";

it("names the bot that did not stop, and still ends its automation", async () => {
  const cancelled: string[] = [];
  const names: Record<string, string> = { a: "Pepper", b: "Scout", c: "Juniper" };
  const stop = createStopOnDevices({
    chats: () => [["a", "here"], ["b", "here"], ["c", "elsewhere"]].map(([botId, deviceId]) => ({ botId: botId!, threadId: `chat-${botId}`, deviceId: deviceId!, worksThere: true })),
    botName: (id) => names[id]!,
    routines: () => ({ activeBotRunInThread: (threadId: string) => ({ id: `run-in-${threadId}` }), cancelRun: async (id: string) => { cancelled.push(id); return null; } }) as unknown as ReturnType<StopOnDevicesDeps["routines"]>,
    interruptDirectThread: async (id) => { if (id === "b") throw new Error("the engine did not answer"); },
  });
  await expect(stop(({ deviceId }) => deviceId === "here")).rejects.toThrow("Could not stop Scout.");
  expect(cancelled.sort()).toEqual(["run-in-chat-a", "run-in-chat-b"]);
});
