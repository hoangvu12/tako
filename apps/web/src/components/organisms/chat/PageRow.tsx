import type { ReactNode } from "react";
import { phoneBridge } from "@/lib/phone-bridge";
import type { Message } from "@/state/store";
import { CardToHold, MESSAGE_ROW, MessageActions } from "./MessageActions";
import { forwardItem, reloadPageItem } from "./message-menu";

const onTouch = (): boolean => globalThis.matchMedia?.("(pointer: coarse)").matches ?? false;

export function PageRow({ message, onForward, children }: { message: Message; onForward?: () => void; children: ReactNode }) {
  const menu = [...forwardItem(onForward), ...reloadPageItem(message)];
  if (phoneBridge()) return <CardToHold menu={menu}>{children}</CardToHold>;
  return (
    <div {...{ [MESSAGE_ROW]: "" }} className="flex w-full items-start gap-1.5 pointer-coarse:flex-col">
      <div className="min-w-0 max-w-[560px] flex-1 pointer-coarse:w-full pointer-coarse:flex-none">{children}</div>
      <div className="sticky top-20"><MessageActions side="bot" at={message.at} forceOpen={onTouch()} menu={menu} /></div>
    </div>
  );
}
