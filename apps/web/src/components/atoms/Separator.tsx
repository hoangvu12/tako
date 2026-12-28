import { Separator as SeparatorPart } from "@ui-sdk/react/separator";
import { cn } from "@/lib/cn";

export function Separator({ direction = "across", meaning = "none", className }: {
  direction?: "across" | "down";
  meaning?: "none" | "splits-groups";
  className?: string;
}) {
  return (
    <SeparatorPart
      orientation={direction === "across" ? "horizontal" : "vertical"}
      decorative={meaning === "none"}
      className={cn("shrink-0 bg-edge forced-colors:bg-[CanvasText]", direction === "across" ? "h-px w-full" : "w-px self-stretch", className)}
    />
  );
}
