import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { panelTabs, phoneApp } from "@/lib/store-app";
import { wakeSystemControls } from "@/lib/system-control";
import type { Bot, BotSettingsSection } from "@/state/store";
import { openSheetOf, type PanelPage, type PanelTab, type PanelTarget } from "./page-registry";
import { linkTarget, usePanelLink, type PanelLink } from "./panel-link";

interface LeftAt { tab: PanelTab; stack: PanelPage[]; section: BotSettingsSection | null; link: PanelLink | null; computerRequest: number }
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
  const [stack, setStack] = useState<PanelPage[]>(() => left?.stack ?? (first.page ? [first.page] : []));
  const [anchor, setAnchor] = useState(first.anchor ?? null);
  const [isTabPicked, setTabPicked] = useState(false);
  const [visit, setVisit] = useState(0);
  const body = useRef<HTMLDivElement>(null);
  const page = stack.at(-1) ?? null;

  const arrive = () => {
    setVisit((count) => count + 1);
    body.current?.scrollTo({ top: 0 });
  };
  const go = (target: PanelTarget) => {
    if (!panelTabs().includes(target.tab)) return;
    openSheetOf(target);
    setTab(target.tab);
    setStack(target.page ? [target.page] : []);
    setAnchor(target.anchor ?? null);
    arrive();
  };
  const openTab = (next: PanelTab) => {
    wakeSystemControls();
    go({ tab: next });
    setTabPicked(true);
  };
  const openPage = (next: PanelPage) => {
    wakeSystemControls();
    setStack((current) => [...current, next]);
    arrive();
  };
  const backTo = useCallback((depth: number) => {
    wakeSystemControls();
    setTabPicked(false);
    setStack((current) => current.slice(0, depth));
  }, []);
  const back = () => {
    backTo(stack.length - 1);
    body.current?.scrollTo({ top: 0 });
  };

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
    panelLeftAt.set(bot.id, { tab, stack, section: linkedSection, link, computerRequest });
  }, [bot.id, tab, stack, linkedSection, link, computerRequest]);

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

  return { tab, stack, page, body, visit, isTabPicked, openTab, openPage, back, backTo };
}
