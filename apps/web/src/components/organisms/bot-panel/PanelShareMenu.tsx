import { useRef, type ComponentProps } from "react";

import { t } from "@/lib/i18n";
import { phoneApp } from "@/lib/store-app";
import { systemMenu, type SystemMenuPresenter } from "@/lib/system-menu";
import type { Bot } from "@/state/store";
import { useChatMoreItems } from "@/components/organisms/chat/ChatMoreMenu";
import { Icon } from "@/components/atoms/icons/Icon";
import { Menu, MenuTrigger, type MenuRow } from "@/components/molecules/Menu";
import { IconButton } from "@/components/atoms/IconButton";

interface ShareRow extends MenuRow {
  detail: string;
  symbol: string;
}

function shareRow({ key, label, end, disabled, keepsOpen, onSelect }: MenuRow): ShareRow[] {
  if (key === "copy") {
    const detail = t("botPanel.share.copyChatHint");
    return [{ key, label: t("botPanel.share.copyChat"), note: end || detail, detail, icon: <Icon name="copy" size={16} />, symbol: "doc.on.clipboard", disabled, keepsOpen, onSelect }];
  }
  if (key === "download") {
    const detail = t("botPanel.share.downloadHint");
    return [{ key, label: t("botPanel.share.download"), note: detail, detail, icon: <Icon name="arrow-bracket-to-down" size={16} />, symbol: "arrow.down.circle", disabled, onSelect }];
  }
  if (key === "usage" && !phoneApp()) {
    const detail = t("botPanel.share.usageHint");
    return [{ key, label, note: <>{end}{" · "}{detail}</>, detail, icon: <Icon name="gauge" size={16} />, symbol: "gauge.with.needle", startsGroup: true, onSelect }];
  }
  return [];
}

export function PanelShareMenu({ bot }: { bot: Bot }) {
  return <ShareMenu key={bot.threadId} bot={bot} />;
}

function ShareMenu({ bot }: { bot: Bot }) {
  const rows = useChatMoreItems(bot).items.flatMap(shareRow);
  const phoneMenu = systemMenu();
  if (phoneMenu) return <PhoneShareButton rows={rows} phoneMenu={phoneMenu} />;
  return <Menu label={t("botPanel.share.menu")} rows={rows}><MenuTrigger render={<ShareButton />} /></Menu>;
}

function ShareButton(button: Omit<ComponentProps<typeof IconButton>, "label" | "children" | "square">) {
  return <IconButton {...button} look="floating" size="card" data-panel-share="" label={t("botPanel.share.menu")} title={t("chat.export.heading")}><Icon name="arrow-bracket-from-up" size={16} /></IconButton>;
}

function PhoneShareButton({ rows, phoneMenu }: { rows: ShareRow[]; phoneMenu: SystemMenuPresenter }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const open = async () => {
    const rect = trigger.current!.getBoundingClientRect();
    const isDrawnByPage = !document.documentElement.hasAttribute("data-native-chrome") && rect.width > 0 && rect.height > 0;
    const anchor = isDrawnByPage ? rect : new DOMRect(Math.max(16, window.innerWidth - 60), 12, 44, 44);
    const picked = await phoneMenu(anchor, rows.map(({ key, label, detail, symbol, disabled, startsGroup }) => ({ key, label, detail, symbol, disabled, separated: startsGroup })));
    rows.find(({ key }) => key === picked)?.onSelect?.();
  };
  return <ShareButton ref={trigger} aria-haspopup="menu" onClick={() => void open()} />;
}
