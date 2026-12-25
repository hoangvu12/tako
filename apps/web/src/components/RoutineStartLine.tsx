import { routinePromptName } from "../../../../packages/shared/routine-run";
import type { Message } from "@/state/store";

export function routineStartName(message: Pick<Message, "role" | "text" | "routineStart">): string | null {
  if (message.role !== "user") return null;
  return message.routineStart ? message.routineStart.name : routinePromptName(message.text);
}
