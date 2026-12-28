import { memo, type ReactNode, type RefObject } from "react";
import { Composer } from "@/components/organisms/composer/Composer";
import { DeviceOfflineInstead, ViewOnlyInstead } from "@/components/organisms/composer/ComposerInstead";
import { ComputerPill } from "@/components/organisms/composer/ComputerPill";
import type { ComputerAtWork } from "@/hooks/use-computer-card";
import { t } from "@/lib/i18n";
import type { useReplyDraft } from "@/lib/drafts";
import type { Bot, Message, Task } from "@/state/store";
import { useStoreRef } from "@/state/store-ref";
import { useRedrawInANewLanguage } from "./chat-language";
import { SubagentReadOnly } from "./ChildThreads";
import { JumpToLatestButton } from "./JumpToLatestButton";
import { StartedWorkPill } from "./StartedWork";

export function ChatDock({ dockRef, bot, profile, subagent, canWrite, besideTheChat, reply, onEditLast, children }: {
  dockRef: RefObject<HTMLDivElement | null>;
  bot: Bot;
  profile: Bot;
  subagent: Task["subagent"];
  canWrite: boolean;
  besideTheChat: boolean;
  reply: Omit<ReturnType<typeof useReplyDraft<Message>>, "selectReply">;
  onEditLast: (() => void) | undefined;
  children: ReactNode;
}) {
  return (
    <div ref={dockRef} data-grok-inset="" className="pointer-events-none absolute inset-x-0 bottom-0 z-[2] chat-column-dock">
      {children}
      {subagent ? <SubagentReadOnly subagent={subagent} />
        : bot.deviceOffline ? <DeviceOfflineInstead of={bot} />
        : !canWrite ? <ViewOnlyInstead bot={bot} />
        : (
          <Composer
            key={bot.threadId}
            bot={profile}
            replyTo={reply.replyTo}
            onClearReply={reply.clearReply}
            onConsumeReply={reply.consumeReply}
            onRestoreReply={reply.restoreReply}
            onEditLast={onEditLast}
            invitation={besideTheChat ? t("side.helper.placeholder") : undefined}
          />
        )}
    </div>
  );
}

export const PillsAboveComposer = memo(function PillsAboveComposer({ threadId, work, workRowId, atLatest, onJump }: { threadId: string; work: ComputerAtWork | null; workRowId: string | undefined; atLatest: boolean; onJump: () => void }) {
  useRedrawInANewLanguage();
  const { dispatch } = useStoreRef();
  return (
    <StartedWorkPill
      threadId={threadId}
      beside={work && <ComputerPill work={work} onShow={() => dispatch({ type: "focusMessage", threadId, messageId: workRowId! })} />}
      jumpShown={!atLatest}
      jump={<JumpToLatestButton shown={!atLatest} onClick={onJump} className="pointer-events-auto bottom-2" />}
    />
  );
});
