import type { AppSource } from "./app.ts";
import type { DocumentMeta } from "./documents.ts";
import type { MediaSize } from "./wire.ts";

export const SENT_FILTERS = ["all", "pages", "media", "links", "files"] as const;
export type SentFilter = (typeof SENT_FILTERS)[number];

/** Where a thing stands: the message, and which of the things that message holds. */
export interface SentPlace { threadId: string; messageId: string; part: number }

export type SentWhat =
  | { kind: "page"; title: string; source: AppSource }
  | { kind: "document"; document: DocumentMeta }
  | { kind: "picture"; name?: string; size?: MediaSize; path: string }
  /** A picture written into a bot's reply; `offset` is where it stands in the message's text. */
  | { kind: "written-picture"; name?: string; offset: number }
  /** `stored` is its name among the attachments, from where it plays piece by piece. */
  | { kind: "video"; name: string; path: string; stored?: string }
  | { kind: "file"; name: string; path: string; bytes?: number }
  /** `title` is what the bot called it, else what its page calls itself. */
  | { kind: "link"; url: string; title?: string };

export type SentThing = SentWhat & {
  id: string;
  at: number;
  by: "bot" | "person";
  /** Somebody other than the bot's person wrote it, in a chat app's group. */
  sender?: string;
  pinned?: true;
  /** Absent for a document whose card is in no chat any more. */
  place?: SentPlace;
};

/** GET /api/bots/:id/sent: what the bot and the person sent each other, newest first. */
export interface SentThings {
  pinned: SentThing[];
  things: SentThing[];
  hasMore: boolean;
  /** Nothing was ever sent, whatever the filter and the search. */
  isEmpty: boolean;
}

export type SentPin = { pinned: boolean } & ({ documentId: string } | SentPlace);

export const filterOf = (thing: SentWhat): Exclude<SentFilter, "all"> => {
  switch (thing.kind) {
    case "page": case "document": return "pages";
    case "picture": case "written-picture": case "video": return "media";
    case "file": return "files";
    case "link": return "links";
  }
};

export const sentTitle = (thing: SentWhat): string | undefined => {
  switch (thing.kind) {
    case "page": case "link": return thing.title;
    case "document": return thing.document.title;
    default: return thing.name;
  }
};

export const wordsToSearch = (thing: SentWhat): string => (thing.kind === "link" ? `${thing.title ?? ""}\n${thing.url}` : sentTitle(thing) ?? "");
