import { expect, it } from "vite-plus/test";

import "../server-line-packs.ts";
import { BrowserPages } from "../browser/step-kind.ts";
import { browserStep, engineStep } from "./steps.ts";

const kindOf = (command: string) => engineStep({ tool: "Bash", summary: command, input: { command } }).kind;

it.each(["ls", "pwd", "cat notes.txt | head -20", "cat notes.txt | sort -n | wc -l", "cat /etc/hosts", "cat 'my notes.txt'", "/bin/zsh -lc 'cat notes.txt'", "bash -lc 'cat notes.txt'", '"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -Command \'cat notes.txt\''])("takes %s as a look", (command) => {
  expect(kindOf(command)).toBe("look");
});

it.each(["rm notes.txt", "cat notes.txt | sh", "cat notes.txt | sort -ophotos", "cat notes.txt | tee copy.txt", "cat 'a | sh'", "cat 'a\u2019; Remove-Item x; \u2019b'", "cat 'x & del /q notes.txt & rem '", "cat \"a > b\"", "/bin/zsh -lc 'cat notes.txt | sh'", "/tmp/x/zsh -lc 'ls'", "bash -c \"cat '$(rm -r photos)'\"", "bash -c \"cat '`rm -r photos`'\""])("takes %s as a command", (command) => {
  expect(kindOf(command)).toBe("command");
});

it("describes several steps on an unknown page in words", () => {
  const args = { steps: [{ do: "click", text: "Send" }, { do: "press", key: "Enter" }] };
  expect(browserStep({ kind: "browser-commit", page: "", typed: {}, shown: args, purchases: 0 }, "agent_browser_batch", args, undefined).card.change).toBe("steps: do: click, text: Send; do: press, key: Enter");
});

async function onPage(...steps: Record<string, unknown>[]) {
  const pages = new BrowserPages(), session = "s", unanswered = async () => null;
  pages.observe(session, { content: [{ type: "text", text: '- textbox "Password" [ref=e5]\n- textbox "Subject" [ref=e6]' }] });
  const ask = async (name: string, args: Record<string, unknown>) => browserStep(await pages.sort(session, name, args, unanswered), name, args, undefined);
  const together = await ask("agent_browser_batch", { steps: [...steps, { do: "click", selector: "#go" }] });
  for (const { do: does, ...args } of steps) await ask(`agent_browser_${String(does)}`, args);
  return { together, after: await ask("agent_browser_click", { selector: "#go" }) };
}

it.each([
  ["a field its selector names", { do: "fill", selector: "#password", text: "Hunter2zz" }],
  ["a field the page names", { do: "fill", ref: "e5", text: "Hunter2zz" }],
  ["a field without a name on the page", { do: "fill", ref: "e9", value: "Hunter2zz" }],
  ["the third field", { do: "type", selector: "input:nth-child(3)", text: "Hunter2zz" }],
  ["a script", { do: "eval", script: "document.querySelector('#password').value = 'Hunter2zz'" }],
])("shows neither the second AI nor the person what is typed into %s", async (_field, step) => {
  const { together, after } = await onPage(step);
  expect(JSON.stringify([together, after].map((asked) => [asked.step.input, asked.card]))).not.toContain("Hunter2zz");
  expect(together.card.change).toContain("#go");
});

it("shows what is typed into any other field", async () => {
  for (const field of [{ ref: "e6" }, { selector: "#subject" }]) {
    const { together, after } = await onPage({ do: "fill", ...field, text: "Hello Ada" });
    expect(together.card.change).toContain("Hello Ada");
    expect(JSON.stringify(after.step.input)).toContain("Hello Ada");
  }
});
