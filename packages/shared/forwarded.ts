import type { TakoColor, WireMessage } from "./wire.ts";

export interface Forwarded {
  from: { botId: string; name: string; color: TakoColor };
  by: "bot" | "person";
  text?: string;
}

export type ForwardedPart = { path: string } | { offset: number } | { url: string };

export interface ForwardReady {
  forwarded: Forwarded;
  attachments: string[];
  hasPage?: true;
}

export function canForward(message: WireMessage): boolean {
  if (message.app) return message.app.source === "html" && Boolean(message.app.doc);
  if (message.kind !== "text" || message.reaction || message.routineStart || message.peerAsk || message.aside || message.card || message.forModel) return false;
  return Boolean(message.text?.trim() || message.attachments?.length || message.forwarded);
}

export function forwardedAndNote({ forwarded, text, app }: Pick<WireMessage, "forwarded" | "text" | "app">): string {
  return [forwarded?.text, forwarded && app?.title, text].filter((part) => part?.trim()).join("\n\n");
}
