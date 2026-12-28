import { t } from "@/lib/i18n";
import { apiOf } from "@/lib/device-api";
import type { DocumentMeta, DocumentWithContent } from "../../../../../packages/shared/documents";
import { ApiError, snapshotArrays } from "../api";
import type { Bot } from "../store";
import { sendTo, useChanges, type Changes } from "./changes";
import { makeDueOn, useKeptAnswers } from "./kept-answers";
import { keyOf, type Due, type Kept, type Read } from "./read";
import { useReadAhead } from "./read-ahead";
import { useAskedDevice, useRead, type Shown } from "./use-read";

const DUE: Due = { on: ["files"] };
const listPathOf = (botId: string) => `/api/bots/${encodeURIComponent(botId)}/documents`;
const pathOf = (botId: string, id: string) => `${listPathOf(botId)}/${id}`;

const listOf = (botId: string): Read<DocumentMeta[]> => ({
  path: listPathOf(botId),
  due: DUE,
  answer: (body) => snapshotArrays(body as { documents: DocumentMeta[] }, "documents").documents,
});

const documentOf = (botId: string, id: string): Read<DocumentWithContent> => ({
  path: pathOf(botId, id),
  due: DUE,
  answer: (body) => snapshotArrays(body as DocumentWithContent, "versions"),
});

export const useBotDocuments = (botId: string): Shown<DocumentMeta[]> => useRead(listOf(botId));

export function useBotDocumentsAhead(bot: Pick<Bot, "id" | "device">): void {
  useReadAhead(bot, listOf(bot.id));
}

export function useDocument(botId: string, id: string | null): Shown<DocumentWithContent> & { isGone: boolean } {
  const shown = useRead(id === null ? null : documentOf(botId, id));
  return { ...shown, isGone: shown.whyFailed instanceof ApiError && shown.whyFailed.status === 404 };
}

export function useDocumentToSave(botId: string): (id: string) => Promise<DocumentWithContent> {
  const device = useAskedDevice();
  return (id) => apiOf(device)<DocumentWithContent>(pathOf(botId, id));
}

export interface DocumentListSaves extends Pick<Changes<DocumentMeta[]>, "busy" | "failed"> {
  rename(id: string, title: string): Promise<boolean>;
  remove(id: string): Promise<boolean>;
}

export function useDocumentListSaves(botId: string): DocumentListSaves {
  const { busy, failed, save } = useChanges(listOf(botId), "files", t("documents.error.save"));
  return {
    busy,
    failed,
    rename: (id, title) => save({
      of: id, path: pathOf(botId, id), method: "PATCH", body: { title },
      applied: (kept) => kept.map((one) => (one.id === id ? { ...one, title } : one)),
    }),
    remove: (id) => save({ of: id, path: pathOf(botId, id), method: "DELETE", applied: (kept) => kept.filter((one) => one.id !== id) }),
  };
}

export interface DocumentSaves {
  write(content: string, expectedVersion: number): Promise<void>;
  rename(title: string): Promise<void>;
  restore(version: number): Promise<void>;
  remove(): Promise<void>;
}

export function useDocumentSaves(botId: string, id: string): DocumentSaves {
  const device = useAskedDevice(), answers = useKeptAnswers();
  const path = pathOf(botId, id), queryKey = keyOf(device, documentOf(botId, id));
  const show = async (sent: Promise<DocumentWithContent>) => {
    const saved = await sent;
    await answers.cancelQueries({ queryKey, exact: true });
    answers.setQueryData<Kept<DocumentWithContent>>(queryKey, (kept) => (kept && kept.answer.updatedAt > saved.updatedAt ? kept : { answer: saved, workedOutFrom: undefined }));
    void makeDueOn(answers, "files");
  };
  return {
    write: (content, expectedVersion) => show(sendTo(device, { path, method: "PATCH", body: { content, expectedVersion } })),
    rename: (title) => show(sendTo(device, { path, method: "PATCH", body: { title } })),
    restore: (version) => show(sendTo(device, { path: `${path}/restore`, method: "POST", body: { version } })),
    remove: async () => {
      await sendTo(device, { path, method: "DELETE" });
      void makeDueOn(answers, "files");
    },
  };
}
