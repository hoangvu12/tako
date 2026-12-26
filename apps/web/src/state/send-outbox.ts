export interface OutboxSend {
  ownerId: string;
  threadId: string;
  sendId: string;
  text: string;
  replyToId?: string;
  mode?: "chat" | "goal";
  mentions?: string[];
  at: number;
}

export interface SendOutbox {
  hold(send: OutboxSend): void;
  release(sendId: string): void;
  keep(sendId: string): boolean;
  waitBehind(sendId: string): boolean;
}

export class QueuedBehindError extends Error {
  constructor() { super("The message waits behind an earlier one in this chat."); this.name = "QueuedBehindError"; }
}

let installed: SendOutbox | null = null;

export function installSendOutbox(outbox: SendOutbox): () => void {
  installed = outbox;
  return () => { if (installed === outbox) installed = null; };
}

export const sendOutbox = (): SendOutbox | null => installed;
