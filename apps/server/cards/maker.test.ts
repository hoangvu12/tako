import { afterEach, expect, it, vi } from "vite-plus/test";
import { shopping } from "../../../packages/shared/cards/shopping.ts";
import { cardFilledByApp } from "./maker.ts";

afterEach(() => { vi.useRealTimers(); });

it("answers that reading took too long when what fills a card never finishes", async () => {
  vi.useFakeTimers();
  const making = cardFilledByApp(shopping, () => new Promise<never>(() => {}))({ products: [{ title: "Packable Backpack", url: "https://shop.example/pack" }] });
  await vi.advanceTimersByTimeAsync(10_000);
  expect(await making).toEqual({ ok: false, error: expect.stringMatching(/^What this card needs took too long to read\. .*shopping takes fields \{products/) });
});
