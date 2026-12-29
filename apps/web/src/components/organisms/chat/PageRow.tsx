import type { ReactNode } from "react";
import { phoneBridge } from "@/lib/phone-bridge";
import type { Message } from "@/state/store";
import { CardToHold, MESSAGE_ROW, MessageActions } from "./MessageActions";
import { forwardItem, reloadPageItem } from "./message-menu";

export function PageRow({ message, onForward, children }: { message: Message; onForward?: () => void; children: ReactNode }) {
  const menu = [...forwardItem(onForward), ...reloadPageItem(message)];
  if (phoneBridge()) return <CardToHold menu={menu}>{children}</CardToHold>;
  return (
    <div {...{ [MESSAGE_ROW]: "" }} className="flex w-full items-start gap-1.5">
      <div className="min-w-0 max-w-[560px] flex-1">{children}</div>
      <div className="mt-2.5 pointer-coarse:hidden"><MessageActions side="bot" at={message.at} menu={menu} /></div>
    </div>
  );
}
