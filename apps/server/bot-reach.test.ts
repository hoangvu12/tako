import { expect, it } from "vite-plus/test";
import { runsCommands } from "./bot-reach.ts";

it("counts an engine with its own shell or a computer the bot may use, and nothing else, as running commands", () => {
  expect(runsCommands(false, "codex")).toBe(true);
  expect(runsCommands(false, "openai-compat")).toBe(false);
  expect(runsCommands(true, "openai-compat")).toBe(true);
  expect(runsCommands(false, undefined)).toBe(false);
});
