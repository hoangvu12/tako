import type { Bot, Message } from "@/state/store";
import { cn } from "@/lib/cn";
import { ASK_CARD_RING } from "./AskCard";
import { DraftCard, isDraftCard } from "./DraftCard";
import { openApproval, PendingApprovalActions, PendingApprovalPanel } from "./PendingApproval";

export function OpenApproval({ message, threadId, bot, name, askerNamedAbove, tag }: { message: Message; threadId: string; bot?: Bot; name: string; askerNamedAbove?: boolean; tag?: string }) {
  const pending = openApproval(message);
  if (!pending) return null;
  if (isDraftCard(message.card)) return <DraftCard pending={pending} threadId={threadId} bot={bot} tag={tag} />;
  return (
    <div className={cn("w-full rounded-[24px]", ASK_CARD_RING)}>
      <PendingApprovalPanel pending={pending} botName={name} asker={bot} askerNamedAbove={askerNamedAbove} bot={bot}
        actions={<PendingApprovalActions part="primary" tag={tag} pending={pending} threadId={threadId} bot={bot} />} />
    </div>
  );
}
