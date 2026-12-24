import { t } from "@/lib/i18n";
import { openPlaceAction, placeHasIssue, ACTIONS_IN_COMPUTER_SETTINGS } from "@/lib/place-view";
import { phoneApp } from "@/lib/store-app";
import { useStore, type Bot } from "@/state/store";
import { usePlaceViews } from "@/lib/use-place-views";
import type { useBotSettingsDerived } from "../../bot-settings/useBotSettingsDerived";
import { Card, CheckRow, NavRow, SheetPane } from "../../ListRows";
import type { PlaceActionId } from "../../../../../../packages/shared/place-view";
import { BotServerField } from "../../bot-settings/AccessSection";
import { usePlacePicker, type PlaceChoice } from "../use-place-choices";

const PLACE_LINE: Partial<Record<PlaceChoice, (name: string) => string>> = {
  auto: (name) => t("botPanel.where.auto", { name }),
  local: () => t("botPanel.where.local"),
  cloud: () => t("botPanel.where.cloud"),
  vm: () => t("computer.dest.vmDesc"),
  off: (name) => t("botPanel.where.off", { name }),
};

// steps choosing the cloud row carries out by itself
const ON_CHOOSE: ReadonlySet<PlaceActionId> = new Set(["watch", "open-computer-panel", "turn-on-browser", "start", "wake", "try-again"]);

export function WhereModal({ bot, derived, onClose }: {
  bot: Bot;
  derived: ReturnType<typeof useBotSettingsDerived>;
  onClose: () => void;
}) {
  const { dispatch } = useStore();
  const { options, current, usingNow, thisComputerGone, choosePlace, warning } = usePlacePicker(bot, derived);
  const cloud = usePlaceViews(bot).cloud;
  const title = t("botPanel.ui.computerSimpleWhereWorks", { name: bot.name });
  const editable = bot.yourAccess !== "view";
  const rows = current === "browser" ? options : options.filter((option) => option.value !== "browser");
  const setup = cloud.offered && (!cloud.reachable || placeHasIssue(cloud.view)) && cloud.view.action && !ON_CHOOSE.has(cloud.view.action.id)
    && !(phoneApp() && ACTIONS_IN_COMPUTER_SETTINGS.has(cloud.view.action.id))
    ? cloud.view.action : null;

  return (
    <SheetPane data-panel-modal="where" title={title}>
      <Card data-sheet-group="where" footnote={thisComputerGone ? <span data-panel-this-computer-gone>{t("botPanel.ui.thisComputerNotHere", { name: bot.name })}</span>
        : usingNow ? <span data-panel-using-now>{t("botPanel.ui.computerSimpleUsingNow", { place: usingNow })}</span>
        : !editable ? `only people who can edit ${bot.name} can change this.` : undefined}>
        <div role="radiogroup" aria-label={title} className="contents">
          {rows.map((option) => (
            <CheckRow
              key={option.value}
              role="radio"
              data-panel-choice={option.value}
              title={option.label}
              hint={option.hint ?? PLACE_LINE[option.value]?.(bot.name)}
              checked={current === option.value}
              disabled={option.disabled || !editable}
              onClick={() => choosePlace(option.value)}
            />
          ))}
        </div>
        {setup && editable && (
          <NavRow
            data-sheet-row={`cloud-setup:${setup.id}`}
            title={setup.label}
            onClick={() => {
              onClose();
              openPlaceAction(setup.id, { botId: bot.id, threadId: bot.threadId, place: "cloud" }, dispatch);
            }}
          />
        )}
      </Card>
      {(current === "cloud" || bot.vpsAlias) && <BotServerField bot={bot} />}
      {warning}
    </SheetPane>
  );
}
