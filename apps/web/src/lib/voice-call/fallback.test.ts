// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vite-plus/test";

import { SystemListener } from "./fallback";

afterEach(() => { delete (window as { takoDesktop?: unknown }).takoDesktop; });

it("a bot's call language reaches the computer's recognizer, and Auto-detect sends none", () => {
  const speechStart = vi.fn(async () => {});
  (window as { takoDesktop?: unknown }).takoDesktop = { speechStart, speechStop: vi.fn(async () => {}), onSpeechTranscript: () => () => {}, onSpeechEnd: () => () => {} };
  new SystemListener(() => {}, "de").start();
  new SystemListener(() => {}).start();
  new SystemListener(() => {}, undefined, ["Juno", "Tako"]).start();
  expect(speechStart.mock.calls).toEqual([[{ endpointMs: 800, locale: "de" }], [{ endpointMs: 800 }], [{ endpointMs: 800, vocabulary: ["Juno", "Tako"] }]]);
});
