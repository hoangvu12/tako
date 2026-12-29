import { Pin, X } from "@/icons";
import type { Message } from "@/state/store";
import { t } from "@/lib/i18n";
import { peerLine } from "@/lib/peer-message";
import { replySnippet } from "@/lib/replies";
import { forwardedAndNote } from "../../../../../../packages/shared/forwarded";
import { IconButton } from "@/components/atoms/IconButton";
import { Pressable } from "@/components/atoms/Pressable";
import { ComposerNoticeSlot } from "@/components/molecules/ComposerNoticeSlot";

type BannerProps = {
  botName: string;
  pinned: Message | undefined;
  onJump: (messageId: string) => void;
  onUnpin?: () => void;
};

export function PinnedBanner(props: BannerProps) {
  return (
    <ComposerNoticeSlot>
      <div><Banner {...props} /></div>
    </ComposerNoticeSlot>
  );
}

function Banner({ botName, pinned, onJump, onUnpin }: BannerProps) {
  if (!pinned || pinned.kind !== "text") return null;
  const pinnedPeer = peerLine(pinned);
  const sender =
    pinned.role === "user" ? (pinnedPeer?.name ?? t("chat.you")) : (pinned.from?.name ?? botName);
  const text = pinnedPeer?.body.replace(/\s+/g, " ").trim() ?? (pinned.forwarded ? replySnippet(forwardedAndNote(pinned)) : (pinned.text ?? "").replace(/\s+/g, " ").trim());
  if (!text) return null;
  return (
    <div className="w-full px-5">
      <div data-pinned-banner="" className="mb-2 flex min-h-8 items-center gap-2 rounded-window bg-composer py-1 pe-1 ps-3 ring-[0.5px] ring-transparent">
        <Pin size={12} aria-hidden="true" className="shrink-0 text-ink-tertiary" />
        <Pressable
          onClick={() => onJump(pinned.id)}
          className="flex min-w-0 flex-1 items-baseline gap-2 rounded-md text-left"
          title={t("chat.pinnedJump")}
        >
          <span className="shrink-0 text-small font-medium text-ink">{sender}</span>
          <span dir="auto" className="truncate text-label text-ink-secondary">{text}</span>
        </Pressable>
        {onUnpin && <IconButton size="tight" label={t("chat.unpinMessage")} title={t("chat.unpin")} onClick={onUnpin}><X size={12} /></IconButton>}
      </div>
    </div>
  );
}
