import { useMemo } from "react";
import { useColorUserBubbles } from "@/lib/user-bubble-preference";
import { userBubbleStyle } from "@/lib/user-bubble-tone";
import type { Bot } from "@/state/store";
import { grokUserBubbleFill } from "./chat-bubble";

export function useOwnBubbleStyle(color: Bot["color"]): ReturnType<typeof userBubbleStyle> | undefined {
  const colorMine = useColorUserBubbles();
  return useMemo(() => {
    if (!colorMine) return undefined;
    const style = userBubbleStyle(color, { flat: true });
    const { backgroundImage: _flat, ...rest } = style;
    const grok = grokUserBubbleFill(color);
    return grok ? { ...rest, backgroundColor: `var(--grok-bubble, ${String(style.backgroundColor)})`, "--grok-bubble-fill": grok } as typeof style : rest;
  }, [colorMine, color]);
}
