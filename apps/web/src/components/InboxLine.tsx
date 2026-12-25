import { useStore, type Message } from "@/state/store";
import { t } from "@/lib/i18n";
import { BotAvatar } from "./Avatar";

/** The face of the bot a line is from. */
export function InboxSender({ from, size = 16 }: { from: { name: string; botId?: string }; size?: number }) {
  const { state } = useStore();
  const bot = state.bots.find((one) => one.id === from.botId);
  return <BotAvatar bot={bot ?? { name: from.name, color: "blue" }} state="happy" size={size} motion="none" motionKey={0} animated={false} />;
}

/** Above a line a bot sent to the person's inbox: which bot. */
export function InboxCaption({ message }: { message: Message }) {
  const item = message.inbox;
  if (!item) return null;
  return (
    <div data-inbox-line={item.kind} className="-mb-2 flex min-w-0 items-center gap-1.5 pl-0.5 text-[11px] text-ink-tertiary">
      <InboxSender from={item.from} />
      <span className="truncate font-medium text-ink-secondary">{t("inbox.from", { name: item.from.name })}</span>
    </div>
  );
}
