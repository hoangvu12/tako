import { apiOf } from "@/lib/device-api";
import type { DocumentWithContent } from "../../../../../packages/shared/documents";
import { ApiError, snapshotArrays } from "../api";
import { sendTo } from "./changes";
import { makeDueOn, useKeptAnswers } from "./kept-answers";
import { keyOf, type Due, type Kept, type Read } from "./read";
import { useAskedDevice, useRead, type Shown } from "./use-read";

const DUE: Due = { on: ["files"] };
const pathOf = (botId: string, id: string) => `/api/bots/${encodeURIComponent(botId)}/documents/${id}`;

const documentOf = (botId: string, id: string): Read<DocumentWithContent> => ({
  path: pathOf(botId, id),
  due: DUE,
  answer: (body) => snapshotArrays(body as DocumentWithContent, "versions"),
});

export function useDocument(botId: string, id: string | null): Shown<DocumentWithContent> & { isGone: boolean } {
  const shown = useRead(id === null ? null : documentOf(botId, id));
  return { ...shown, isGone: shown.whyFailed instanceof ApiError && shown.whyFailed.status === 404 };
}

export function useDocumentToSave(botId: string): (id: string) => Promise<DocumentWithContent> {
  const device = useAskedDevice();
  return (id) => apiOf(device)<DocumentWithContent>(pathOf(botId, id));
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
