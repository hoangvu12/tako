import { useRef, type RefObject } from "react";
import { File, FileText, MessageSquare, RefreshCw } from "@/icons";
import type { Bot } from "@/state/store";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { RefChoice, RefSection } from "@/lib/mention-refs";
import { ComposerMenuRow } from "@/components/molecules/ComposerMenuRow";
import { LazyMenuAvatar } from "@/components/molecules/LazyMenuAvatar";
import type { MenuMotion } from "@/components/molecules/MenuMotion";

export type MentionChoice = { id: string; name: string; bot?: Bot; ref?: RefChoice; retriesFiles?: true };

const SECTION_TITLE = { made: "composer.mention.made", chats: "composer.mention.chats", files: "composer.mention.files" } as const;

function RefGlyph({ choice }: { choice: RefChoice }) {
  const Glyph = choice.value.kind === "document" ? FileText : choice.value.kind === "thread" ? MessageSquare : File;
  return (
    <span className="flex size-6 items-center justify-center rounded-full bg-raised text-ink-secondary">
      <Glyph size={14} aria-hidden="true" />
    </span>
  );
}

const refKind = (choice: RefChoice) => t(choice.value.kind === "document" ? "composer.mention.document" : choice.value.kind === "thread" ? "composer.mention.chat" : "composer.mention.file");

export function MentionMenu({ listRef, motion, holdsRoom, choices, highlight, onPick, onHighlight }: {
  listRef: RefObject<HTMLDivElement | null>;
  motion: MenuMotion;
  holdsRoom: boolean;
  choices: MentionChoice[];
  highlight: number;
  onPick: (choice: MentionChoice) => void;
  onHighlight: (index: number) => void;
}) {
  // the list scrolling under a resting pointer must not steal the keyboard's highlight: only a real move hovers
  const pointer = useRef<{ x: number; y: number } | null>(null);
  if (!motion.shown) return null;
  return (
    <div
      ref={listRef}
      role="listbox"
      aria-label={t("composer.mention.aria")}
      className={cn("popover-surface absolute bottom-full start-2 z-20 mb-2 max-h-72 w-72 origin-bottom-left overflow-x-hidden overflow-y-auto overscroll-contain rounded-[16px] border-[0.5px] border-transparent p-1.5", holdsRoom && "min-h-72", motion.className)} {...motion.exitProps}
    >
      {choices.map((choice, i) => {
        const section: RefSection | undefined = choice.ref?.section;
        const opensSection = section && choices[i - 1]?.ref?.section !== section;
        const heading = opensSection ? (
          <div key={`heading:${section}`} role="presentation" data-mention-section={section}
            className={cn("px-2 pb-1 text-[12px] font-medium tracking-[0.01em] text-ink-tertiary", i === 0 ? "pt-0.5" : "pt-2")}>
            {t(SECTION_TITLE[section])}
          </div>
        ) : null;
        const description = choice.bot && (choice.bot.title.trim() || (choice.bot.chiefOfStaff ? t("chat.chiefOfStaff") : ""));
        return [heading, (
          <ComposerMenuRow
            key={choice.id}
            data-mention-index={i}
            role="option"
            aria-selected={i === highlight}
            onClick={() => onPick(choice)}
            onPointerMove={(event) => {
              const last = pointer.current;
              pointer.current = { x: event.clientX, y: event.clientY };
              if (!last || (last.x === event.clientX && last.y === event.clientY)) return;
              if (i !== highlight) onHighlight(i);
            }}
            selected={i === highlight}
            icon={choice.ref ? <RefGlyph choice={choice.ref} /> : choice.bot ? (
              <LazyMenuAvatar
                row={i}
                selected={i === highlight}
                bot={choice.bot}
                size={24}
                animated={i === highlight}
              />
            ) : choice.retriesFiles ? <span className="flex size-6 items-center justify-center text-ink-secondary"><RefreshCw size={14} aria-hidden="true" /></span> : null}
            name={choice.name}
            description={(choice.retriesFiles ? t("common.tryAgain") : choice.ref ? choice.ref.detail : description) || undefined}
            kind={choice.retriesFiles ? "" : choice.ref ? refKind(choice.ref) : t("composer.mention.agent")}
          />
        )];
      })}
    </div>
  );
}
