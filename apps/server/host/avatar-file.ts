import { basename, dirname, resolve } from "node:path";

import { AVATAR_FOCUS_CENTER, AVATAR_ZOOM_MIN, botAvatarUrlFromStoredPath } from "../../../packages/shared/bot-avatar.ts";
import { UPLOAD_THREAD_PARAM } from "../../../packages/shared/device-link.ts";
import { AVATAR_MAX_SIDE, AVATAR_MIN_SIDE } from "../../../packages/shared/upload-limits.ts";
import type { RouteAnswer, RouteCall } from "../answer-as.ts";
import { ATTACHMENTS_DIR, deleteAttachment, readAttachment } from "../attachments.ts";
import type { SavedBotAttachment } from "../bot-attachment.ts";
import { imageDimensions } from "../media-size.ts";
import type { RequestAuth } from "../request-auth.ts";

export interface AvatarFileDeps {
  answer(auth: RequestAuth, call: RouteCall): Promise<RouteAnswer>;
  mainThreadOf(botId: string): string | undefined;
  chatImages(threadId: string): readonly string[];
}

export interface AvatarFileTurn {
  threadId: string;
  saveFile(path: string): Promise<SavedBotAttachment>;
}

const problem = (status: number, message: string) => Object.assign(new Error(message), { status });
const NOT_A_PICTURE = "That is not a PNG, JPEG, GIF or WebP picture.";

export function createAvatarFile(deps: AvatarFileDeps) {
  async function pictureFrom(turn: AvatarFileTurn, path: string | undefined) {
    const inChat = deps.chatImages(turn.threadId);
    const chosen = path === undefined ? inChat.at(-1) : dirname(resolve(path)) === ATTACHMENTS_DIR ? inChat.find((name) => name === basename(path)) : undefined;
    if (chosen) return readAttachment(chosen);
    if (path === undefined) throw problem(404, "There is no picture in this chat.");
    const { attachment } = await turn.saveFile(path).catch((error: Error & { status?: number; code?: string }) => {
      throw error.code === "outside_workspace" ? problem(error.status ?? 403, `${error.message}. Copy it into your working folder and give that path.`) : error;
    });
    const picture = attachment.kind === "image" ? readAttachment(basename(attachment.path)) : null;
    deleteAttachment(attachment.path);
    return picture;
  }

  return async function withStoredAvatar(auth: RequestAuth, turn: AvatarFileTurn, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const { imagePath, lastChatImage, ...fields } = input as { id: string; imagePath?: string; lastChatImage?: true };
    if (imagePath === undefined && !lastChatImage) return input;
    const picture = await pictureFrom(turn, imagePath);
    const size = picture && imageDimensions(picture.bytes);
    if (!picture || !size) throw problem(415, NOT_A_PICTURE);
    if (Math.min(size.w, size.h) < AVATAR_MIN_SIDE || Math.max(size.w, size.h) > AVATAR_MAX_SIDE) {
      throw problem(400, `An avatar picture is ${AVATAR_MIN_SIDE} to ${AVATAR_MAX_SIDE} pixels on each side; this one is ${size.w} by ${size.h}.`);
    }
    const thread = deps.mainThreadOf(fields.id);
    if (!thread) throw problem(404, "no such bot");
    const stored = await deps.answer(auth, {
      method: "POST", path: `/api/attachments?${UPLOAD_THREAD_PARAM}=${encodeURIComponent(thread)}`, body: { bytes: picture.bytes, type: picture.mime },
    });
    const { path, error } = stored.body as { path?: string; error?: string };
    const avatarUrl = path && botAvatarUrlFromStoredPath(path);
    if (!avatarUrl) throw problem(stored.status, error ?? "The picture could not be stored.");
    return { avatarCrop: "circle", avatarZoom: AVATAR_ZOOM_MIN, avatarFocusX: AVATAR_FOCUS_CENTER, avatarFocusY: AVATAR_FOCUS_CENTER, ...fields, avatarUrl };
  };
}
