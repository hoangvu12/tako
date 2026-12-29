import { randomBytes } from "node:crypto";

const MOST_KEPT = 100;

export interface KeptPage {
  threadId: string;
  doc: string;
  title: string;
  masked: boolean;
  bytes: number;
  format?: "jsx";
  text: string;
  height?: number;
  phoneHeight?: number;
  fallbackText?: string;
}

export class KeptPages {
  private readonly pages = new Map<string, KeptPage>();

  keep(page: KeptPage): string {
    while (this.pages.size >= MOST_KEPT) this.pages.delete(this.pages.keys().next().value!);
    const id = `page_${randomBytes(4).toString("hex")}`;
    this.pages.set(id, page);
    return id;
  }

  read(threadId: string, id: string): KeptPage | undefined {
    const page = this.pages.get(id);
    return page?.threadId === threadId ? page : undefined;
  }

  docs(): string[] {
    return [...this.pages.values()].map((page) => page.doc);
  }
}
