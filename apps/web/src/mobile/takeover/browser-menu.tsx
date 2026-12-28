import { ArrowLeft, ArrowRight, Globe, Plus, RotateCw } from "../../icons";
import { START_PAGE } from "@/components/organisms/computers/LocalBrowserLive";
import { tabName, type BrowserNav, type StripTab } from "@/components/organisms/computers/browser-strip";
import type { PreviewStreamInput } from "@/lib/browser-stream-client";
import { t } from "@/lib/i18n";
import type { TakeoverMenuItem } from "./takeover-menu";

export function browserMenuItems({ nav, tabs, send, onOpenUrl }: {
  nav: BrowserNav;
  tabs: readonly StripTab[];
  send: (input: PreviewStreamInput) => boolean;
  onOpenUrl: () => void;
}): TakeoverMenuItem[] {
  const activeTab = tabs.find((tab) => tab.active) ?? tabs[0] ?? null;
  const items: TakeoverMenuItem[] = [
    {
      key: "browser:reload",
      label: t("desktopViewer.browser.reload"),
      symbol: "arrow.clockwise",
      separated: true,
      icon: <RotateCw size={16} />,
      onSelect: () => send({ type: "reload" }),
    },
    {
      key: "browser:back",
      label: t("desktopViewer.browser.back"),
      symbol: "chevron.backward",
      disabled: !nav.canGoBack,
      icon: <ArrowLeft size={16} />,
      onSelect: () => send({ type: "history", delta: -1 }),
    },
    {
      key: "browser:forward",
      label: t("desktopViewer.browser.forward"),
      symbol: "chevron.forward",
      disabled: !nav.canGoForward,
      icon: <ArrowRight size={16} />,
      onSelect: () => send({ type: "history", delta: 1 }),
    },
    {
      key: "browser:url",
      label: t("desktopViewer.browser.openUrl"),
      symbol: "globe",
      icon: <Globe size={16} />,
      onSelect: onOpenUrl,
    },
    {
      key: "browser:newTab",
      label: t("desktopViewer.browser.newTab"),
      symbol: "plus",
      icon: <Plus size={16} />,
      onSelect: () => send({ type: "tabNew", url: START_PAGE }),
    },
  ];
  if (tabs.length > 1) {
    tabs.forEach((tab, index) => {
      items.push({
        key: `tab:${tab.tabId}`,
        label: tabName(tab),
        checked: tab.tabId === activeTab?.tabId,
        separated: index === 0,
        onSelect: () => send({ type: "tabSelect", tabId: tab.tabId }),
      });
    });
  }
  return items;
}
