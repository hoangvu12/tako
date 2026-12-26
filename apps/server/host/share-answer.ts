// Whether a bot's answer to one requester may also answer another requester's same request (the coordinator's
// shareAnswer): only when the bot works on both in the same folder, since a question about files is answered from the files there. A conversation's own private folder
// starts with nothing of either requester's, so two of those count as one.
import { sep } from "node:path";

import type { HandoffView } from "../coordinator.ts";

export interface ShareAnswerDeps {
  askedFrom(node: HandoffView): string | undefined;
  pinned(botId: string, threadId: string): string | null | undefined;
  botFolder(botId: string): string | undefined;
  privateFolders: string;
}

export function createShareAnswer(deps: ShareAnswerDeps): (first: HandoffView, joiner: HandoffView) => boolean {
  const folder = (node: HandoffView): string | null => {
    const pinned = deps.pinned(node.botId, node.threadId);
    const cwd = pinned === undefined ? deps.botFolder(node.botId) ?? null : pinned;
    return cwd && !cwd.startsWith(deps.privateFolders + sep) ? cwd : null;
  };
  return (first, joiner) => {
    return deps.askedFrom(first) !== undefined && deps.askedFrom(joiner) !== undefined && folder(first) === folder(joiner);
  };
}
