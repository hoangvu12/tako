import { Pin, X } from "@/icons";
import type { Message } from "@/state/store";
import { t } from "@/lib/i18n";
import { peerLine } from "@/lib/peer-message";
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
  const text = (pinnedPeer?.body ?? pinned.text ?? "").replace(/\s+/g, " ").trim();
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
          <span className="shrink-0 text-small font-medium leading-4 text-ink">{sender}</span>
          <span dir="auto" className="truncate text-label text-ink-secondary">{text}</span>
        </Pressable>
        {onUnpin && <Pressable aria-label={t("chat.unpinMessage")} title={t("chat.unpin")} onClick={onUnpin}
          className="flex size-6 shrink-0 items-center justify-center rounded-full text-ink-tertiary transition-colors hover:bg-fill hover:text-ink-secondary pointer-coarse:size-9">
          <X size={12} aria-hidden="true" />
        </Pressable>}
      </div>
    </div>
  );
}
