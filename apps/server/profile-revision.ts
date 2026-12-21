import { createHash } from "node:crypto";

import type { ProfileRequestChanges } from "../../packages/shared/profile-request.ts";
import { DEFAULT_TAKO_BODY, takoBodyId, takoLookId } from "../../packages/shared/tako-looks.ts";

type ProfileBot = {
  name: string; title: string; description: string; soul?: string; cwd?: string; notifications?: boolean; speakReplies?: boolean;
  color?: string; look?: string | null; takoBody?: string | null; mascotExpression?: string | null; replyStyle?: string; voice?: string; voiceNotes?: boolean;
};

export function profileSnapshot(
  bot: ProfileBot,
): Required<ProfileRequestChanges> {
  return {
    name: bot.name,
    title: bot.title,
    description: bot.description,
    soul: bot.soul ?? "",
    cwd: bot.cwd ?? "",
    notifications: bot.notifications ?? true,
    speakReplies: bot.speakReplies ?? false,
    color: bot.color ?? "",
    look: takoLookId(bot.look),
    takoBody: takoBodyId(bot.takoBody),
    mascotExpression: bot.mascotExpression ?? "",
    replyStyle: bot.replyStyle ?? "default",
    voice: bot.voice ?? "",
    voiceNotes: bot.voiceNotes !== false,
  };
}

/** profileSnapshot without a regular body or an empty pinned face, so revisions stored on cards before those fields existed still match. */
export function revisionSnapshot(bot: ProfileBot): ProfileRequestChanges {
  const { takoBody, mascotExpression, ...snapshot } = profileSnapshot(bot);
  return { ...snapshot, ...(takoBody === DEFAULT_TAKO_BODY ? {} : { takoBody }), ...(mascotExpression ? { mascotExpression } : {}) };
}

export function profileRevision(
  bot: ProfileBot & { lastProfileRequestId?: string },
): string {
  // The private receipt stops an older, interrupted card from applying restored identical text twice.
  return createHash("sha256")
    .update(JSON.stringify({ ...revisionSnapshot(bot), lastProfileRequestId: bot.lastProfileRequestId ?? "" }), "utf8")
    .digest("hex");
}
