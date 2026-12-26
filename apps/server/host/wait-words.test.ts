import { expect, it } from "vite-plus/test";

import { queuedWords } from "./wait-words.ts";

it("says why a send is held", () => {
  expect(queuedWords(undefined, "capacity")).toBe("Queued. Starts when this bot has a free thread slot.");
  expect(queuedWords(undefined, undefined)).toBeUndefined();
});
