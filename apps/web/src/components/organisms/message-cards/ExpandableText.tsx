import { useState } from "react";
import { TextButton } from "@/components/atoms/TextButton";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";

export const EXPANDABLE_TEXT_LIMIT = 280;

export function expandableTextIsLong(text: string): boolean {
  return text.length > EXPANDABLE_TEXT_LIMIT || text.split("\n").length > 6;
}

export function ExpandableText({ text, className }: { text: string; className?: string }) {
  const [expanded, setExpanded] = useState(false);
  const long = expandableTextIsLong(text);
  return (
    <div>
      <div className={cn("whitespace-pre-wrap break-words", long && !expanded && "line-clamp-4", className)}>{text}</div>
      {long && (
        <TextButton look="accent"
          aria-expanded={expanded}
          onClick={() => setExpanded((open) => !open)} className="-ms-1.5 mt-1">
          {expanded ? t("question.showLess") : t("question.showFull")}
        </TextButton>
      )}
    </div>
  );
}
