import { keptWhileTabIsOpen } from "@/state/tab-memory";
import type { DocumentWithContent } from "./document-data";

export type Draft = { text: string } | { grid: string[][] };

export const documentEdits = keptWhileTabIsOpen<{ doc: DocumentWithContent; draft: Draft; isDirty: boolean }>();
