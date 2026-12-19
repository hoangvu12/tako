import { personKey } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";

const MAX_RECENT = 1_000;

export function createUploadOwners() {
  const recent = new Map<string, string>();
  return {
    note(uploader: string, name: string): void {
      recent.delete(name);
      recent.set(name, uploader);
      if (recent.size > MAX_RECENT) recent.delete(recent.keys().next().value!);
    },
    owns(uploader: string, name: string): boolean {
      return recent.get(name) === uploader;
    },
  };
}

/** The thread routes' `uploads` (server/routes/threads.ts): a session's uploader is its person, anything else "local";
 * only a file's uploader may discard it before it is sent. */
export function uploadsFor(owners: ReturnType<typeof createUploadOwners>) {
  const uploaderOf = (auth: RequestAuth) => auth.kind === "session" ? personKey(auth.session) : "local";
  return {
    note: (auth: RequestAuth, name: string) => owners.note(uploaderOf(auth), name),
    owns: (auth: RequestAuth, name: string) => owners.owns(uploaderOf(auth), name),
  };
}
