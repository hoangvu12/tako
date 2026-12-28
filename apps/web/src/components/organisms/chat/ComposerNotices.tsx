import { memo } from "react";
import { ComposerNoticeSlot } from "@/components/molecules/ComposerNoticeSlot";
import { ComposerSignInNotice } from "@/components/organisms/composer/ComposerSignInNotice";
import { WeeklyLimitLine } from "@/components/organisms/composer/WeeklyLimitLine";
import { UsageBanner } from "@/components/organisms/usage/UsageMeter";
import { openSettings } from "@/lib/open-settings";
import { isForChat } from "@/state/side-thread";
import { useStorePart } from "@/state/store-part";
import { useStoreRef } from "@/state/store-ref";
import { useRedrawInANewLanguage } from "./chat-language";
import { ChatErrorBanner, ChatNotice } from "./ChatErrorBanner";
import { useOpenBot } from "./open-bot-context";
import { useSteadyHandler } from "./use-steady-handler";

export const ComposerNotices = memo(function ComposerNotices({ botId, threadId, isBeside, engine, showsUsage, showsSignIn }: {
  botId: string;
  threadId: string;
  isBeside: boolean;
  engine: string | undefined;
  showsUsage: boolean;
  showsSignIn: boolean;
}) {
  useRedrawInANewLanguage();
  const { dispatch } = useStoreRef();
  const error = useStorePart((state) => isForChat(state.errorHelperThreadId, { threadId, isBeside }) ? state.error : null);
  const notice = useStorePart((state) => isForChat(state.notice?.threadId, { threadId, isBeside }) ? state.notice : null);
  const clearError = useSteadyHandler(() => dispatch({ type: "error", message: null }));
  const seeUsage = useSteadyHandler(() => dispatch(openSettings("usage")));
  return (
    <div className="px-4"><ComposerNoticeSlot>
      {showsUsage && (
        <div className="pointer-events-auto">
          <WeeklyLimitLine onSeeUsage={seeUsage} error={error} clearError={clearError} />
          <UsageBanner engine={engine} onSeeUsage={seeUsage} />
        </div>
      )}
      <div className="pointer-events-auto"><ChatNotice notice={notice} /></div>
      <div className="pointer-events-auto"><ChatErrorBanner message={error} botId={botId} onDismiss={clearError} /></div>
      <div className="pointer-events-auto">{showsSignIn && <OpenBotSignIn />}</div>
    </ComposerNoticeSlot></div>
  );
});

function OpenBotSignIn() {
  return <ComposerSignInNotice bot={useOpenBot()} />;
}
