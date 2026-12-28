import { act } from "react";
import { formatTime } from "@/lib/format-time";

export const listed = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('[role="option"]')];

export const saysTime = (time: string): string => {
  const [hours, minutes] = time.split(":").map(Number);
  return formatTime(new Date(2000, 0, 1, hours, minutes).getTime());
};

export async function pickFromList(trigger: HTMLElement, words: string): Promise<void> {
  await act(async () => { trigger.click(); });
  const row = listed().find((option) => option.textContent === words);
  if (!row) throw new Error(`no ${words} in: ${listed().map((option) => option.textContent).join(", ")}`);
  await act(async () => { row.click(); });
}
