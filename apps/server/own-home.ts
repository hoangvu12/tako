import type { RequestAuth } from "./request-auth.ts";

/** Security: a chat-only session, and a bot's shell on loopback, never act as this server's owner. */
export const ownHome = {
  owner: (auth: RequestAuth): auth is Extract<RequestAuth, { kind: "session" }> => auth.kind === "session" && auth.scopes.includes("admin"),
};
