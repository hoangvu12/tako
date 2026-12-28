import { t } from "@/lib/i18n";
import { memoriesOf } from "@/lib/memory-library";
import type { Bot } from "@/state/store";
import type { useBotSettingsDerived } from "@/components/organisms/bot-panel/useBotSettingsDerived";
import { Card } from "@/components/molecules/RowGroup";
import { NavRow } from "@/components/molecules/Row";
import { SheetPane } from "@/components/molecules/SheetPane";
import { SwitchRow } from "@/components/molecules/ControlRows";
import { useSubPage } from "@/components/molecules/sub-page";
import { MemoryList } from "@/components/organisms/bot-panel/MemoryLibrary";
import { useMemoryLibrary } from "@/components/organisms/bot-panel/use-memory-library";

const SHARED_PAGE = "shared-memories";
const introCls = "px-3.5 text-[13px] leading-[18px] tracking-[0.015em] text-pretty text-ink-secondary sm:-mt-3 sm:-mb-1.5 max-sm:-mt-3 max-sm:-mb-2 max-sm:px-4 max-sm:text-[14px] max-sm:leading-5";

function MemoryPages({ bot, derived }: { bot: Bot; derived: ReturnType<typeof useBotSettingsDerived> }) {
  const library = useMemoryLibrary(bot);
  const { at, open } = useSubPage();
  const { memoryOn, view } = library;
  if (at === SHARED_PAGE) {
    return (
      <>
        <p data-memory-intro="" className={introCls}>{t("botPanel.memories.sharedIntro")}</p>
        <MemoryList bot={bot} library={library} place="shared" />
      </>
    );
  }
  return (
    <>
      <p data-memory-intro="" className={introCls}>{t("botPanel.memories.intro", { name: bot.name })}</p>
      <Card data-sheet-group="memory-switch">
        <SwitchRow
          title={t("botPanel.ui.memoryEnable")}
          checked={memoryOn}
          disabled={Boolean(bot.busy)}
          onChange={() => derived.patch({ memoryEnabled: !memoryOn })}
        />
        {memoryOn && (
          <NavRow data-sheet-row="shared-memories" title={t("botPanel.memories.shared")} hint={t("botPanel.memories.sharedHint")}
            value={view ? memoriesOf(view, "shared").length : undefined} onClick={() => open(SHARED_PAGE, t("botPanel.memories.shared"))} />
        )}
      </Card>
      {memoryOn && <MemoryList bot={bot} library={library} place="own" />}
    </>
  );
}

export function MemoryModal({ bot, derived }: { bot: Bot; derived: ReturnType<typeof useBotSettingsDerived> }) {
  return (
    <SheetPane data-panel-modal="memory" title={t("botPanel.memoryRow")}>
      <MemoryPages bot={bot} derived={derived} />
    </SheetPane>
  );
}
