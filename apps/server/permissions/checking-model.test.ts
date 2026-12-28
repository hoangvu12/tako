import { expect, it } from "vite-plus/test";

import type { ModelCatalog } from "../contracts.ts";
import { checkingModel } from "./checking-model.ts";

const catalog = (...ids: string[]): ModelCatalog => ({ default: ids[0]!, options: ids.map((id) => ({ id, label: id })) });
const NONE: ReadonlySet<string> = new Set();

it.each([
  ["Claude", "claude-opus-5-6", ["claude-opus-5-6", "claude-sonnet-5", "claude-sonnet-5-6", "claude-haiku-5-5"], "claude-sonnet-5-6"],
  ["Claude with dated ids", "claude-opus-5-6", ["claude-opus-5-6", "claude-sonnet-4-20250514", "claude-sonnet-4-5"], "claude-sonnet-4-5"],
  ["ChatGPT", "gpt-5.6-sol", ["gpt-5.6-sol", "gpt-5.6-terra", "gpt-5.6-luna"], "gpt-5.6-terra"],
  ["Gemini", "gemini-3-pro", ["gemini-3-pro", "gemini-3-flash-lite", "gemini-2.5-flash", "gemini-3-flash"], "gemini-3-flash"],
  ["a router, on the bot's own vendor", "openai/gpt-5.6-sol", ["anthropic/claude-sonnet-5.6", "openai/gpt-5.6-sol", "openai/gpt-5.6-terra"], "openai/gpt-5.6-terra"],
  ["an account that lists effort levels as models", "openai/gpt-5.6-sol", ["openai/gpt-5.6-sol", "openai/gpt-5.6-sol-medium", "openai/gpt-5.6-terra-high", "openai/gpt-5.6-terra"], "openai/gpt-5.6-terra"],
  ["a Codex that goes through the person's own proxy", "cliproxy::gpt-6-sol", ["cliproxy::gpt-6.3-astra", "cliproxy::gpt-6-sol", "cliproxy::gpt-6.1-terra"], "cliproxy::gpt-6.1-terra"],
  ["a Codex whose proxy lists no mid-size model", "cliproxy::gpt-6.3-astra", ["gpt-6.1-terra", "cliproxy::gpt-6.3-astra", "cliproxy::gpt-6-sol"], "cliproxy::gpt-6.3-astra"],
  ["Mistral", "mistral-large-3", ["mistral-large-3", "mistral-medium-3", "mistral-small-4"], "mistral-medium-3"],
  ["an account without a mid-size model", "grok-5", ["grok-5", "grok-5-mini"], "grok-5"],
  ["a free model", "north/flash-free", ["north/flash-free", "north/flash-2"], "north/flash-free"],
])("picks the checking model for %s", (_account, own, ids, picked) => {
  expect(checkingModel(catalog(...ids), own, NONE)).toBe(picked);
});

it("leaves out a model the account may not use", () => {
  const listed = catalog("claude-opus-5-6", "claude-sonnet-5-6", "claude-sonnet-5-5");
  expect(checkingModel(listed, "claude-opus-5-6", new Set(["claude-sonnet-5-6"]))).toBe("claude-sonnet-5-5");
  listed.options[1]!.orgBlocked = true;
  expect(checkingModel(listed, "claude-opus-5-6", NONE)).toBe("claude-sonnet-5-5");
});
