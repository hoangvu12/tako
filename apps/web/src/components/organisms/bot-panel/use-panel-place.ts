import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { panelTabs, phoneApp } from "@/lib/store-app";
import { wakeSystemControls } from "@/lib/system-control";
import type { Bot, BotSettingsSection } from "@/state/store";
import { openSheetOf, type PanelPage, type PanelTab, type PanelTarget } from "./page-registry";
import { linkTarget, usePanelLink, type PanelLink } from "./panel-link";

interface LeftAt { tab: PanelTab; page: PanelPage | null; section: BotSettingsSection | null; link: PanelLink | null; computerRequest: number }
const panelLeftAt = new Map<string, LeftAt>();
const scrolledTo = new Map<string, number>();

export function usePanelPlace({ bot, linkedSection, computerRequest }: {
  bot: Bot;
  linkedSection: BotSettingsSection | null;
  computerRequest: number;
}) {
  const link = usePanelLink();
  const [left] = useState(() => {
    const at = phoneApp() ? undefined : panelLeftAt.get(bot.id);
    return at && at.section === linkedSection && at.link === link ? at : null;
  });
  const [first] = useState<PanelTarget>(() => (left || !linkedSection ? { tab: "details" } : linkTarget(linkedSection, link)));
  const [tab, setTab] = useState<PanelTab>(() => left?.tab ?? (panelTabs().includes(first.tab) ? first.tab : "details"));
  const [page, setPage] = useState<PanelPage | null>(() => (left ? left.page : first.page ?? null));
  const [anchor, setAnchor] = useState(first.anchor ?? null);
  const [isTabPicked, setTabPicked] = useState(false);
  const [visit, setVisit] = useState(0);
  const body = useRef<HTMLDivElement>(null);

  const arrive = () => {
    setVisit((count) => count + 1);
    body.current?.scrollTo({ top: 0 });
  };
  const go = (target: PanelTarget) => {
    if (!panelTabs().includes(target.tab)) return;
    openSheetOf(target);
    setTab(target.tab);
    setPage(target.page ?? null);
    setAnchor(target.anchor ?? null);
    arrive();
  };
  const openTab = (next: PanelTab) => {
    wakeSystemControls();
    go({ tab: next });
    setTabPicked(true);
  };
  const back = useCallback(() => {
    wakeSystemControls();
    setTabPicked(false);
    setPage(null);
    if (!phoneApp()) body.current?.scrollTo({ top: 0 });
  }, []);

  const followed = useRef(left);
  useEffect(() => {
    if (followed.current?.section === linkedSection && followed.current.link === link) return;
    followed.current = null;
    if (linkedSection) go(linkTarget(linkedSection, link));
  }, [linkedSection, link]);
  const shownRequest = useRef(left?.computerRequest ?? computerRequest);
  useEffect(() => {
    if (shownRequest.current === computerRequest) return;
    shownRequest.current = computerRequest;
    go({ tab: "computer" });
  }, [computerRequest]);

  useEffect(() => {
    panelLeftAt.set(bot.id, { tab, page, section: linkedSection, link, computerRequest });
  }, [bot.id, tab, page, linkedSection, link, computerRequest]);

  useLayoutEffect(() => {
    const onceTheColumnIsSized = requestAnimationFrame(() => { if (left) body.current?.scrollTo({ top: scrolledTo.get(bot.id) ?? 0 }); });
    return () => {
      cancelAnimationFrame(onceTheColumnIsSized);
      scrolledTo.set(bot.id, body.current?.scrollTop ?? 0);
    };
  }, [left, bot.id]);

  useEffect(() => {
    if (!anchor) return;
    const area = body.current!;
    const land = () => {
      const card = area.querySelector(`[data-panel-card="${anchor}"]`);
      if (!card) return;
      card.scrollIntoView({ block: "start" });
      setAnchor(null);
    };
    const whileItsTabLoads = new MutationObserver(land);
    whileItsTabLoads.observe(area, { childList: true, subtree: true });
    land();
    return () => whileItsTabLoads.disconnect();
  }, [anchor, page, tab]);

  return { tab, page, body, visit, isTabPicked, openTab, back };
}
