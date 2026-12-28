import { MoreHorizontal, Share } from "../icons";
import { currentTaskBot, visibleMessages, type Bot } from "@/state/store";
import { useChatMoreItems } from "@/components/organisms/chat/ChatMoreMenu";
import { Menu, MenuTrigger, type MenuRow } from "@/components/molecules/Menu";
import { formatTranscriptMarkdown } from "@/lib/export-transcript";
import { t } from "@/lib/i18n";
import { usePlatform } from "./platform";

const PHONE_LABEL: Record<string, Parameters<typeof t>[0]> = { find: "mobile.chat.find", copy: "mobile.chat.copyChat" };

export function phoneChatItems(items: MenuRow[], share: (() => void) | null): MenuRow[] {
  const kept = items
    .filter((item) => item.key === "find" || item.key === "model" || item.key === "copy")
    .map((item) => {
      const label = PHONE_LABEL[item.key];
      const phone = { ...item, heading: undefined, startsGroup: item.key === "copy" };
      return label ? { ...phone, label: t(label), ...(item.key === "find" ? { end: undefined } : {}) } : phone;
    });
  if (!share) return kept;
  const copy = kept.find((item) => item.key === "copy");
  return [...kept, { key: "share", label: t("mobile.chat.shareChat"), icon: <Share size={16} />, disabled: copy?.disabled, onSelect: share }];
}

export function PhoneChatMenu({ bot }: { bot: Bot }) {
  const platform = usePlatform();
  const { items } = useChatMoreItems(bot, true);
  const share = platform.share ? () => {
    const thread = currentTaskBot(bot);
    void platform.share!({ title: bot.name, text: formatTranscriptMarkdown({ title: bot.name, messages: visibleMessages(thread), botName: bot.name }) });
  } : null;
  return (
    <Menu wide label={t("mobile.chat.more")} rows={phoneChatItems(items, share)}>
      <MenuTrigger
        aria-label={t("mobile.chat.more")}
        title={t("mobile.chat.more")}
        data-phone-chat-more=""
        className="mobile-press m-glass pointer-events-auto relative inline-flex size-11 items-center justify-center rounded-full text-ink"
      >
        <MoreHorizontal size={20} strokeWidth={1.8} />
      </MenuTrigger>
    </Menu>
  );
}
