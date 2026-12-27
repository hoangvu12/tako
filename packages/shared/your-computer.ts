import type { OptionCardData } from "./wire.ts";

const COMPUTER_QUESTION = {
  "approval.computer.line": "{name} wants to use {computer}",
  "approval.computer.detail": "It can run commands, open files and use the screen there.",
} as const;

export function computerQuestionText(name: string, computer: string): { title: string; subtitle: string } {
  return {
    title: COMPUTER_QUESTION["approval.computer.line"].replace("{name}", () => name).replace("{computer}", () => computer),
    subtitle: COMPUTER_QUESTION["approval.computer.detail"],
  };
}

export const YOUR_COMPUTER_TOOL = "use_your_computer";

export const decidesOnlyComputerUse = (card: OptionCardData | undefined): boolean => Boolean(card?.computer);
