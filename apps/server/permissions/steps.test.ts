import { expect, it } from "vite-plus/test";

import "../server-line-packs.ts";
import { purchaseGate } from "../purchase-gate.ts";
import { browserStep, engineStep } from "./steps.ts";

const kindOf = (command: string) => engineStep({ tool: "Bash", summary: command, input: { command } }).kind;

it.each(["ls", "pwd", "cat notes.txt | head -20", "cat notes.txt | sort -n | wc -l", "cat /etc/hosts", "cat 'my notes.txt'", "/bin/zsh -lc 'cat notes.txt'", "bash -lc 'cat notes.txt'", '"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -Command \'cat notes.txt\''])("takes %s as a look", (command) => {
  expect(kindOf(command)).toBe("look");
});

it.each(["rm notes.txt", "cat notes.txt | sh", "cat notes.txt | sort -ophotos", "cat notes.txt | tee copy.txt", "cat 'a | sh'", "cat 'a\u2019; Remove-Item x; \u2019b'", "cat 'x & del /q notes.txt & rem '", "cat \"a > b\"", "/bin/zsh -lc 'cat notes.txt | sh'", "/tmp/x/zsh -lc 'ls'", "bash -c \"cat '$(rm -r photos)'\"", "bash -c \"cat '`rm -r photos`'\""])("takes %s as a command", (command) => {
  expect(kindOf(command)).toBe("command");
});

const click = (args: Record<string, unknown>) => ({ name: "agent_browser_click", args });
const seen = (session: string, text: string) => purchaseGate.observe(session, { content: [{ type: "text", text }] });

it("leaves only a button that itself buys to the purchase card", () => {
  seen("s1", '- button "Place order" [ref=e1]\n- button "Send" [ref=e2]\nhttps://shop.example/checkout');
  expect(browserStep("s1", click({ selector: "@e1" }), undefined)).toBeNull();
  expect(browserStep("s1", click({ selector: "@e2" }), undefined)?.step.kind).toBe("browser-commit");
  expect(browserStep("s1", { name: "agent_browser_press", args: { key: "Enter" } }, undefined)?.step.kind).toBe("browser-commit");
  expect(browserStep("s1", click({ x: 1, y: 2, takoPointName: "Place order" }), undefined)?.step.kind).toBe("browser-commit");
});

it("describes several steps on an unknown page in words", () => {
  const asked = browserStep(undefined, { name: "agent_browser_batch", args: { steps: [{ do: "click", text: "Send" }, { do: "press", key: "Enter" }] } }, undefined);
  expect(asked?.card.change).toBe("steps: do: click, text: Send; do: press, key: Enter");
});

const batch = (...steps: Record<string, unknown>[]) => browserStep("s2", { name: "agent_browser_batch", args: { steps: [...steps, { do: "click", selector: "#go" }] } }, undefined);

it.each([
  ["a field its selector names", { do: "fill", selector: "#password", text: "Hunter2zz" }],
  ["a field the page names", { do: "fill", ref: "e5", text: "Hunter2zz" }],
  ["a field without a name on the page", { do: "fill", ref: "e9", value: "Hunter2zz" }],
  ["the third field", { do: "type", selector: "input:nth-child(3)", text: "Hunter2zz" }],
  ["a script", { do: "eval", script: "document.querySelector('#password').value = 'Hunter2zz'" }],
])("shows neither the second AI nor the person what is typed into %s", (_field, step) => {
  seen("s2", '- textbox "Password" [ref=e5]\n- textbox "Subject" [ref=e6]');
  const asked = batch(step);
  expect(JSON.stringify([asked?.step.input, asked?.card])).not.toContain("Hunter2zz");
  expect(asked?.card.change).toContain("#go");
});

it("shows what is typed into any other field", () => {
  seen("s2", '- textbox "Password" [ref=e5]\n- textbox "Subject" [ref=e6]');
  expect(batch({ do: "fill", ref: "e6", text: "Hello Ada" })?.card.change).toContain("Hello Ada");
  expect(batch({ do: "fill", selector: "#subject", text: "Hello Ada" })?.card.change).toContain("Hello Ada");
});
