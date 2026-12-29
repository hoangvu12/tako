import { previewImage, type PreviewImage } from "@/components/organisms/attachments/AttachmentThumbnail";
import { messageImagePreviewUrl } from "@/components/organisms/attachments/message-file";
import type { SentThing } from "../../../../../../packages/shared/sent-things";
import { nameOf } from "./library-words";

export function pictureOf(thing: SentThing): PreviewImage | null {
  const name = nameOf(thing);
  if (thing.kind === "picture") return previewImage(thing.path, name);
  if (thing.kind !== "written-picture" || !thing.place) return null;
  const src = messageImagePreviewUrl(thing.place, thing.offset);
  return { src, name, downloadUrl: src, downloadName: name };
}
