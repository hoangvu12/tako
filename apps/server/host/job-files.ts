import { constants, copyFileSync, existsSync, mkdirSync } from "node:fs";
import { basename, extname, join } from "node:path";

import { escapeAttribute } from "../../web/src/lib/composer-attachments.ts";
import type { BotAttachment } from "../bot-attachment.ts";
import { safeFileName } from "../browser/cdp/downloads.ts";
import type { HandoffView } from "../coordinator.ts";
import { DeviceLinkError } from "../device-link/route.ts";
import type { JobFile } from "../runtime/types.ts";
import type { Message, Store } from "../store.ts";
import { jobTitle, type JobLines } from "./job-lines.ts";

type ShownFile = Exclude<BotAttachment, { kind: "audio" }>;

export interface JobFilesDeps {
  store: Pick<Store, "messagesFor" | "patchMessage">;
  lines: Pick<JobLines, "answered">;
  /** Where the app keeps the files its chats show. */
  attachments: string;
  botFolder(botId: string): string;
  withheld(job: HandoffView): string | undefined;
  /** Copies a stored file from another Device into this one's store. */
  fetch(deviceId: string, stored: string): Promise<"stored" | "gone" | "unanswered">;
}

const nameOf = (file: BotAttachment): string => ("name" in file && file.name) || basename(file.path);
export const jobFile = (file: BotAttachment): JobFile => ({ stored: basename(file.path), name: nameOf(file), ...(file.kind === "image" ? { image: true } : {}) });

const shownFiles = (row: Message): ShownFile[] => (row.attachments ?? []).filter((file) => file.kind !== "audio");

export const withNote = (text: string, note: string | undefined): string => (note ? `${text}\n\n${note}`.trim() : text);

/** The files bots send each other: a request or a change brings those its sender names, an answer those the work attached. */
export function createJobFiles(deps: JobFilesDeps) {
  const { store } = deps;

  function newFolder(botId: string, title: string): string {
    const parent = join(deps.botFolder(botId), "from-bots"), name = safeFileName(title);
    mkdirSync(parent, { recursive: true });
    let folder = join(parent, name);
    for (let nth = 2; existsSync(folder); nth += 1) folder = join(parent, `${name} ${nth}`);
    mkdirSync(folder);
    return folder;
  }

  /** Gives the bot its own copies and says where they are. */
  function land(botId: string, title: string, files: readonly JobFile[] = []): string | undefined {
    if (!files.length) return undefined;
    const folder = newFolder(botId, title);
    const paths = files.map(({ stored, name }) => {
      const wanted = safeFileName(name), extension = extname(wanted);
      let path = join(folder, wanted);
      for (let nth = 2; existsSync(path); nth += 1) path = join(folder, `${basename(wanted, extension)} ${nth}${extension}`);
      copyFileSync(join(deps.attachments, stored), path, constants.COPYFILE_FICLONE);
      return path;
    });
    return ["Files that came with it, your own copies:", ...paths.map((path) => `- ${path}`)].join("\n");
  }

  return {
    land,

    async bring(deviceId: string, files: readonly JobFile[] = []): Promise<void> {
      for (const { stored, name } of files) {
        if (existsSync(join(deps.attachments, stored))) continue;
        const got = await deps.fetch(deviceId, stored);
        if (got === "unanswered") throw new DeviceLinkError(503, `${name} could not be fetched yet.`);
        if (got === "gone") throw new DeviceLinkError(410, `${name} is no longer on the device it was sent from.`);
      }
    },

    /** A request or a change as the chat between the two shows it. */
    shown: (text: string, files: readonly JobFile[] = []): string =>
      [text, ...files.map(({ stored, name, image }) => `<attached-${image ? "image" : "file"} path="${escapeAttribute(join(deps.attachments, stored))}" name="${escapeAttribute(name)}" />`)].join("\n\n"),

    /** What a job's work attached, here and in its subagents, the newest of each name: it shows on the answer, and goes to
     * the bot that asked. */
    answered(job: HandoffView, subagents: readonly string[]): { files: JobFile[]; note?: string } {
      const reply = deps.lines.answered(job);
      if (!reply) return { files: [] };
      const inChat = store.messagesFor(job.threadId).filter((row) => row.jobPart?.id === job.id).flatMap(shownFiles);
      const inSubagents = subagents.flatMap((threadId) => store.messagesFor(threadId)).filter((row) => row.at >= job.createdAt).sort((a, b) => a.at - b.at).flatMap(shownFiles);
      const newest = [...new Map([...inSubagents, ...inChat].map((file) => [nameOf(file), file])).values()];
      const unseen = newest.filter((file) => !inChat.some((one) => nameOf(one) === nameOf(file)));
      if (unseen.length) store.patchMessage(job.threadId, reply.id, { attachments: [...(reply.attachments ?? []), ...unseen] });
      const files = newest.map(jobFile);
      const goes = !job.requester.device && job.mode !== "notify" && !deps.withheld(job);
      return { files, ...(goes ? { note: land(job.requester.botId!, jobTitle(job), files) } : {}) };
    },
  };
}

export type JobFiles = ReturnType<typeof createJobFiles>;
