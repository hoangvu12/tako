import { useCallback, useRef } from "react";

import { IconButton } from "@/components/atoms/IconButton";
import { Icon } from "@/components/atoms/icons/Icon";
import { OfflineLine, OffWhen } from "@/components/organisms/app-frame/OfflineDevice";
import { botAccentScope } from "@/lib/bot-accent";
import { t } from "@/lib/i18n";
import { SheetPush } from "@/mobile/SheetPush";
import type { Bot } from "@/state/store";
import { PAGES, type PanelPage } from "./page-registry";
import { PanelPageBody } from "./panel-screens";

const READ_OFFLINE: ReadonlySet<PanelPage> = new Set(["routines"]);

export const pageTitle = (page: PanelPage, bot: Bot) => t(PAGES[page].title, { name: bot.name });

interface PageProps {
  bot: Bot;
  onOpen: (next: PanelPage) => void;
}

function PageContent({ page, bot, onOpen }: PageProps & { page: PanelPage }) {
  return (
    <>
      <OfflineLine name={bot.name} />
      <OffWhen off={bot.deviceOffline && !READ_OFFLINE.has(page)}>
        <div className="flex flex-col gap-3"><PanelPageBody page={page} bot={bot} onOpen={onOpen} /></div>
      </OffWhen>
    </>
  );
}

export function PanelPageView({ page, bot, backLabel, onBack, onOpen }: PageProps & { page: PanelPage; backLabel: string; onBack: () => void }) {
  return (
    <div data-panel-page-view={page}>
      <div className="sticky top-0 z-1 -mx-4 flex h-11 items-center bg-app px-3">
        <IconButton square size="row"
          data-panel-back
          label={t("botPanel.backTo", { place: backLabel })}
          title={backLabel}
          onClick={onBack}
        >
          <Icon name="chevron-left" size={14} />
        </IconButton>
        <span data-panel-page-title className="pointer-events-none absolute left-1/2 max-w-[60%] -translate-x-1/2 truncate text-label font-medium">
          {pageTitle(page, bot)}
        </span>
      </div>
      <PageContent page={page} bot={bot} onOpen={onOpen} />
    </div>
  );
}

export function PhonePanelPages({ stack, index = 0, bot, onOpen, onBackTo }: PageProps & {
  stack: readonly PanelPage[];
  index?: number;
  onBackTo: (depth: number) => void;
}) {
  const current = stack[index] ?? null;
  const last = useRef<PanelPage | null>(null);
  if (current) last.current = current;
  const shown = current ?? last.current;
  const close = useCallback(() => onBackTo(index), [onBackTo, index]);
  if (!shown) return null;
  return (
    <SheetPush open={current !== null} onClose={close} title={pageTitle(shown, bot)} pageId={`panel:${shown}`}>
      <div {...botAccentScope(bot.color)} className="contents">
        <div data-panel-page-view={shown} className="px-4 pb-8 pt-2"><PageContent page={shown} bot={bot} onOpen={onOpen} /></div>
      </div>
      <PhonePanelPages stack={stack} index={index + 1} bot={bot} onOpen={onOpen} onBackTo={onBackTo} />
    </SheetPush>
  );
}
