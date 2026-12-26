import { expect, it } from "vite-plus/test";

import { isHomeOwner } from "./own-home.ts";
import type { RequestAuth } from "./request-auth.ts";
import type { SessionRecord } from "./sessions.ts";

const session = (scopes: Array<"admin" | "client">): RequestAuth => ({
  kind: "session", via: "cookie", scopes,
  session: { id: "s1", tokenHash: "0".repeat(64), label: "Tako app", scopes, createdAt: 1, lastSeenAt: 1, expiresAt: 2 } as SessionRecord,
});

it("answers a device with full access as the owner, never a chat-only one or a program on the server itself", () => {
  expect(isHomeOwner(session(["admin", "client"]))).toBe(true);
  expect(isHomeOwner(session(["client"]))).toBe(false);
  expect(isHomeOwner({ kind: "loopback", scopes: ["admin", "client"] } as RequestAuth)).toBe(false);
});
