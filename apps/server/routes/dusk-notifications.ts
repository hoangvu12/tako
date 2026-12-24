// The internal calls behind Dusk's list_unread_notifications and mark_notifications_read tools. Runs inside index.ts's
// /api/internal/ block after the capability bearer is checked; the bot is the capability's. The only write is "read".
import type { ServerResponse } from "node:http";

import type { NotificationLogEntry } from "../../../packages/shared/notification.ts";
import type { json as sendJson } from "../harness/http.ts";
import { listUnread, markRead, type NotificationsHost } from "../dusk-notifications.ts";
import { markNotificationLogRead, recentNotificationLog } from "../message-db.ts";
import { PASS } from "./table.ts";

export interface DuskNotificationsContext {
  method: string;
  path: string;
  res: ServerResponse;
  json: typeof sendJson;
  botId: string;
  readBody: () => Promise<unknown>;
}

/** What the server supplies; the feed itself is read from and written to the message database. */
export type LiveNotificationsDeps = Pick<NotificationsHost, "bot" | "team"> & {
  broadcast(payload: Record<string, unknown>): void;
  elsewhere: NotificationsElsewhere;
};

export interface NotificationsElsewhere {
  recent(): Promise<{ entries: NotificationLogEntry[]; missing: string[] }>;
  markRead(id: string): Promise<boolean>;
}

async function withOtherDevices(host: NotificationsHost, elsewhere: NotificationsElsewhere) {
  const { entries, missing } = await elsewhere.recent();
  const theirs = new Set(entries.map(({ id }) => id));
  const marking: Array<Promise<boolean>> = [];
  return {
    missing,
    unmarked: async () => (await Promise.all(marking)).filter((marked) => !marked).length,
    host: {
      ...host,
      recent: () => [...host.recent(), ...entries].sort((a, b) => b.at - a.at),
      markRead(ids) {
        host.markRead(ids.filter((id) => !theirs.has(id)));
        marking.push(...ids.filter((id) => theirs.has(id)).map((id) => elsewhere.markRead(id)));
      },
      announceRead(threadId, ids) {
        if (!theirs.has(ids[0]!)) host.announceRead(threadId, ids);
      },
    } satisfies NotificationsHost,
  };
}

const LIST = "/api/internal/notifications";
const READ = "/api/internal/notifications/read";

export function createDuskNotificationRoutes(deps: LiveNotificationsDeps | NotificationsHost) {
  const ownHost: NotificationsHost = "recent" in deps ? deps : {
    bot: deps.bot,
    team: deps.team,
    recent: () => recentNotificationLog(),
    markRead: markNotificationLogRead,
    announceRead: (threadId, ids) => deps.broadcast({ kind: "notifications.read", threadId, ids }),
    now: Date.now,
  };
  return async (ctx: DuskNotificationsContext): Promise<typeof PASS | void> => {
    if (!((ctx.method === "GET" && ctx.path === LIST) || (ctx.method === "POST" && ctx.path === READ))) return PASS;
    const { host, missing, unmarked } = "elsewhere" in deps ? await withOtherDevices(ownHost, deps.elsewhere) : { host: ownHost, missing: [], unmarked: async () => 0 };
    let result;
    if (ctx.path === LIST) result = listUnread(host, ctx.botId);
    else {
      const body = await ctx.readBody();
      result = markRead(host, ctx.botId, body && typeof body === "object" ? (body as Record<string, unknown>).ids : undefined);
    }
    const failed = await unmarked();
    const notes = [
      failed ? `${failed} of them belong to a device that did not answer, so those are still unread.` : "",
      missing.length ? `Not included, because these devices did not answer: ${missing.join(", ")}.` : "",
    ].filter(Boolean);
    if (result.ok) return void ctx.json(ctx.res, 200, { text: [result.text, ...notes].join("\n") });
    return void ctx.json(ctx.res, result.error.startsWith("Only the person's helper") ? 403 : 400, { error: result.error });
  };
}
