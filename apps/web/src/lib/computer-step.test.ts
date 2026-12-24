import { describe, expect, it } from "vite-plus/test";
import { callView } from "./tool-call-view";

const step = (name: string, input: Record<string, unknown>, ok?: boolean) => {
  const { verb, target } = callView({ name: `mcp__computer__${name}`, input: JSON.stringify(input), ok }, ok === undefined);
  return target ? `${verb} ${target}` : verb;
};

describe("what a bot does on a computer, step by step", () => {
  it.each([
    ["desktop_observe", { command: "snapshot", app: "Ledger" }, "Looking at Ledger", "Looked at Ledger"],
    ["desktop_observe", { command: "list-windows" }, "Looking at the screen", "Looked at the screen"],
    ["desktop_observe", { command: "skills get", name: "desktop" }, "Reading the guide", "Read the guide"],
    ["desktop_act", { command: "launch", app: "ledger.exe" }, "Opening ledger", "Opened ledger"],
    ["desktop_act", { command: "click", ref_id: "@s8f3k2p9:e12", headed: true }, "Clicking", "Clicked"],
    ["desktop_act", { command: "type", ref_id: "@s8f3k2p9:e4", text: "Invoices\nNovember" }, "Typing \"Invoices November\"", "Typed \"Invoices November\""],
    ["desktop_act", { command: "press", combo: "ctrl+s" }, "Pressing ctrl+s", "Pressed ctrl+s"],
    ["run_script", { script: "return 1" }, "Running a script", "Ran a script"],
  ])("%s %o reads as %s, then %s", (name, input, running, done) => {
    expect(step(name, input)).toBe(running);
    expect(step(name, input, true)).toBe(done);
  });

  it("keeps the screen's general words for a command that has none of its own", () => {
    expect(step("desktop_act", { command: "minimize" }, true)).toBe("Use the screen");
  });
});
