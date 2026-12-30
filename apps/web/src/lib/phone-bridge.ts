import type { ReactNode } from "react";
import type { TableCell, TableColumn } from "@/components/molecules/RichTable";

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
