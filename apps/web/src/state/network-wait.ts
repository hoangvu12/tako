import type { Message } from "./store";

export function waitsForNetwork(messages: readonly Pick<Message, "id" | "role">[], offline: boolean): boolean {
  if (!offline) return false;
  const last = messages.at(-1);
  return Boolean(last && last.role === "user" && last.id.startsWith("optimistic-"));
}
