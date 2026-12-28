import { createContext, use, type Dispatch } from "react";
import type { MentionPeer } from "@/lib/mentions";
import type { userBubbleStyle } from "@/lib/user-bubble-tone";
import type { Action, AppState, Bot, ConfigStatus, Message } from "@/state/store";

export type ChatShows = { trace: boolean; model: boolean; usage: boolean; timing: boolean; modelLabel: (id: string) => string };

export interface ChatRows {
  botId: string;
  threadId: string;
  botName: string;
  botColor: Bot["color"];
  voiceId?: string;
  tts: ConfigStatus["tts"];
  localVoice: boolean;
  bots: readonly Bot[];
  mentionPeers: readonly MentionPeer[];
  mentionPerson: { profileName?: string };
  focus: AppState["focusMessage"];
  showToolCalls: boolean;
  locale: string;
  bubbleStyle?: ReturnType<typeof userBubbleStyle>;
  dispatch: Dispatch<Action>;
  conversational: boolean;
  canReact: boolean;
  openedAt: number;
  cancelTool?: (itemId: string) => void;
  shows: ChatShows;
  onStartEdit: (messageId: string) => void;
  onCancelEdit: () => void;
  onSubmitEdit: (messageId: string, text: string) => void;
  onReply: (message: Message) => void;
}

export const ChatRowsContext = createContext<ChatRows | null>(null);

export function useChatRows(): ChatRows {
  const rows = use(ChatRowsContext);
  if (!rows) throw new Error("a chat row outside ChatView");
  return rows;
}
