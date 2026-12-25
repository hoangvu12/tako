import { expect, it } from "vite-plus/test";

import { ownHome } from "./own-home.ts";
import type { RequestAuth } from "./request-auth.ts";
import type { SessionRecord } from "./sessions.ts";

const session = (scopes: Array<"admin" | "client">): RequestAuth => ({
  kind: "session", via: "cookie", scopes,
  session: { id: "s1", tokenHash: "0".repeat(64), label: "dusk bot app", scopes, createdAt: 1, lastSeenAt: 1, expiresAt: 2 } as SessionRecord,
});

it("answers a device with full access as the owner, never a chat-only one or a program on the server itself", () => {
  expect(ownHome.owner(session(["admin", "client"]))).toBe(true);
  expect(ownHome.owner(session(["client"]))).toBe(false);
  expect(ownHome.owner({ kind: "loopback", scopes: ["admin", "client"] } as RequestAuth)).toBe(false);
});
