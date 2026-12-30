import type { OwnVoiceCard } from "../../../../../../../../packages/shared/own-voices";
import { ResultCard } from "./ResultCard";
import { WorkCard } from "./WorkCard";

export function OwnVoiceMessage({ card, threadId, messageId }: { card: OwnVoiceCard; threadId: string; messageId: string }) {
  return card.show === "work" ? <WorkCard card={card} /> : <ResultCard card={card} threadId={threadId} messageId={messageId} />;
}
