import type { ReactNode } from "react";
import type { TableCell, TableColumn } from "@/components/RichTable";

export type PhoneHaptic = "light" | "soft" | "medium" | "selection" | "error" | "success";

export interface PhoneImage {
  id?: string;
  src: string;
  name: string;
  messageId?: string;
  openUrl?: string;
}

export type PhoneView =
  | { kind: "code"; code: string; lang: string }
  | { kind: "images"; images: PhoneImage[]; index: number; onShow?: (id: string) => void }
  | { kind: "text"; text: string }
  | { kind: "table"; columns: TableColumn[]; rows: TableCell[][]; name: string; direction?: "rtl" | "ltr" }
  | { kind: "page"; title: string; body: ReactNode; actions?: ReactNode };

export interface PhoneBridge {
  haptic(kind: PhoneHaptic): void;
  openLink(url: string): void;
  share?(data: { title?: string; text?: string; url?: string }): Promise<void>;
  /** the system share sheet with a file, which offers Save Image and Save to Files; absent where the web view can't */
  shareFile?(file: File): Promise<void>;
  view(view: PhoneView, onClose?: () => void): void;
  dismiss?(onClose: () => void): void;
}

let bridge: PhoneBridge | null = null;

export function setPhoneBridge(next: PhoneBridge): () => void {
  bridge = next;
  return () => { if (bridge === next) bridge = null; };
}

export function phoneBridge(): PhoneBridge | null {
  return bridge;
}

/** Web Share with files, where the web view has it (iOS WebKit does; Android's WebView has no Web Share). */
export function webFileShare(): ((file: File) => Promise<void>) | undefined {
  if (typeof navigator === "undefined" || typeof navigator.canShare !== "function" || typeof navigator.share !== "function") return undefined;
  try {
    if (!navigator.canShare({ files: [new File([""], "probe.txt", { type: "text/plain" })] })) return undefined;
  } catch {
    return undefined;
  }
  return async (file) => {
    try {
      await navigator.share({ files: [file] });
    } catch (error) {
      if ((error as { name?: string })?.name !== "AbortError") throw error;
    }
  };
}
