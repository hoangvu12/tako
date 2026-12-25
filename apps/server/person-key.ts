import { createHash } from "node:crypto";

import type { SessionRecord } from "./sessions.ts";

/** Hashed, so a message or a thread can carry it without handing out a session id. */
export function personKey(session: Pick<SessionRecord, "id">): string {
  return `p_${createHash("sha256").update(`session:${session.id}`).digest("base64url").slice(0, 22)}`;
}
