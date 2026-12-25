import { expect, it } from "vite-plus/test";
import { createTelegramPoller, type TelegramApi } from "./telegram.ts";

it("a disconnected Telegram bot doesn't turn online when the last answer arrives late", async () => {
  let state = "", answer: (updates: unknown[]) => void = () => {};
  const handled: unknown[] = [];
  const api = { call: () => new Promise((resolve) => { answer = resolve; }) } as unknown as TelegramApi;
  const poller = createTelegramPoller({ api, token: () => "token", offset: () => 0, setOffset: () => {}, onUpdate: async (update) => { handled.push(update); }, onState: (now) => { state = now; } });
  poller.start();
  const stopped = poller.stop();
  answer([{ update_id: 1 }]);
  await stopped;
  expect(state).toBe("connecting");
  expect(handled).toEqual([]);
});
