import { IMAGE_MAX_BYTES, imageAttachmentFromFile, isImageFile } from "@/lib/composer-attachments";
import type { LocaleKey } from "@/locales";
import { AVATAR_FOCUS_CENTER, AVATAR_ZOOM_MIN, botAvatarUrlFromStoredPath, clampAvatarZoom } from "../../../../packages/shared/bot-avatar";

const PHOTO_MIN_SIDE = 64;
const PHOTO_MAX_SIDE = 8192;
/** What is stored is always this square, drawn fresh: the original's metadata (location, camera) never leaves the picker. */
const PHOTO_STORED_SIDE = 512;

export type PictureSize = { naturalWidth: number; naturalHeight: number };
/** The part of a picture that is kept: `x` and `y` are its middle, from 0 to 1 across the picture. */
export type PhotoFraming = { x: number; y: number; zoom: number };
export type ProfilePhoto = { picture: HTMLImageElement; framing: PhotoFraming };

export const UNTOUCHED_FRAMING: PhotoFraming = { x: AVATAR_FOCUS_CENTER, y: AVATAR_FOCUS_CENTER, zoom: AVATAR_ZOOM_MIN };

/** Checked before the picture is even decoded; null when the file may be opened. */
export function profilePhotoFileProblem(file: { type: string; size: number }): LocaleKey | null {
  if (!isImageFile(file)) return "settings.profile.avatar.invalidType";
  if (file.size > IMAGE_MAX_BYTES) return "settings.profile.avatar.tooLarge";
  return null;
}

export function profilePhotoSizeProblem(width: number, height: number): LocaleKey | null {
  if (width < PHOTO_MIN_SIDE || height < PHOTO_MIN_SIDE) return "settings.profile.avatar.tooSmall";
  if (width > PHOTO_MAX_SIDE || height > PHOTO_MAX_SIDE) return "settings.profile.avatar.tooLargeDimensions";
  return null;
}

/** The decoded picture, whose `src` is an object URL the caller revokes, or why the file can't be a photo. */
export async function openProfilePhoto(file: File): Promise<HTMLImageElement | LocaleKey> {
  const fileProblem = profilePhotoFileProblem(file);
  if (fileProblem) return fileProblem;
  const picture = new Image();
  picture.src = URL.createObjectURL(file);
  const decoded = await new Promise<boolean>((resolve) => {
    picture.onload = () => resolve(true);
    picture.onerror = () => resolve(false);
  });
  const problem = decoded ? profilePhotoSizeProblem(picture.naturalWidth, picture.naturalHeight) : "settings.profile.avatar.invalidType";
  if (!problem) return picture;
  URL.revokeObjectURL(picture.src);
  return problem;
}

/** The square of the picture a framing keeps, in the picture's own pixels. */
export function keptSquare({ naturalWidth, naturalHeight }: PictureSize, { x, y, zoom }: PhotoFraming): { left: number; top: number; side: number } {
  const side = Math.min(naturalWidth, naturalHeight) / zoom;
  return { left: x * naturalWidth - side / 2, top: y * naturalHeight - side / 2, side };
}

/** The nearest framing whose square lies wholly on the picture. */
export function framingOnPicture(size: PictureSize, framing: PhotoFraming): PhotoFraming {
  const zoom = clampAvatarZoom(framing.zoom);
  const { side } = keptSquare(size, { ...framing, zoom });
  const within = (middle: number, length: number) => Math.min(1 - side / 2 / length, Math.max(side / 2 / length, middle));
  return { x: within(framing.x, size.naturalWidth), y: within(framing.y, size.naturalHeight), zoom };
}

/** Uploads the kept square to the app's attachment store. */
export async function storeProfilePhoto({ picture, framing }: ProfilePhoto): Promise<string> {
  const canvas = document.createElement("canvas");
  canvas.width = PHOTO_STORED_SIDE;
  canvas.height = PHOTO_STORED_SIDE;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas-unavailable");
  const { left, top, side } = keptSquare(picture, framing);
  context.drawImage(picture, left, top, side, side, 0, 0, PHOTO_STORED_SIDE, PHOTO_STORED_SIDE);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.9));
  if (!blob) throw new Error("image-encode-failed");
  // Safari encodes no WebP and answers with a PNG, so the type is the blob's own
  const stored = await imageAttachmentFromFile(new File([blob], "profile-photo", { type: blob.type }));
  const url = stored && botAvatarUrlFromStoredPath(stored.path);
  if (!url) throw new Error("photo-not-stored");
  return url;
}
