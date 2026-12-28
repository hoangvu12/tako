import { Button } from "@/components/atoms/Button";
import { t } from "@/lib/i18n";
import { myDefaultBot } from "@/lib/default-bot";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { useStorePart } from "@/state/store-part";
import { useStoreRef } from "@/state/store-ref";
import { showDefaultBot } from "./DefaultBotControls";

export function SidebarEmpty() {
  const { dispatch } = useStoreRef();
  const canAdd = useOwnerOrAdmin() !== false;
  const main = useStorePart((state) => myDefaultBot(state.bots));
  const hiddenMain = main && main.sidebarHidden && !main.hidden ? main : null;
  return (
    <div data-sidebar-empty="" className="flex flex-col items-center gap-2.5 px-3 py-6 text-center">
      <p className="text-[13px] leading-[18px] text-ink-secondary">{t("sidebar.empty.title")}</p>
      <div className="flex flex-wrap justify-center gap-2">
        {hiddenMain && <Button size="row" onClick={() => showDefaultBot(dispatch, hiddenMain, true)}>{t("sidebar.empty.show", { name: hiddenMain.name })}</Button>}
        {canAdd && <Button size="row" onClick={() => dispatch({ type: "newBot" })}>{t("sidebar.grok.newBot")}</Button>}
      </div>
    </div>
  );
}
