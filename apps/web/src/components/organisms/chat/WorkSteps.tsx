import { memo, use } from "react";
import { AdvancedTurn } from "@/components/organisms/advanced-turn/AdvancedTurn";
import { LiveToolsContext } from "@/hooks/use-live-tool-ids";
import type { TranscriptItem } from "@/lib/activity-runs";
import { toolPlace, type EffectivePlace } from "@/lib/place";
import type { Message } from "@/state/store";
import { ActivityRun } from "./ActivityRun";
import { useChatRows } from "./chat-rows-context";
import { ToolActivity } from "./ToolActivity";

export type WorkItem = Exclude<TranscriptItem, { kind: "message" }>;
interface WorkStepsProps {
  item: WorkItem;
  place: EffectivePlace;
  forceOpen: boolean;
  trace?: { id: string; at: number };
}

export const ToolStep = memo(function ToolStep({ message, place }: { message: Message; place: EffectivePlace }) {
  const { threadId, cancelTool } = useChatRows();
  const isLive = use(LiveToolsContext).has(message.id);
  const { tool } = message;
  if (!tool) return null;
  const { itemId } = tool;
  return (
    <ToolActivity tool={tool} live={isLive} place={toolPlace(tool.name, place)} source={{ threadId, messageId: message.id }}
      onCancel={isLive && itemId && cancelTool ? () => cancelTool(itemId) : undefined} />
  );
});

const hasSameMessages = (before: readonly Message[], after: readonly Message[]) =>
  before.length === after.length && before.every((message, index) => message === after[index]);

const hasSameHead = (before: WorkItem, after: WorkItem) => before.id === after.id && (before.kind === "turn"
  ? after.kind === "turn" && before.label === after.label && before.startedAt === after.startedAt && before.unended === after.unended
  : after.kind === "run");

const showsTheSame = (before: WorkStepsProps, after: WorkStepsProps) =>
  before.place === after.place && before.forceOpen === after.forceOpen
  && before.trace?.id === after.trace?.id && before.trace?.at === after.trace?.at
  && hasSameHead(before.item, after.item) && hasSameMessages(before.item.messages, after.item.messages);

export const WorkSteps = memo(function WorkSteps({ item, place, forceOpen, trace }: WorkStepsProps) {
  const { threadId, cancelTool } = useChatRows();
  if (item.kind === "turn") {
    return <AdvancedTurn turnId={item.turnId} messages={item.messages} label={item.label} startedAt={item.startedAt} unended={item.unended} threadId={threadId} forceOpen={forceOpen} trace={trace} cancelTool={cancelTool} />;
  }
  return (
    <ActivityRun messages={item.messages} forceOpen={forceOpen}>
      {item.messages.map((step) => <div key={step.id} className="contents" data-mid={step.id}><ToolStep message={step} place={place} /></div>)}
    </ActivityRun>
  );
}, showsTheSame);
