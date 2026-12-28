import { useEffect, useMemo, useState } from "react";

import { myDefaultBot } from "@/lib/default-bot";
import { bringChosen, forgetBringRun, localFinds, useBringRun, type LocalFind } from "@/lib/first-run-import";
import { t } from "@/lib/i18n";
import { BRING_NOTICE, dismissNotice } from "@/lib/notices";
import { putConfig } from "@/lib/sealed-send";
import { localSetupImport } from "@/lib/setup-import";
import { useBringSetupIn, useOtherApps } from "@/state/server-data/setup-import";
import { useStore } from "@/state/store";
import { useStoreRef } from "@/state/store-ref";
import { BringIn, useBringChoice } from "./BringIn";
import { PageIntro } from "@/components/molecules/SettingsPrimitives";

const NONE: readonly LocalFind[] = [];

export function ImportSettings() {
  const { state, dispatch } = useStore();
  const store = useStoreRef();
  const first = myDefaultBot(state.bots);
  const [botsWhenLooked, setBotsWhenLooked] = useState(state.bots);
  const local = localSetupImport();
  const { found, incomplete, isLookingAgain, lookAgain } = useOtherApps(local, botsWhenLooked);
  const apply = useBringSetupIn();
  const finds = useMemo(() => (local ? found && localFinds(found.moves, found.setup, { grokExports: true }) : NONE), [local, found]);
  useEffect(() => forgetBringRun(), []);
  const run = useBringRun();
  const choice = useBringChoice(finds);

  const onBrought = () => {
    const seen = dismissNotice(store.state().config?.onboarding, BRING_NOTICE);
    if (seen) void putConfig(seen).then((config) => dispatch({ type: "configStatus", config }), () => {});
  };
  const bring = (chosen: readonly LocalFind[]) => {
    void bringChosen(chosen, { apply, onBrought, dispatch, firstBotId: first?.id ?? null, aboutMe: state.config?.profile?.aboutMe ?? "" });
  };

  return (
    <section data-import-section="bring" className="flex flex-col gap-4 pt-1 [&_.ui-button]:min-h-7!">
      <PageIntro>{choice.found || finds === null ? t("bring.sub") : t("bring.subNone")}</PageIntro>
      {finds !== null && incomplete && (
        <div role="alert" className="flex items-center justify-between gap-3 px-3.5 max-sm:px-4 text-[13px] leading-[18px] text-ink-secondary">
          <span className="min-w-0 text-pretty">{t("bring.lookFailed")}</span>
          <button type="button" className="ui-button shrink-0" disabled={isLookingAgain} onClick={() => { setBotsWhenLooked(state.bots); void lookAgain(); }}>{t("common.tryAgain")}</button>
        </div>
      )}
      <BringIn finds={finds} choice={choice} grokWaiting={found?.moves.grokWaiting ?? []} run={run} onImport={(find) => bring([find])} />
    </section>
  );
}
