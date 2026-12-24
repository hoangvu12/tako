import type { DeviceName, MissingDevices } from "./device-link.ts";

/** One thing using the app's disk, biggest first in a report. */
export interface StorageItem {
  /** cache: package managers' and the app's caches; browserCache: a browser profile's caches; temp: old temporary files;
   *  app: chats, bots and memory; folder: one of the person's own folders on a dusk cloud, by `name` */
  kind: "cache" | "browserCache" | "temp" | "app" | "folder";
  name?: string;
  bytes: number;
  /** what POST /api/storage/clean deletes: only what is fetched or made again */
  cleanable: boolean;
}
export interface DiskNumbers { totalBytes: number; freeBytes: number; usedPercent: number }
/** GET /api/storage (admin only). */
export interface StorageReport {
  disk: DiskNumbers;
  /** a dusk cloud's system disk, where its bot computers live, when it is not the app's disk */
  system: DiskNumbers | null;
  /** 90% used or under 1 GiB free, on either disk */
  almostFull: boolean;
  items: StorageItem[];
  cleanableBytes: number;
}
/** POST /api/storage/clean (admin only): also empties the bot computers' scratch and package caches. */
export interface StorageCleanResult { freedBytes: number; storage: StorageReport }

/** One of the biggest things directly inside a chat's work folder. */
export interface BotFilesItem { name: string; folder: boolean; bytes: number }
/** What a measured folder holds: its biggest items, and the rest counted together. */
export interface BotFilesContents { bytes: number; items: BotFilesItem[]; otherCount: number; otherBytes: number }
/** A chat's work folder, `task-workspaces/<bot>/<chat>`. */
export interface BotFilesChat {
  chatId: string;
  /** absent when the chat was deleted and its folder remains */
  title?: string;
  /** epoch ms of the chat's newest message, or of the folder's last change when the chat is gone */
  lastUsedAt: number;
  /** absent while the folder has never been measured */
  contents?: BotFilesContents;
  /** `contents` is from before, and the folder is being measured again */
  measuring?: true;
}
export interface BotFiles {
  botId: string;
  /** the Device these folders are on, on a list of several Devices; the same bot can have folders on more than one */
  device?: DeviceName;
  /** the Device did not answer now: this is what it said then (epoch ms) */
  partFrom?: number;
  /** absent when the bot was removed and its folders remain */
  name?: string;
  /** the bot's own folder (memory, skills, notes), which no route here deletes; `bytes` absent until measured */
  ownFolder: { path: string; bytes?: number } | null;
  /** biggest first, unmeasured last */
  chats: BotFilesChat[];
}
/** GET /api/storage/bot-files (admin only). Answers within a few seconds with what is measured so far. */
export interface BotFilesReport extends MissingDevices {
  /** the folder that holds every chat's work folder */
  folder: string;
  /** biggest first */
  bots: BotFiles[];
  /** the chats' throwaway files, which the app empties itself; absent until measured */
  scratchBytes?: number;
  /** some sizes are missing or being measured again: ask again for them */
  measuring: boolean;
}
/** Why DELETE /api/storage/bot-files/<bot>/<chat> left the folder alone, or stopped part-way (`failed`). */
export type BotFilesRefusal = "invalid" | "missing" | "linked" | "working" | "failed";
/** DELETE /api/storage/bot-files/<bot>/<chat> (admin only): removes that chat's work folder and nothing else. */
export interface BotFilesCleaned { freedBytes: number }
