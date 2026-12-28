import { TAKO_COLOR_NAMES, type TakoColor } from "@/lib/mascot";
import { GROK_BOT_FILLS } from "@/lib/user-bubble-tone";
import { Switch, type SwitchProps } from "@/components/atoms/Switch";

const TINTS: Partial<Record<TakoColor, { on: string; hover: string }>> = Object.fromEntries(
  TAKO_COLOR_NAMES
    .filter((color) => color !== "silver" && color !== "chrome")
    .map((color) => [color, { on: GROK_BOT_FILLS[color]!.button, hover: GROK_BOT_FILLS[color]!.hover }]),
);

export function BotSwitch({ color, onClick, ...props }: Omit<SwitchProps, "tint" | "onCheckedChange" | "onClick"> & { color: TakoColor; onClick: () => void | Promise<unknown> }) {
  return <Switch {...props} onCheckedChange={onClick} tint={TINTS[color]} />;
}
