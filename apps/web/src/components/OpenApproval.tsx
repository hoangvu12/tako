import type { Bot, Message } from "@/state/store";
import { cn } from "@/lib/cn";
import { ASK_CARD_RING } from "./AskCard";
import { openApproval, PendingApprovalActions, PendingApprovalPanel } from "./PendingApproval";

export function OpenApproval({ message, threadId, bot, name, tag }: { message: Message; threadId: string; bot?: Bot; name: string; tag?: string }) {
  const pending = openApproval(message);
  if (!pending) return null;
  return (
    <div className={cn("w-full rounded-[24px]", ASK_CARD_RING)}>
      <PendingApprovalPanel pending={pending} count={1} index={0} botName={name} asker={bot} bot={bot}
        actions={<PendingApprovalActions part="primary" tag={tag} pending={pending} threadId={threadId} bot={bot} onCancelTurn={() => {}} />} />
    </div>
  );
}
