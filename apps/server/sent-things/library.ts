import type { DatabaseSync } from "node:sqlite";
import { setImmediate as nextTurn } from "node:timers/promises";

import type { DocumentMeta } from "../../../packages/shared/documents.ts";
import { filterOf, wordsToSearch, type SentFilter, type SentPin, type SentPlace, type SentThing, type SentThings } from "../../../packages/shared/sent-things.ts";
import { isPersonalLink } from "../../../packages/shared/link-preview.ts";
import { betweenBots } from "../../../packages/shared/wire.ts";
import type { BotDocuments } from "../bot-documents.ts";
import type { LinkPreviews } from "../link-preview/service.ts";
import type { BotRecord, Message, Store } from "../store.ts";
import { holdsSomethingSent, READER_VERSION, readMessage, type HeldThings } from "./read-message.ts";
import { keepRead, nextUnread, readRows } from "./rows.ts";
import { ShownMessages } from "./shown-messages.ts";

const MAX_BLOCK_MS = 8;

export interface Asked { filter: SentFilter; words: string; limit: number }

interface LibraryDeps {
  db(): DatabaseSync;
  store: Pick<Store, "messagesFor" | "patchMessage" | "onChange">;
  documents: Pick<BotDocuments, "list" | "pin">;
  pages: Pick<LinkPreviews, "get" | "knownTitles">;
  changed(): void;
}

interface Found { thing: SentThing; alsoAt: SentPlace[] }

const plain = (text: string) => text.normalize("NFKC").toLowerCase();

export function createLibrary({ db, store, documents, pages, changed }: LibraryDeps) {
  const shownMessages = new ShownMessages();
  async function readTitleOfTheOneLinkIn(message: Message, threadId: string): Promise<void> {
    const [link, second] = (readMessage(message, threadId)?.held ?? []).flatMap(({ what }) => (what.kind === "link" ? [what] : []));
    if (link && !second && !link.title && !isPersonalLink(new URL(link.url))) await pages.get(link.url);
  }
  store.onChange((change) => {
    if (change.type === "message" && holdsSomethingSent(change.message)) void readTitleOfTheOneLinkIn(change.message, change.threadId);
    const isAboutSomethingSent = change.type === "message" || change.type === "message.patch" ? holdsSomethingSent(change.message) || change.message.compaction?.cleared === true : change.type === "thread" || change.type === "thread.deleted";
    if (isAboutSomethingSent) changed();
  });

  async function readTheUnread(threadIds: string): Promise<void> {
    let pauseAt = performance.now() + MAX_BLOCK_MS;
    for (let row = nextUnread(db(), threadIds, READER_VERSION); row; row = nextUnread(db(), threadIds, READER_VERSION)) {
      const things = readMessage(JSON.parse(row.json) as Message, row.threadId);
      keepRead(db(), row, READER_VERSION, things && JSON.stringify(things));
      if (performance.now() < pauseAt) continue;
      await nextTurn();
      pauseAt = performance.now() + MAX_BLOCK_MS;
    }
  }

  async function everything(bot: BotRecord): Promise<Found[]> {
    const threads = (bot.tasks ?? []).filter((task) => !betweenBots(task)).map(({ threadId }) => threadId);
    const threadIds = JSON.stringify(threads);
    await readTheUnread(threadIds);
    const kept = new Map<string, DocumentMeta>(documents.list(bot.id).map((one) => [one.id, one]));
    const titleOf = await pages.knownTitles();
    const found = new Map<string, Found>();
    const notShown: Array<{ same: string; place: SentPlace; pinned?: true }> = [];
    const shownIn = new Map<string, ReadonlySet<string>>();
    for (const { threadId, messageId, at, things } of readRows(db(), threadIds)) {
      if (!shownIn.has(threadId)) shownIn.set(threadId, shownMessages.of(db(), threadId));
      const { by, sender, held } = JSON.parse(things) as HeldThings;
      if (!shownIn.get(threadId)!.has(messageId)) {
        held.forEach(({ same, pinned }, part) => notShown.push({ same, place: { threadId, messageId, part }, ...(pinned ? { pinned } : {}) }));
        continue;
      }
      held.forEach(({ what, same, pinned }, part) => {
        const place = { threadId, messageId, part }, earlier = found.get(same);
        if (earlier) {
          earlier.alsoAt.push(place);
          if (pinned) earlier.thing.pinned = true;
          if (earlier.thing.kind === "link" && what.kind === "link") earlier.thing.title ??= what.title;
          return;
        }
        const id = same;
        if (what.kind !== "document-card") {
          found.set(id, { thing: { ...what, id, at, by, place, ...(sender ? { sender } : {}), ...(pinned ? { pinned } : {}) }, alsoAt: [] });
          return;
        }
        const document = kept.get(what.documentId);
        if (document) found.set(id, { thing: { kind: "document", document, id, at: document.updatedAt, by: "bot", place, ...(document.pinned ? { pinned: true } : {}) }, alsoAt: [] });
      });
    }
    for (const { same, place, pinned } of notShown) {
      const sentAgain = found.get(same);
      if (!sentAgain) continue;
      sentAgain.alsoAt.push(place);
      if (pinned && sentAgain.thing.kind !== "document") sentAgain.thing.pinned = true;
    }
    for (const document of kept.values()) {
      if (!found.has(document.id)) found.set(document.id, { thing: { kind: "document", document, id: document.id, at: document.updatedAt, by: "bot", ...(document.pinned ? { pinned: true } : {}) }, alsoAt: [] });
    }
    for (const { thing } of found.values()) if (thing.kind === "link") thing.title ??= titleOf(thing.url);
    return [...found.values()].sort((a, b) => b.thing.at - a.thing.at);
  }

  return {
    async list(bot: BotRecord, { filter, words, limit }: Asked): Promise<SentThings> {
      const all = (await everything(bot)).map(({ thing }) => thing);
      const wanted = plain(words.trim());
      const matching = all.filter((thing) => (filter === "all" || filterOf(thing) === filter) && (!wanted || plain(wordsToSearch(thing)).includes(wanted)));
      const pinned = matching.filter((thing) => thing.pinned), things = matching.filter((thing) => !thing.pinned);
      return { pinned, things: things.slice(0, limit), hasMore: things.length > limit, isEmpty: all.length === 0 };
    },

    async pin(bot: BotRecord, asked: SentPin): Promise<boolean> {
      if ("documentId" in asked) return documents.pin(bot.id, asked.documentId, asked.pinned);
      const { threadId, messageId, part, pinned } = asked;
      const isThis = (place: SentPlace) => place.threadId === threadId && place.messageId === messageId && place.part === part;
      const found = (await everything(bot)).find(({ thing, alsoAt }) => thing.kind !== "document" && [thing.place!, ...alsoAt].some(isThis));
      if (!found) return false;
      for (const place of [found.thing.place!, ...found.alsoAt]) {
        const before = store.messagesFor(place.threadId).find(({ id }) => id === place.messageId)?.libraryPins ?? [];
        if (before.includes(place.part) === pinned) continue;
        const after = pinned ? [...before, place.part] : before.filter((one) => one !== place.part);
        store.patchMessage(place.threadId, place.messageId, { libraryPins: after.length ? after : undefined });
      }
      return true;
    },
  };
}

export type Library = ReturnType<typeof createLibrary>;
