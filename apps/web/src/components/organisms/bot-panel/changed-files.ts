import { visibleMessages, type Bot } from "@/state/store";
import { collectMessageFiles, fileIdentity, splitMessageAttachments, type GalleryFile } from "@/components/organisms/attachments/message-files";
import type { MessageAttachmentContext } from "@/components/organisms/attachments/message-file";

const MAX_FILES = 20;

export function automaticSystemFile(path: string, cwd?: string | null): boolean {
  const normalized = path.replace(/\\/g, "/");
  const parts = normalized.split("/");
  if (parts.some((part) => [".git", ".cache", ".npm", ".pnpm-store", ".venv", "node_modules", "__pycache__", ".browser-profiles", ".ssh", ".DS_Store", ".Trash", ".tako", ".Xauthority", ".ICEauthority", ".xsession-errors"].includes(part))) return true;
  if (/(?:^|\/)\.local\/(?:state|share|lib)(?:\/|$)/.test(normalized)) return true;
  if (/(?:^|\/)\.config\/(?:chromium|openbox|tint2|Thunar|xfce4|Tako)(?:\/|$)/i.test(normalized)) return true;
  const folder = cwd?.replace(/\\/g, "/").replace(/\/+$/, "");
  const isWindowsPath = /^[a-z]:\//i.test(normalized);
  const inWorkspace = folder && (isWindowsPath ? normalized.toLowerCase().startsWith(`${folder.toLowerCase()}/`) : normalized.startsWith(`${folder}/`));
  if (inWorkspace) return false;
  return /^\/(?:bin|sbin|usr|etc|proc|sys|dev|run|boot|lib|lib64|var|System|Library)(?:\/|$)/.test(normalized)
    || /^[a-z]:\/(?:Windows|Program Files(?: \(x86\))?|ProgramData)(?:\/|$)/i.test(normalized)
    || /\/(?:Library\/(?:Caches|Application Support\/Tako)|AppData\/(?:Local|Roaming)\/Tako)(?:\/|$)/i.test(normalized);
}

export function recentChangedFiles(bot: Bot): string[] {
  const seen = new Set<string>();
  const files: string[] = [];
  const shared = sharedFileReferences(bot);
  const task = bot.tasks?.find((candidate) => candidate.threadId === bot.threadId);
  const cwd = task?.cwd === undefined ? bot.cwd : task.cwd;
  const messages = visibleMessages(bot);
  for (let index = messages.length - 1; index >= 0 && files.length < MAX_FILES; index -= 1) {
    const digestFiles = messages[index]!.digest?.files;
    if (!digestFiles) continue;
    for (const path of digestFiles.deleted) seen.add(path);
    for (const path of [...digestFiles.added, ...digestFiles.changed]) {
      if (seen.has(path)) continue;
      seen.add(path);
      if (!shared.has(path) && automaticSystemFile(path, cwd)) continue;
      files.push(path);
      if (files.length >= MAX_FILES) break;
    }
  }
  return files;
}

interface SharedFile {
  file: GalleryFile;
  message: MessageAttachmentContext;
}

/**
 * Security: a digest records changes, not permission to read; reuse only a visible reply's existing file grant, with
 * its URL spelling and message id for the server to validate.
 */
export function sharedFileReferences(bot: Bot): Map<string, SharedFile> {
  const references = new Map<string, SharedFile>();
  const task = bot.tasks?.find((candidate) => candidate.threadId === bot.threadId);
  const cwd = task?.cwd === undefined ? bot.cwd : task.cwd;
  const isWindowsPath = cwd && (/^[a-z]:[\\/]/i.test(cwd) || cwd.startsWith("\\\\"));
  const spelling = (path: string) => isWindowsPath ? path.replace(/\\/g, "/") : path;
  const prefix = typeof cwd === "string" ? `${spelling(cwd).replace(/\/+$/, "")}/` : undefined;
  for (const message of [...visibleMessages(bot)].reverse()) {
    if (message.role !== "bot" || message.kind !== "text") continue;
    const attached = splitMessageAttachments(message.attachments);
    const files = [
      ...attached.files,
      ...collectMessageFiles(message.text ?? "", [...attached.images, ...attached.files.map((file) => file.path)]),
    ];
    for (const file of files) {
      const identity = file.private ? file.path : fileIdentity(file.path);
      const reference = {
        file,
        message: { threadId: bot.threadId, messageId: message.id },
      };
      // Security: a file is in the folder only by its full path; never guess by basename.
      const path = spelling(identity);
      const inFolder = prefix && (isWindowsPath
        ? path.slice(0, prefix.length).toLowerCase() === prefix.toLowerCase()
        : path.startsWith(prefix));
      const keys = [identity, ...(inFolder ? [path.slice(prefix.length)] : [])];
      if (identity.startsWith("./")) keys.push(identity.replace(/^(\.\/)+/, ""));
      for (const key of keys) if (!references.has(key)) references.set(key, reference);
    }
  }
  return references;
}
