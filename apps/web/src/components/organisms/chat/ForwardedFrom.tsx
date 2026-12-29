import { BotName } from "@/components/atoms/tako/BotName";
import { Forward } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { Forwarded } from "../../../../../../packages/shared/forwarded";
import { useChatRows } from "./chat-rows-context";

const NAME = "\u0000";

export function ForwardedFrom({ forwarded: { from, by }, className }: { forwarded: Forwarded; className?: string }) {
  const { bots } = useChatRows();
  const bot = bots.find(({ id }) => id === from.botId) ?? from;
  const [before, after] = t(by === "bot" ? "forward.from" : "forward.fromYourChat", { name: NAME }).split(NAME);
  return (
    <div data-forwarded-from={from.botId} className={cn("flex max-w-full items-center gap-1.5 text-label leading-5", className)}>
      <Forward size={14} className="shrink-0 rtl:-scale-x-100" />
      <span className="min-w-0 truncate">{before}<BotName bot={bot} />{after}</span>
    </div>
  );
}
