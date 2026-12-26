import { personKey } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";

const MAX_RECENT = 1_000;

export function createUploadOwners() {
  const recent = new Map<string, string>();
  const uploaderOf = (auth: RequestAuth) => auth.kind === "session" ? personKey(auth.session) : "local";
  return {
    note(auth: RequestAuth, name: string): void {
      recent.delete(name);
      recent.set(name, uploaderOf(auth));
      if (recent.size > MAX_RECENT) recent.delete(recent.keys().next().value!);
    },
    owns(auth: RequestAuth, name: string): boolean {
      return recent.get(name) === uploaderOf(auth);
    },
  };
}
