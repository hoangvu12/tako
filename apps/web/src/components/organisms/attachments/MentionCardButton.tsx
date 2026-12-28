import { AtSign } from "@/icons";
import { t } from "@/lib/i18n";
import { mentionInComposer } from "@/lib/mention-refs";
import type { MessageRef } from "../../../../../../packages/shared/references";

export function MentionCardButton({ threadId, value }: { threadId: string; value: MessageRef }) {
  const label = t("composer.mention.cardAction", { title: value.label });
  return (
    <button
      type="button"
      data-mention-card={value.kind}
      aria-label={label}
      title={label}
      onClick={() => mentionInComposer(threadId, value)}
      className="tako-press absolute end-12 top-3.5 inline-flex size-8 items-center justify-center rounded-full text-ink/[0.66] transition-[background-color,color] duration-(--tako-duration-normal) ease-(--tako-ease-out) hover:bg-ink/[0.06] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
    >
      <AtSign size={14} aria-hidden="true" />
    </button>
  );
}
