import { memo } from "react";
import { StepsGroup } from "@/components/organisms/advanced-turn/StepsGroup";
import type { StepsItem } from "@/lib/activity-runs";
import type { Message } from "@/state/store";
import { useChatRows } from "./chat-rows-context";

interface WorkStepsProps {
  item: StepsItem;
  forceOpen: boolean;
  trace?: { id: string; at: number };
}

const hasSameMessages = (before: readonly Message[], after: readonly Message[]) =>
  before.length === after.length && before.every((message, index) => message === after[index]);

const showsTheSame = ({ item: before, ...was }: WorkStepsProps, { item: after, ...is }: WorkStepsProps) =>
  was.forceOpen === is.forceOpen && was.trace?.id === is.trace?.id && was.trace?.at === is.trace?.at
  && before.id === after.id && before.mayBeRunning === after.mayBeRunning && before.endsTurn === after.endsTurn && hasSameMessages(before.messages, after.messages);

export const WorkSteps = memo(function WorkSteps({ item, forceOpen, trace }: WorkStepsProps) {
  const { threadId, cancelTool } = useChatRows();
  return <StepsGroup item={item} threadId={threadId} forceOpen={forceOpen} trace={trace} cancelTool={cancelTool} />;
}, showsTheSame);
