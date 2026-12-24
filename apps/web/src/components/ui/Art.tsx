import { cn } from "@/lib/cn";
import "../../styles/docs-look.css";
import { OBJECTS } from "./art-drawings";

export function ArtObject({ name, className }: { name: keyof typeof OBJECTS; className?: string }) {
  const { box, drawing } = OBJECTS[name];
  return (
    <svg viewBox={box.join(" ")} aria-hidden="true" data-art={name} className={cn("dusk-art pointer-events-none shrink-0 select-none", className)}>
      {drawing}
    </svg>
  );
}
