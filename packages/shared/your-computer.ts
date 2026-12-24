const COMPUTER_QUESTION = {
  "approval.computer.line": "{name} wants to use {computer}",
  "approval.computer.detail": "It sees the screen and works in your apps and files.",
} as const;

export function computerQuestionText(name: string, computer: string): { title: string; subtitle: string } {
  return {
    title: COMPUTER_QUESTION["approval.computer.line"].replace("{name}", () => name).replace("{computer}", () => computer),
    subtitle: COMPUTER_QUESTION["approval.computer.detail"],
  };
}

export const YOUR_COMPUTER_TOOL = "use_your_computer";
