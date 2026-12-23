import { constants, copyFileSync, existsSync, mkdirSync } from "node:fs";
import { basename, extname, join } from "node:path";

import { escapeAttribute } from "../../web/src/lib/composer-attachments.ts";
import type { BotAttachment } from "../bot-attachment.ts";
import { safeFileName } from "../browser/cdp/downloads.ts";
import type { HandoffView } from "../coordinator.ts";
import { DeviceLinkError } from "../device-link/route.ts";
import { mimeFor } from "../message-file.ts";
import type { Helper, JobFile } from "../runtime/types.ts";
import type { Message, Store } from "../store.ts";
import { jobTitle, type JobLines } from "./job-lines.ts";

export const RECEIVER_FETCHES_FILES_TIMEOUT_MS = 5 * 60_000;

type ShownFile = Exclude<BotAttachment, { kind: "audio" }>;

export interface JobFilesDeps {
  store: Pick<Store, "messagesFor" | "patchMessage">;
  lines: Pick<JobLines, "markAnswer">;
  attachments: string;
  botFolder(botId: string): string;
  withheld(job: HandoffView): string | undefined;
  fetch(deviceId: string, stored: string): Promise<"stored" | "gone" | "unanswered">;
}

export const nameOfFile = (file: BotAttachment): string => ("name" in file && file.name) || basename(file.path);
export const jobFile = (file: BotAttachment): JobFile => ({ stored: basename(file.path), name: nameOfFile(file), ...(file.kind === "image" ? { image: true } : {}) });

const shownFiles = (row: Message): ShownFile[] => (row.attachments ?? []).filter((file) => file.kind !== "audio");

const newestOfEachName = (files: readonly ShownFile[]): ShownFile[] => [...new Map(files.map((file) => [nameOfFile(file), file])).values()];
export const filesIn = (rows: readonly Message[]): JobFile[] => newestOfEachName(rows.flatMap(shownFiles)).map(jobFile);

export const withNote = (text: string, note: string | undefined): string => (note ? `${text}\n\n${note}`.trim() : text);

export function createJobFiles(deps: JobFilesDeps) {
  const { store } = deps;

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
      ...list("Files that came with it, your own copies:", came.length ? copies(botId, title, came) : []),
      ...list("Files that no longer exist, so they didn't come with it:", gone),
    ].join("\n") || undefined;
  }

  async function bring(deviceId: string, files: readonly JobFile[] = []): Promise<void> {
    for (const file of files) {
      if (!isHere(file) && await deps.fetch(deviceId, file.stored) === "unanswered") throw new DeviceLinkError(503, `${file.name} could not be fetched yet.`);
    }
  }

  const attachment = ({ stored, name, image }: JobFile): ShownFile => ({ kind: image ? "image" : "file", path: join(deps.attachments, stored), name, mime: mimeFor(name) });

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

    handOverAnswer(job: HandoffView, subagents: readonly Pick<Helper, "threadId" | "files">[]): { files: JobFile[]; note?: string } {
      const reply = deps.lines.markAnswer(job);
      if (!reply) return { files: [] };
      const own = newestOfEachName(store.messagesFor(job.threadId).filter((row) => row.jobPart?.id === job.id).flatMap(shownFiles));
      const ownNames = new Set(own.map(nameOfFile));
      const fromSubagents = subagents.flatMap(({ threadId, files = [] }) => newestOfEachName([...store.messagesFor(threadId).filter((row) => row.at >= job.createdAt).flatMap(shownFiles), ...files.map(attachment)]))
        .filter((file) => !ownNames.has(nameOfFile(file)));
      const brought = fromSubagents.filter(({ path }) => existsSync(path));
      if (brought.length) store.patchMessage(job.threadId, reply.id, { attachments: [...(reply.attachments ?? []), ...brought] });
      const files = [...fromSubagents, ...own].map(jobFile);
      const goes = !job.requester.device && job.mode !== "notify" && !deps.withheld(job);
      return { files, ...(goes ? { note: copyToBot(job.requester.botId!, jobTitle(job), files) } : {}) };
    },
  };
}

export type JobFiles = ReturnType<typeof createJobFiles>;
