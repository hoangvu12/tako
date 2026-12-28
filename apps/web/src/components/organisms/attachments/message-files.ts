import { fromMarkdown } from "mdast-util-from-markdown";
import { localFilePath } from "@/components/organisms/chat/markdown-addresses";
import { attachmentBasename, type TranscriptFileAttachment, type TranscriptImageAttachment } from "@/lib/composer-attachments";
import { safeDownloadFilename } from "@/lib/download-filename";
import { closeUnclosedFileLinks } from "../../../../../../packages/shared/markdown-unclosed-destinations";
import { windowsPathDestinations } from "../../../../../../packages/shared/markdown-windows-paths";

export interface GalleryFile extends TranscriptFileAttachment {
  linked?: boolean;
}

type MarkdownNode = {
  type: string;
  url?: string;
  identifier?: string;
  children?: MarkdownNode[];
};

export function fileIdentity(path: string): string {
  // Security: for showing a file once, never an authorization check.
  if (/^file:\/\//i.test(path)) return localFilePath(path) ?? path;
  try { return decodeURIComponent(path.split(/[?#]/, 1)[0]!); }
  catch { return path; }
}

export function collectMessageFiles(text: string, existingPaths: readonly string[] = []): GalleryFile[] {
  const tree: MarkdownNode = fromMarkdown(closeUnclosedFileLinks(text).markdown, { mdastExtensions: [windowsPathDestinations] });
  const definitions = new Map<string, string>();
  const links: MarkdownNode[] = [];
  const pending = [tree];
  while (pending.length) {
    const node = pending.pop()!;
    if (node.type === "definition" && node.identifier && node.url && !definitions.has(node.identifier)) {
      definitions.set(node.identifier, node.url);
    } else if (node.type === "link" || node.type === "linkReference") {
      if (!node.children?.some((child) => child.type === "image" || child.type === "imageReference")) links.push(node);
    }
    if (node.children) pending.push(...[...node.children].reverse());
  }
  const seen = new Set(existingPaths.map(fileIdentity));
  return links.flatMap((node) => {
    const authoredPath = node.url ?? (node.identifier ? definitions.get(node.identifier) : undefined);
    const path = localFilePath(authoredPath);
    if (!path || !authoredPath) return [];
    const identity = fileIdentity(authoredPath);
    if (seen.has(identity)) return [];
    seen.add(identity);
    return [{ path: authoredPath, name: safeDownloadFilename(attachmentBasename(identity)), linked: true }];
  });
}

export function isVideoAttachment(path: string): boolean {
  return /\.(?:mp4|m4v|webm|mov)$/i.test(fileIdentity(path));
}

export function isAudioAttachment(path: string): boolean {
  return /\.(?:mp3|m4a|aac|wav|ogg|oga|opus|flac)$/i.test(fileIdentity(path));
}

type MessageAttachmentEntry = { path: string; kind: string; name?: string; bytes?: number };

export function splitMessageAttachments(attachments: readonly MessageAttachmentEntry[] = []): { images: string[]; pictures: TranscriptImageAttachment[]; files: GalleryFile[] } {
  const images: string[] = [];
  const pictures: TranscriptImageAttachment[] = [];
  const files: GalleryFile[] = [];
  for (const attachment of attachments) {
    if (attachment.kind === "file") files.push({ path: attachment.path, name: attachment.name || attachmentBasename(attachment.path), private: true, ...(attachment.bytes ? { bytes: attachment.bytes } : {}) });
    else if (attachment.kind === "image") {
      images.push(attachment.path);
      pictures.push({ path: attachment.path, name: attachment.name || attachmentBasename(attachment.path), private: true });
    }
  }
  return { images, pictures, files };
}

export function replyAttachmentGroup(text: string, attachments: readonly MessageAttachmentEntry[] = []): {
  images: string[];
  pictures: TranscriptImageAttachment[];
  files: GalleryFile[];
  delivered: Record<string, string>;
} {
  const attached = splitMessageAttachments(attachments);
  const links = collectMessageFiles(text);
  const linkedNames = new Set(links.map((link) => link.name));
  const delivered: Record<string, string> = {};
  const files: GalleryFile[] = [];
  const deliveredNames = new Map<string, number>();
  for (const file of attached.files) deliveredNames.set(file.name, (deliveredNames.get(file.name) ?? 0) + 1);
  for (const file of attached.files) {
    if (linkedNames.has(file.name) && deliveredNames.get(file.name) === 1) delivered[file.name] = file.path;
    else files.push(file);
  }
  const taken = new Set([...attached.images, ...attached.files.map((file) => file.path)].map(fileIdentity));
  for (const link of links) {
    if (Object.hasOwn(delivered, link.name) || taken.has(fileIdentity(link.path))) continue;
    if (isVideoAttachment(link.path) || isAudioAttachment(link.path)) files.push(link);
  }
  return { images: attached.images, pictures: attached.pictures, files, delivered };
}
