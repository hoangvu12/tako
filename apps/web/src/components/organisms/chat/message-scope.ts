import { createContext } from "react";
import type { MessageAttachmentContext } from "@/components/organisms/attachments/AttachmentPreview";
import type { MentionPeer } from "@/lib/mentions";
import { fileName } from "./markdown-addresses";
import type { ThreadRefsValue } from "./ThreadRefs";

export interface MessageScope {
  message?: MessageAttachmentContext;
  sourceStart: number;
  imageOffsets?: Map<number, number>;
  threads: ThreadRefsValue["threads"];
  currentBotId?: string;
  delivered?: DeliveredFiles;
  mentionPeers?: readonly MentionPeer[];
}

export type DeliveredFiles = Readonly<Record<string, string>>;

export const MessageScopeContext = createContext<MessageScope>({ sourceStart: 0, threads: [] });

export function deliveredCopy(delivered: DeliveredFiles | undefined, path: string): string | undefined {
  const name = fileName(path);
  return delivered && Object.hasOwn(delivered, name) ? delivered[name] : undefined;
}
