import type { Bot } from "@/state/store";
import { AVATAR_FOCUS_CENTER, AVATAR_ZOOM_MIN } from "../../../../../../packages/shared/bot-avatar";

export type AvatarPatch = Partial<
  Pick<Bot, "avatarCrop" | "avatarUrl" | "avatarZoom" | "avatarFocusX" | "avatarFocusY" | "color" | "mascotExpression" | "look" | "takoBody" | "mascotFaceColor">
>;

export const NO_PICTURE_PATCH = {
  avatarUrl: null,
  avatarCrop: "mascot",
  avatarZoom: AVATAR_ZOOM_MIN,
  avatarFocusX: AVATAR_FOCUS_CENTER,
  avatarFocusY: AVATAR_FOCUS_CENTER,
} satisfies AvatarPatch;
