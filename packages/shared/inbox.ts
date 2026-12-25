import type { ConnectorCardData } from "./connector-card.ts";
import type { OptionCardData, SecretRequestCardData, SignInRequestCardData } from "./wire.ts";

/** Marks a line a bot sent the person's inbox (message_person). Replying to it answers the bot. */
export interface InboxItem {
  kind: "message";
  from: { name: string; botId: string };
  /** It waits on the person's answer. */
  replies: true;
}

/** Where a line of the inbox is listed: "needs-you" while it waits on the person (an ask whose card is open where it was
 * asked), "info" for news until they answer it or mark it done, "done" once it is settled or marked done. */
export type InboxTab = "needs-you" | "info" | "done";

/** One line of the person's inbox, newest first. `kind` names its source: "message" is a bot's message, "ask" a question
 * or approval card, "result" a routine's report, "notice" a failure or a sign-in it needs. */
export interface InboxRow {
  /** The line's id in the inbox conversation. */
  id: string;
  kind: "message" | "ask" | "result" | "notice";
  tab: InboxTab;
  from: InboxItem["from"];
  /** The bot that handed this work to the bot it is from. */
  workingFor?: { botId: string; name: string };
  /** The conversation it came from. */
  origin: { botId: string; threadId: string; title: string; messageId: string };
  text: string;
  at: number;
  unread: boolean;
  replies?: true;
  /** An ask's card as the inbox holds it: answering it answers the card where it was asked. */
  card?: OptionCardData;
  /** A password the bot asked for, answered with the chat's own card for it. */
  secret?: SecretRequestCardData;
  /** A sign-in the bot asked the person to do, answered with the chat's own card for it. */
  signIn?: SignInRequestCardData;
  /** An app the bot asked the person to connect, answered with the chat's own card for it. */
  connector?: ConnectorCardData;
}

/** The person's inbox. Its lines stay in the conversations they came from, each answered through its `origin`. */
export interface InboxView {
  rows: InboxRow[];
}
