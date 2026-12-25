import type { Message } from "@/state/store";

export function routineStartName(message: Pick<Message, "role" | "routineStart">): string | null {
  return message.role === "user" ? message.routineStart?.name ?? null : null;
}
