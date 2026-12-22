import { z } from "zod";

import { conversationsDb, transaction } from "../message-db.ts";

const rowSchema = z.object({
  id: z.string(), at: z.number(), kind: z.string(), bot_id: z.string(), bot_name: z.string(), thread_id: z.string(), group_id: z.string().nullable(),
  title: z.string(), body: z.string(), avatar_url: z.string().nullable(), for_person: z.string().nullable(), read: z.number(),
});
const COLUMNS = rowSchema.keyof().options;
export const noticesSchema = z.array(rowSchema);
export type Notices = z.infer<typeof noticesSchema>;

export const noticesIn = (chats: readonly string[]): Notices =>
  noticesSchema.parse(conversationsDb().prepare(`SELECT ${COLUMNS.join(", ")} FROM notification_log WHERE thread_id IN (SELECT value FROM json_each(?)) ORDER BY rowid`).all(JSON.stringify(chats)));

export function keepNotices(notices: Notices): void {
  transaction(() => {
    const keep = conversationsDb().prepare(`INSERT OR REPLACE INTO notification_log (${COLUMNS.join(", ")}) VALUES (${COLUMNS.map(() => "?").join(", ")})`);
    for (const notice of notices) keep.run(...COLUMNS.map((column) => notice[column]));
  });
}
