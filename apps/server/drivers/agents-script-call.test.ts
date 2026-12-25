import { expect, it } from "vite-plus/test";

import { takoActionReads } from "./agents-script-call.ts";

it("lets tako_action in a script only look things up", () => {
  expect(takoActionReads({ search: "rename thread" })).toBe(true);
  expect(takoActionReads({ action: "bot.list", input: {} })).toBe(true);
  expect(takoActionReads({ action: "bot.delete", input: { id: "b1" } })).toBe(false);
  expect(takoActionReads({ action: "bot.set-name", input: { id: "b1", name: "x" } })).toBe(false);
  expect(takoActionReads({ action: "pairing.list", input: {} })).toBe(false);
  expect(takoActionReads({ action: "webhook.address", input: { id: "w1" } })).toBe(false);
  expect(takoActionReads({ action: "web-panel.framing", input: { url: "https://example.com" } })).toBe(false);
  expect(takoActionReads({ action: "limits", input: { refresh: "1" } })).toBe(false);
  expect(takoActionReads({ action: "plan-usage", input: {} })).toBe(false);
  expect(takoActionReads({ action: "plan-usage", input: { refresh: "1" } })).toBe(false);
  expect(takoActionReads({ action: "bot.list", input: {}, device: "laptop" })).toBe(false);
  expect(takoActionReads({ search: "x", action: "bot.delete" })).toBe(false);
  expect(takoActionReads({ action: "no.such.action" })).toBe(false);
});
