import { BotAvatar } from "@/components/atoms/Avatar";
import { t } from "@/lib/i18n";
import { normalizeState } from "@/lib/mascot";
import type { PeerLine } from "@/lib/peer-message";
import { useChatRows } from "./chat-rows-context";

const HOW = { delegate_bot: "chat.peer.handedTask", coordinate_bots: "chat.peer.requested", ask_bot: "chat.peer.asked" } as const satisfies Record<PeerLine["delivery"], string>;

export function PeerLabel({ peer }: { peer: PeerLine }) {
  const { bots } = useChatRows();
  const author = bots.find((bot) => bot.id === peer.botId) ?? bots.find((bot) => bot.name === peer.name);
  return (
    <div className="mb-1 flex items-center gap-1.5 pl-0.5" data-testid="peer-label">
      <BotAvatar
        bot={author ?? { name: peer.name, color: "blue" }}
        state={normalizeState(author?.mascotExpression) ?? "happy"}
        size={16}
        motion="none"
        motionKey={0}
        animated={false}
      />
      <span className="text-[11px] font-medium text-ink-secondary">{peer.name}</span>
      <span className="text-[11px] text-ink-tertiary">· {t(HOW[peer.delivery])}</span>
    </div>
  );
}
