import { constants, copyFileSync, existsSync, mkdirSync } from "node:fs";
import { basename, extname, join } from "node:path";

import { escapeAttribute } from "../../web/src/lib/composer-attachments.ts";
import type { BotAttachment } from "../bot-attachment.ts";
import { safeFileName } from "../browser-upload.ts";
import { DeviceLinkError } from "../device-link/route.ts";
import type { JobFile } from "../runtime/types.ts";
import type { Message } from "../store.ts";

export const RECEIVER_FETCHES_FILES_TIMEOUT_MS = 5 * 60_000;

type ShownFile = Exclude<BotAttachment, { kind: "audio" }>;

export interface JobFilesDeps {
  attachments: string;
  botFolder(botId: string): string;
  fetch(deviceId: string, stored: string): Promise<"stored" | "gone" | "unanswered">;
}

const nameOfFile = (file: BotAttachment): string => ("name" in file && file.name) || basename(file.path);
export const jobFile = (file: BotAttachment): JobFile => ({ stored: basename(file.path), name: nameOfFile(file), ...(file.kind === "image" ? { image: true } : {}) });

const shownFiles = (row: Message): ShownFile[] => (row.attachments ?? []).filter((file) => file.kind !== "audio");

const newestOfEachName = (files: readonly ShownFile[]): ShownFile[] => [...new Map(files.map((file) => [nameOfFile(file), file])).values()];
export const filesIn = (rows: readonly Message[]): JobFile[] => newestOfEachName(rows.flatMap(shownFiles)).map(jobFile);

const COPIES_NOTE = "Files that came with it, your own copies:";
export const withoutCopies = (text: string): string => text.split(`\n\n${COPIES_NOTE}`)[0]!;
export const withNote = (text: string, note: string | undefined): string => (note ? `${text}\n\n${note}`.trim() : text);

export function createJobFiles(deps: JobFilesDeps) {
  const isHere = ({ stored }: JobFile): boolean => existsSync(join(deps.attachments, stored));

  function newFolder(botId: string, title: string): string {
    const parent = join(deps.botFolder(botId), "from-bots"), name = safeFileName(title);
    mkdirSync(parent, { recursive: true });
    let folder = join(parent, name);
    for (let nth = 2; existsSync(folder); nth += 1) folder = join(parent, `${name} ${nth}`);
    mkdirSync(folder);
    return folder;
  }

  function copies(botId: string, title: string, files: readonly JobFile[]): string[] {
    const folder = newFolder(botId, title);
    return files.map(({ stored, name }) => {
      const wanted = safeFileName(name), extension = extname(wanted);
      let path = join(folder, wanted);
      for (let nth = 2; existsSync(path); nth += 1) path = join(folder, `${basename(wanted, extension)} ${nth}${extension}`);
      copyFileSync(join(deps.attachments, stored), path, constants.COPYFILE_FICLONE);
      return path;
    });
  }

  function copyToBot(botId: string, title: string, files: readonly JobFile[] = []): string | undefined {
    const came = files.filter(isHere), gone = files.filter((file) => !isHere(file)).map(({ name }) => name);
    const list = (heading: string, lines: readonly string[]) => (lines.length ? [heading, ...lines.map((line) => `- ${line}`)] : []);
    return [
      ...list(COPIES_NOTE, came.length ? copies(botId, title, came) : []),
      ...list("Files that no longer exist, so they didn't come with it:", gone),
    ].join("\n") || undefined;
  }

  async function bring(deviceId: string, files: readonly JobFile[] = []): Promise<void> {
    for (const file of files) {
      if (!isHere(file) && await deps.fetch(deviceId, file.stored) === "unanswered") throw new DeviceLinkError(503, `${file.name} could not be fetched yet.`);
    }
  }

  return {
    copyToBot,

    bring,

    async bringAll(deviceId: string, files: readonly JobFile[] = []): Promise<void> {
      await bring(deviceId, files);
      const gone = files.find((file) => !isHere(file));
      if (gone) throw new DeviceLinkError(410, `${gone.name} is no longer on the device it was sent from.`);
    },

    shown: (text: string, files: readonly JobFile[] = []): string =>
      [text, ...files.map(({ stored, name, image }) => `<attached-${image ? "image" : "file"} path="${escapeAttribute(join(deps.attachments, stored))}" name="${escapeAttribute(name)}" />`)].join("\n\n"),
  };
}

export type JobFiles = ReturnType<typeof createJobFiles>;
