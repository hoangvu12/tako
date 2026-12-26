import type { Message } from "../../apps/server/store.ts";

export function messageLog(days: number) {
  let clock = Date.now() - days * 24 * 3600_000;
  let serial = 0;
  const id = (prefix: string) => `${prefix}-${(serial += 1).toString(36).padStart(6, "0")}`;
  return {
    id,
    now: () => clock,
    conversation() {
      const rows: Message[] = [];
      return { rows, push(message: object) { rows.push({ ...message, id: id("m"), at: (clock += 45_000), parentId: rows.at(-1)?.id ?? null } as Message); } };
    },
  };
}
