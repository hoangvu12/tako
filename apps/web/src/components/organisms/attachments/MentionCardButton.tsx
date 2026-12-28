import { AtSign } from "@/icons";
import { t } from "@/lib/i18n";
import { mentionInComposer } from "@/lib/mention-refs";
import type { MessageRef } from "../../../../../../packages/shared/references";
import { IconButton } from "@/components/atoms/IconButton";

export function MentionCardButton({ threadId, value }: { threadId: string; value: MessageRef }) {
  return (
    <IconButton
      data-mention-card={value.kind}
      label={t("composer.mention.cardAction", { title: value.label })}
      onClick={() => mentionInComposer(threadId, value)}
      className="absolute end-12 top-3.5"
    >
      <AtSign size={14} />
    </IconButton>
  );
}
