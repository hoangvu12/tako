import { z } from "zod";

/** One saved fact as the memory panel shows it. */
export interface LibraryFactView {
  id: string;
  /** Its file in the library, like /bot/person/sally-kim or /user/profile. */
  path: string;
  /** world, user_profile, behavior or workstream; profile and journal hold read-only notes from before the library. */
  type: string;
  /** For world: person, place or organization. */
  kind: string | null;
  name: string | null;
  text: string;
  learnedAt: number;
  /** In the shared profile: the assistant that saved it; null when the person did. */
  writerName: string | null;
  /** live; history (a past value kept for the record); quarantine (waiting for the person's review). */
  state: "live" | "history" | "quarantine";
}

export type LearnedFrom = "web" | "other-bot" | "tool" | "import";

export interface HeldFactView extends LibraryFactView {
  from: LearnedFrom;
}

export interface ApprovedFactView extends LibraryFactView {
  approvedAt: number;
}

export interface LibraryImportReport {
  inputs: number;
  mapped: number;
  history: number;
  quarantined: number;
  skipped: number;
  duplicates: number;
  importedAt?: number;
}

/** GET /api/bots/:id/library */
export interface LibraryView {
  facts: LibraryFactView[];
  /** The person's shared profile, which all of their assistants read. */
  shared: LibraryFactView[];
  /** Lines held for the person's yes, newest first: what a bot wanted to save from outside content, and what an import held back. */
  review: HeldFactView[];
  /** Lines the person approved in the last week, newest first. */
  approved: ApprovedFactView[];
  imported: LibraryImportReport | null;
  /** The person moved this bot's memory back to the old files; POST .../library/import brings it in again. */
  rolledBack: boolean;
}

/** One fact as a move or a team backup carries it, without its id, file or scope on the side it came from. */
export const carriedFactSchema = z.object({
  type: z.enum(["world", "user_profile", "behavior", "workstream", "profile", "journal"]),
  kind: z.enum(["person", "place", "organization"]).nullable(),
  name: z.string().max(300).nullable(),
  text: z.string().min(1).max(4_000),
  learnedAt: z.number().finite(),
  writer: z.string().max(200).nullable(),
  writerName: z.string().max(200).nullable(),
  messageId: z.string().max(200).nullable(),
  state: z.enum(["live", "history", "quarantine"]),
});
export type CarriedFact = z.infer<typeof carriedFactSchema>;
