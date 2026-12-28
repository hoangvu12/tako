import { t } from "./i18n";
import { IMAGE_MAX_BYTES, TURN_IMAGE_MAX_COUNT, TURN_IMAGE_MAX_BYTES } from "../../../../packages/shared/upload-limits";
import {
  AttachmentEmptyError,
  AttachmentTooLargeError,
  FILE_MAX_BYTES,
  uploadTurnedAway,
  attachmentsFromDroppedFiles,
  fitImagesToSlots,
  imageSentAsFile,
  isImageFile,
  type Attachment,
  type DroppedFile,
  type FileAttachment,
} from "./composer-attachments";

const MB = 1024 * 1024;
const ARCHIVE_NAME = /\.(?:rar|7z|tar|gz|tgz|bz2|xz)$/i;

export interface AttachNotice { text: string; tone: "danger" | "info" }

export function attachNotice(problems: () => readonly string[], info: () => readonly string[] = () => []): AttachNotice | null {
  const inTheLanguageOfNow = () => [...problems(), ...info()].filter(Boolean).join(" ");
  return inTheLanguageOfNow() ? { get text() { return inTheLanguageOfNow(); }, tone: problems().some(Boolean) ? "danger" : "info" } : null;
}

export function imageLimitNotice(leftOut: readonly string[]): string {
  return t(leftOut.length === 1 ? "composer.attach.imageLimit.one" : "composer.attach.imageLimit.many", {
    count: TURN_IMAGE_MAX_COUNT, mb: TURN_IMAGE_MAX_BYTES / MB, names: leftOut.join(", "),
  });
}

export function imagesAsFilesNotice(names: readonly string[]): string {
  return t(names.length === 1 ? "composer.attach.imageAsFile.one" : "composer.attach.imageAsFile.many", {
    mb: IMAGE_MAX_BYTES / MB, names: names.join(", "),
  });
}

export function imagesThatFit<T extends { name: string; size: number }>(images: readonly T[], slots: number, onLeftOut: (names: string[]) => void, bytes = Infinity): T[] {
  const { kept, leftOut } = fitImagesToSlots(images, slots, bytes);
  if (leftOut.length) onLeftOut(leftOut.map((image) => image.name));
  return kept;
}

export function uploadFailure(name: string, err: unknown): string {
  if (err instanceof AttachmentTooLargeError) return t("composer.attach.tooLarge", { name: err.fileName, mb: err.maxBytes / MB });
  if (err instanceof AttachmentEmptyError) return t("composer.attach.empty", { name: err.fileName });
  const status = typeof err === "object" && err !== null && "status" in err ? err.status : undefined;
  if (status === 413) return t("composer.attach.tooLarge", { name, mb: FILE_MAX_BYTES / MB });
  if (status === 507) return t("composer.attach.storageFull", { name });
  return t(uploadTurnedAway(err) ? "composer.attach.damaged" : "composer.attach.uploadFailed", { name });
}

export async function intakeFiles<T extends DroppedFile & { type: string }>(
  _files: readonly T[],
  _opts: {
    allowImages: boolean;
    getPath: (file: T) => string;
    uploadImage: (file: T) => Promise<Attachment | null>;
    uploadFile: (file: T) => Promise<FileAttachment | "placed" | null>;
    imageSlots?: number;
    imageBytes?: number;
  },
): Promise<{ attachments: Attachment[]; notice: AttachNotice | null }> {
  const { allowImages, getPath, uploadImage, uploadFile } = _opts;
  const asImage = (file: T) => allowImages && isImageFile(file) && !imageSentAsFile(file);
  const images = _files.filter(asImage);
  const overflow = new Set(fitImagesToSlots(images, _opts.imageSlots ?? Infinity, _opts.imageBytes).leftOut);
  const leftOut = [...overflow].map((file) => file.name);
  const files = _files.filter((file) => !overflow.has(file));
  const results = await Promise.all(files.map(async (file): Promise<{
    attachments: Attachment[];
    rejectedNames: string[];
    uploadError?: { name: string; cause: unknown };
    asFile?: string;
  }> => {
    if (asImage(file)) {
      try {
        const attachment = await uploadImage(file);
        return { attachments: attachment ? [attachment] : [], rejectedNames: [] };
      } catch (err) {
        return {
          attachments: [],
          rejectedNames: [],
          uploadError: { name: file.name, cause: err },
        };
      }
    }
    const asFile = allowImages && imageSentAsFile(file) ? file.name : undefined;
    try {
      const attachment = await uploadFile(file);
      if (attachment === "placed") return { attachments: [], rejectedNames: [], asFile };
      if (attachment) {
        return { attachments: [attachment], rejectedNames: [], asFile };
      }
    } catch (err) {
      return {
        attachments: [],
        rejectedNames: [],
        uploadError: { name: file.name, cause: err },
      };
    }
    const result = await attachmentsFromDroppedFiles([file], getPath);
    return result;
  }));
  const attachments = results.flatMap((result) => result.attachments);
  const rejectedNames = results.flatMap((result) => result.rejectedNames);
  const archives = rejectedNames.filter((name) => ARCHIVE_NAME.test(name));
  const unsupported = rejectedNames.filter((name) => !ARCHIVE_NAME.test(name));
  const uploadErrors = results.flatMap((result) => result.uploadError ? [result.uploadError] : []);
  const asFiles = results.flatMap((result) => result.asFile ? [result.asFile] : []);
  const notice = attachNotice(() => [
    leftOut.length ? imageLimitNotice(leftOut) : "",
    unsupported.length ? t("composer.attach.unsupported", { names: unsupported.join(", ") }) : "",
    archives.length ? t("composer.attach.archives", { names: archives.join(", ") }) : "",
    ...uploadErrors.map(({ name, cause }) => uploadFailure(name, cause)),
  ], () => [asFiles.length ? imagesAsFilesNotice(asFiles) : ""]);
  return { attachments, notice };
}
