import type { ComponentProps } from "react";

import { t } from "@/lib/i18n";
import { phoneApp } from "@/lib/store-app";
import type { Bot } from "@/state/store";
import { useChatMoreItems } from "@/components/organisms/chat/ChatMoreMenu";
import { Icon } from "@/components/atoms/icons/Icon";
import { Menu, MenuTrigger, type MenuRow } from "@/components/molecules/Menu";
import { IconButton } from "@/components/atoms/IconButton";

function shareRow({ key, label, end, disabled, keepsOpen, onSelect }: MenuRow): MenuRow[] {
  if (key === "copy") {
    const detail = t("botPanel.share.copyChatHint");
    return [{ key, label: t("botPanel.share.copyChat"), note: end || detail, icon: <Icon name="copy" size={16} />, disabled, keepsOpen, onSelect }];
  }
  if (key === "download") {
    const detail = t("botPanel.share.downloadHint");
    return [{ key, label: t("botPanel.share.download"), note: detail, icon: <Icon name="arrow-bracket-to-down" size={16} />, disabled, onSelect }];
  }
  if (key === "usage" && !phoneApp()) {
    const detail = t("botPanel.share.usageHint");
    return [{ key, label, note: <>{end}{" · "}{detail}</>, icon: <Icon name="gauge" size={16} />, startsGroup: true, onSelect }];
  }
  return [];
}

export function PanelShareMenu({ bot }: { bot: Bot }) {
  return <ShareMenu key={bot.threadId} bot={bot} />;
}

function ShareMenu({ bot }: { bot: Bot }) {
  const rows = useChatMoreItems(bot).items.flatMap(shareRow);
  return <Menu label={t("botPanel.share.menu")} rows={rows}><MenuTrigger render={<ShareButton />} /></Menu>;
}

function ShareButton(button: Omit<ComponentProps<typeof IconButton>, "label" | "children" | "square">) {
  return <IconButton {...button} look="floating" size="card" data-panel-share="" label={t("botPanel.share.menu")} title={t("chat.export.heading")}><Icon name="arrow-bracket-from-up" size={16} /></IconButton>;
}
